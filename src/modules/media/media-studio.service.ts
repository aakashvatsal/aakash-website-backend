import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { randomUUID } from 'crypto';
import { AiService } from '../ai/ai.service';
import { MediaSeriesService } from './media-series.service';
import { MediaPresenceService } from './media-presence.service';
import { MediaStudioDay } from './schemas/media-studio-day.schema';
import { MediaPublication, MediaDeliveryStatus } from './schemas/media-publication.schema';
import { MediaMetricSnapshot, MetricSnapshotPeriod } from './schemas/media-metric-snapshot.schema';
import { MediaAccountMetricSnapshot } from './schemas/media-account-metric-snapshot.schema';
import { MediaAudienceInsight } from './schemas/media-audience-insight.schema';
import { MediaPlatform } from './schemas/media-post.schema';
import { StudioPost, StudioSlot, studioAddDays, studioBuildSlots, studioFingerprint, studioLocalDate, studioPostForFormat, studioFormatFields, studioBody } from './media-studio-policy';
import { assignWorldEpisode, isWorldSeries, nextWorldEpisode } from './media-world-series';
import { reviewStudioPost } from './media-studio-editorial';
import { matchVerifiedCreatorTrend } from './media-creator-tags';

type Draft = {
  slotId: string; title:string; hook:string; hookAlternatives:string[];
  copy:string; script:string; shotLocation:string;
  shotList: Array<{time:string;shot:string;direction:string;spokenLine:string}>;
  slides: Array<{headline:string;copy:string;visual:string}>;
  cover:string;caption:string;hashtags:string[];pinnedComment:string;
  evidenceId:string; storyArc:string;
};
const trim = (v: unknown, max = 5000) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const VIDEO = new Set(['reel','short','long_video']);
const STUDIO_OUTPUT_CAPS: Record<StudioSlot['format'], number> = {
  story: 4000, image: 4000, text: 4500, reel: 6500,
  short: 6500, carousel: 8000, long_video: 10000,
};
// The AI service permits at most 12,000 output tokens, including reasoning.
export function studioAttemptSettings(format:StudioSlot['format'], attempt:number) {
  return {maxOutputTokens:Math.min(12000,Math.ceil(STUDIO_OUTPUT_CAPS[format]*(1+attempt*0.5))),
    reasoningEffort: (attempt===0 && format==='long_video'?'medium':'low') as 'low'|'medium'};
}
type GenerationResult = {date:string;status:string;total?:number;ready?:number;written?:number;unfinished?:number;retained?:number;error?:string};
type StudioGenerationJob = {id:string;mode:'fill'|'rewrite';dates:string[];status:'running'|'finished';currentDate:string|null;results:GenerationResult[]};
const envBound = (name:string, fallback:number, low:number, high:number):number => {
  const value=Number(process.env[name]);
  return Number.isInteger(value) && value>=low && value<=high ? value : fallback;
};
const hasFinishedWriting=(post:StudioPost | undefined):boolean => {
  if (!post || !post.title || !post.hook || !post.hookAlternatives?.length) return false;
  const clean=studioPostForFormat(post);
  if (VIDEO.has(clean.format)) return (clean.script||'').trim().split(/\s+/).length >= (clean.format==='long_video'?650:65)
    && Boolean(clean.shotLocation && clean.caption && clean.cover) && (clean.shotList?.length??0)>=3;
  if (clean.format==='carousel') return clean.slides.length>=6 && Boolean(clean.caption) && clean.slides.every(s=>s.copy&&s.visual);
  if (clean.format==='story') return clean.slides.length>=1 && clean.slides.length<=4 && clean.slides.every(s=>s.copy&&s.visual);
  if (clean.format==='text') return clean.copy.trim().length>=40 && (clean.platform!=='x'||clean.copy.length<=280);
  return Boolean(clean.caption && clean.cover);
};

@Injectable()
export class MediaStudioService {
  private readonly logger = new Logger(MediaStudioService.name);
  private readonly generationJobs = new Set<string>();
  private currentJob:StudioGenerationJob|null=null;
  constructor(
    @InjectModel(MediaStudioDay.name) private readonly days: Model<MediaStudioDay>,
    @InjectModel(MediaPublication.name) private readonly publications: Model<MediaPublication>,
    @InjectModel(MediaMetricSnapshot.name) private readonly metrics: Model<MediaMetricSnapshot>,
    @InjectModel(MediaAccountMetricSnapshot.name) private readonly accounts: Model<MediaAccountMetricSnapshot>,
    @InjectModel(MediaAudienceInsight.name) private readonly audience: Model<MediaAudienceInsight>,
    private readonly ai: AiService,
    private readonly series: MediaSeriesService,
    private readonly presence: MediaPresenceService,
  ) {}

  private ensureDate(date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        new Date(`${date}T00:00:00.000Z`).toISOString().slice(0,10) !== date)
      throw new BadRequestException('Use a valid YYYY-MM-DD date');
    const today = studioLocalDate();
    if (date < today || date > studioAddDays(today, 14))
      throw new BadRequestException('Only today and the next fourteen days can be generated');
  }

  async overview() {
    const today = studioLocalDate();
    const dates = Array.from({length:7},(_,i)=>studioAddDays(today,i));
    const [active, records] = await Promise.all([
      this.series.activePortfolio(),
      this.days.find({date:{$in:dates}}).lean(),
    ]);
    const byDate = new Map(records.map(x=>[x.date,x]));
    const inWindow=(records.flatMap(x=>((x.posts??[]) as unknown as StudioPost[]))).map(studioPostForFormat)
      .filter(p=>p.title&&p.hook);
    const requiredChannels=['instagram','youtube','linkedin','x'];
    const missingChannels=requiredChannels.filter(ch=>!active.some(s=>s.channels.includes(ch)));
    return {
      today, through: dates[6], activeSeriesCount: active.length,
      seriesReady: active.length>=5 && active.length<=8 && missingChannels.length===0,
      missingRequiredChannels:missingChannels,
      minActive:5, maxActive:8,
      series:active,
      days:dates.map(date=>{
        const item = byDate.get(date);
        const posts = ((item?.posts ?? []) as unknown as StudioPost[]).map(raw=>{
          const post=studioPostForFormat(raw);
          if(!post.title || post.status==='writing_failed')return post;
          const historical=inWindow.filter(p=>p.id!==post.id && p.title && p.hook && (!post.countryEpisode || p.countryEpisode?.number!==post.countryEpisode.number)).map(p=>({...p,copy:studioBody(p)}));
          const editorial=reviewStudioPost(post,historical);
          if(post.editorial?.issues?.includes('Source evidence ID is not approved')){editorial.pass=false;editorial.score=Math.min(editorial.score,6);editorial.issues.push('Source evidence ID is not approved');}
          if(post.editorial?.version===editorial.version && !post.editorial.pass && post.editorial.score<editorial.score){
            editorial.score=post.editorial.score;editorial.pass=false;editorial.dimensions={...editorial.dimensions,...post.editorial.dimensions};
            editorial.issues=[...new Set([...post.editorial.issues,...editorial.issues])];
          }
          if(isWorldSeries(post)&&!post.countryEpisode){editorial.pass=false;editorial.issues.push('Legacy World A to Z draft: regenerate to assign the correct country from Day 1');}
          // Re-evaluate legacy 'ready' records from older versions on read. Do not
          // mutate the database during GET or hide writing already completed.
          return {...post,editorial,status:post.status==='ready'&&!editorial.pass?'needs_review':post.status,
            reason:post.status==='ready'&&!editorial.pass?
              `Independent editorial review required: ${editorial.issues.slice(0,3).join('; ')}`:post.reason};
        });
        return {date, status:item?.status ?? 'pending', error:item?.lastError ?? null, posts,
          usage:item?.generationUsage??null,
          counts:{total:posts.length, ready:posts.filter(x=>x.status==='ready').length,
            needsInput:posts.filter(x=>x.status==='needs_input').length,
            needsReview:posts.filter(x=>x.status==='needs_review').length,
            writingFailed:posts.filter(x=>x.status==='writing_failed').length}};
      }),
    };
  }

  private async context() {
    const data = await this.presence.directorContext();
    const world = data.worldContext;
    // Context is not consent to publish; exclude sensitive sources even if a
    // legacy ingestion path incorrectly labeled them public-safe.
    const evidence = (world.publicSafe ?? []).filter(item=>{
      const source = String(item.source).toLowerCase();
      const kind = String(item.kind).toLowerCase();
      return item.privacy === 'public_safe' && item.publishable === true &&
        !/(health|medical|sexual|therapy|people|memory|finance|password|journal|brain)/i.test(`${source} ${kind}`);
    }).slice(0,25).map(item=>({id:item.id,source:item.source,title:item.title,
      summary:trim(item.summary,300),occurredAt:item.occurredAt}));
    return {
      evidence,
      hobbies:(world.hobbies ?? []).slice(0,12).map(h=>({
        name:h.name,currentStage:h.currentStageTitle,nextFocus:h.nextFocus,
      })),
      companies:(world.companies ?? []).slice(0,6).map(c=>({
        name:c.name,products:c.products,currentFocus:c.currentFocus,priorities:c.currentPriorities,
      })),
      voice:data.voiceProfile ? JSON.stringify(data.voiceProfile).slice(0,900) : '',
    };
  }

  private async recentCopy(date: string) {
    const since = studioAddDays(date,-90);
    const through = studioAddDays(date, 7);
    const records = await this.days.find({date:{$gte:since,$lte:through,$ne:date}})
      .select('posts').sort({date:-1}).limit(90).lean();
    const publishedSince = new Date(Date.now()-90*86_400_000);
    const published = await this.publications.find({
      deliveryStatus: MediaDeliveryStatus.PUBLISHED,
      $or:[{publishedAt:{$gte:publishedSince}},{manualPublishCompletedAt:{$gte:publishedSince}}],
    }).select('title hook caption script platform').limit(150).lean();
    const planned = records.flatMap(x=>((x.posts ?? []) as unknown as StudioPost[]).map(p=>({
      title:p.title,hook:p.hook,copy:trim(studioBody(studioPostForFormat(p)),450),
      fingerprint:p.fingerprint,seriesKey:p.seriesKey,countryEpisode:p.countryEpisode,
    })));
    const shipped = published.map(p=>({
      title:trim(p.title,180),hook:trim(p.hook,200),copy:trim(p.caption||p.script,300),
      fingerprint:studioFingerprint(`${p.title} ${p.hook}`),seriesKey:'',countryEpisode:undefined,
    }));
    return [...planned,...shipped].slice(0,180);
  }

  private focusedContext(ctx:Awaited<ReturnType<MediaStudioService['context']>>,
    slot:StudioSlot, selected:{topicKeywords?:string[];sourceTopics?:string[]}|undefined) {
    // Prioritize relevant, approved evidence instead of repeating all of Personal OS
    // in every individual model call. Full IDs remain available for validation.
    const keywords=[slot.seriesName,...(selected?.topicKeywords??[]),...(selected?.sourceTopics??[])]
      .join(' ').toLowerCase().split(/[^a-z0-9]+/).filter(x=>x.length>3);
    const evidence=[...ctx.evidence].sort((a,b)=>{
      const score=(item:typeof a)=>keywords.filter(word=>
        `${item.title} ${item.summary} ${item.source}`.toLowerCase().includes(word)).length;
      return score(b)-score(a);
    }).slice(0,8);
    return {evidence,hobbies:ctx.hobbies.slice(0,6),companies:ctx.companies.slice(0,4),voice:ctx.voice};
  }

  private instructions() {
    return [
      'You are a top-tier English-language creator writer, scriptwriter, creative director and exact shot-list producer.',
      'Create immediately usable final content. No templates, placeholder speech, motivational filler, or phrases like "stay with the moment".',
      'Every post has its own concrete, specific subject and satisfying change/insight, not a generic founder lesson.',
      'Start with a vivid true detail, unexpected fact, specific contradiction, comedic observation, or a real question with stakes.',
      'Prioritize meaningful entertainment over rhetorical hooks. Never promise outcomes you cannot substantiate.',
      'Choose pacing and creative language natural to each platform: Instagram visual/personality, YouTube story/retention, LinkedIn experience + insight, X sharp and concise, WhatsApp informal short story.',
      'ONLY video formats (reel, short, long_video) use a spoken word-for-word script and timed shotList. Reel/Short 75-140 spoken words where appropriate; YouTube long 700-1200 spoken words. No filming instructions inside script.',
      'Use only the fields permitted by the response schema. Stories use 1–4 frames: actual brief overlay words in copy, specific visual to capture in visual, optional headline. No separate caption, pinned comment, hashtags, or standalone text for stories. Carousels use 6–10 fully written slides plus caption. Image posts use visual direction and caption. Text posts use copy only, starting verbatim with hook. X: maximum 280 characters. Video uses script, shots, cover and native caption, never a second body.',
      'Target independent editorial quality 9–10/10: a specific surprising hook, real stakes, escalating beats, a fresh earned ending, a memorable detail, no filler, no em dashes. Use humor only when natural. Before returning, revise weak or repetitive lines. Do not simply repeat the same hook in every field.',
      'For a countryEpisode, explicitly identify the supplied country in the title or opening, focus exclusively on that country, use a respectful, specific, historically accurate story with a surprising human angle. Never invent travel, quotes, statistics or citations. Prefer established facts and mark uncertain claims for human verification. The episode number and country are assigned by the server, not by you.',
      'Avoid clickbait, no invented first-person memories, invented quotes, invented trips, invented metrics, invented accomplishments or pretend research.',
      'If evidence is insufficient for a personal story, select a clearly labeled prospective experiment or thoughtful commentary and flag evidenceId as empty.',
      'Select one actual supplied evidence id only when supported. Never fabricate source ids. Do not disclose private health or identifying personal details.',
      'Use selected series direction and platforms; do not override owner-defined channel choices.',
      'For each story show an ACTUAL grounded scene/attempt, a changed circumstance, tension, and an earned payoff. Keep the selected hook as the very first line of spoken video OR the first line of publishable text.',
      'Separate spoken dialogue from shot instructions. Never use second-person production instructions as script dialogue.',
      'If no grounded scene exists, write an explicitly framed analytical opinion/experiment instead of pretending that something happened.',
      'Avoid reusing the same argument, emotional payoff or hook shape even when titles differ.',
      'Never claim that a topic is trending unless a source and timestamp are supplied in verifiedTrends. No hashtag implying a trend without verification.',
      'No near-duplicates of titles, opening hooks, subjects or content across previous days or same day.',
      'Exactly one returned entry for each requested slot id. All text is in ENGLISH.',
    ].join('\n');
  }

  private schema(slot:StudioSlot) {
    const str = {type:'string'} as const;
    const strings = {type:'array',items:str} as const;
    const required=['slotId','title','hook','hookAlternatives','evidenceId','storyArc',...studioFormatFields(slot)];
    const properties:Record<string,unknown>={
          slotId:str,title:str,hook:str,hookAlternatives:strings,copy:str,script:str,
          shotLocation:str,shotList:{type:'array',items:{type:'object',additionalProperties:false,
            required:['time','shot','direction','spokenLine'],properties:{time:str,shot:str,direction:str,spokenLine:str}}},
          slides:{type:'array',items:{type:'object',additionalProperties:false,
            required:['headline','copy','visual'],properties:{headline:str,copy:str,visual:str}}},
          cover:str,caption:str,hashtags:strings,pinnedComment:str,evidenceId:str,storyArc:str,
    };
    return {type:'object',additionalProperties:false,required:['posts'],properties:{posts:{type:'array',items:{type:'object',additionalProperties:false,required,properties:Object.fromEntries(required.map(key=>[key,properties[key]]))}}}};
  }

  private normalize(slot: StudioSlot, draft: Draft|undefined, evidenceIds: Set<string>, seen: string[]): StudioPost {
    let base: StudioPost = {
      ...slot,title:trim(draft?.title,150),hook:trim(draft?.hook,240),
      hookAlternatives:Array.isArray(draft?.hookAlternatives)?draft!.hookAlternatives.map(x=>trim(x,220)).filter(Boolean).slice(0,3):[],
      copy:trim(draft?.copy,3500),script:trim(draft?.script,15000),
      shotLocation:trim(draft?.shotLocation,240),
      shotList:Array.isArray(draft?.shotList)?draft!.shotList.slice(0,25).map(x=>({
        time:trim(x.time,40),shot:trim(x.shot,300),direction:trim(x.direction,500),spokenLine:trim(x.spokenLine,500)})):[],
      slides:Array.isArray(draft?.slides)?draft!.slides.slice(0,12).map(x=>({
        headline:trim(x.headline,200),copy:trim(x.copy,800),visual:trim(x.visual,450)})):[],
      cover:trim(draft?.cover,250),caption:trim(draft?.caption,2500),
      hashtags:Array.isArray(draft?.hashtags)?draft!.hashtags.map(x=>trim(x,80)).filter(Boolean).slice(0,10):[],
      pinnedComment:trim(draft?.pinnedComment,500),evidenceId:trim(draft?.evidenceId,200),
      fingerprint:'',status:'needs_review',reason:'',source:'ai',
      storyArc:trim(draft?.storyArc,1100),trend:{status:'evergreen'},
    };
    base=studioPostForFormat(base);
    base.fingerprint=studioFingerprint(`${base.title} ${base.hook} ${studioBody(base)}`);
    const reasons:string[]=[];
    if (!draft || !base.title) reasons.push('AI did not complete this slot');
    if (!base.hook || base.hook.length<12 || !base.hookAlternatives.length)
      reasons.push('Needs a concrete opening hook with alternatives');
    if (base.hook && VIDEO.has(slot.format) && base.script &&
        !studioFingerprint(base.script).startsWith(studioFingerprint(base.hook).slice(0,25)))
      reasons.push('Chosen hook must be the spoken first line');
    if (VIDEO.has(slot.format)) {
      const words=base.script.split(/\s+/).filter(Boolean).length;
      if (words<(slot.format==='long_video'?650:65)) reasons.push('Incomplete word-for-word video script');
      if (!base.shotLocation || base.shotList.length<3) reasons.push('Incomplete location and shot-by-shot filming direction');
    } else if (!hasFinishedWriting(base)) reasons.push('Incomplete platform-native writing package');
    if (slot.format==='text' && slot.platform==='x' && base.copy.length>280)
      reasons.push(`X text exceeds the 280-character limit (${base.copy.length}/280)`);
    if (studioFormatFields(slot).includes('caption') && !base.caption) reasons.push('Missing final caption');
    if (!hasFinishedWriting(base)) reasons.push('Incomplete platform-native writing package');
    if (base.evidenceId && !evidenceIds.has(base.evidenceId)) reasons.push('Unverified evidence reference');
    // A personal story must be verifiable; commentary without an evidence id
    // is permitted only as owner-reviewed, not silently publication-ready.
    if (!base.evidenceId) reasons.push(base.countryEpisode?'Owner must fact-check country facts before marking ready':'Owner to verify personal facts and any external research');
    if (/stay with the concrete moment|here's the problem|turn one disagreement into an observable question|editorial completion|write a script|capture one real moment/i.test(`${base.script} ${base.copy}`))
      reasons.push('Contains AI writing instructions or generic filler');
    const previousHistory=seen.map(v=>({title:v,hook:''}));
    base.editorial=reviewStudioPost(base,previousHistory);
    if(!base.editorial.pass) reasons.push(...base.editorial.issues.slice(0,5));
    if(base.evidenceId && !evidenceIds.has(base.evidenceId)) {
      base.editorial={...base.editorial,pass:false,score:Math.min(base.editorial.score,6),
        issues:[...base.editorial.issues,'Source evidence ID is not approved']};
    }
    base.status=reasons.length?'needs_review':'ready';
    base.reason=[...new Set(reasons)].join('; ');
    if (!draft) {base.status='writing_failed';base.reason='Writing was interrupted; retry this asset. No additional personal information is required.';base.source='not_generated';}
    return base;
  }

  /** One AI request per asset, with durable checkpoints and a bounded retry budget.
   * Never turn an AI transport/token failure into a request for user evidence.
   */
  async generateDate(date: string, replace = false) {
    this.ensureDate(date);
    if (this.generationJobs.has(date)) return {date,status:'generating',message:'Already generating'};
    this.generationJobs.add(date);
    try {
    const series=await this.series.activePortfolio();
    if (series.length<5 || series.length>8)
      throw new BadRequestException('Activate 5–8 series in Series Studio before generating content');
    let slots=studioBuildSlots(date,series);
    // Never replace a package already handed to production, including published assets.
    const linked=await this.publications.find({'metadata.source':'media-studio','metadata.studioDate':date,deliveryStatus:{$ne:MediaDeliveryStatus.CANCELLED}}).select('metadata').lean();
    const lockedIds=new Set(linked.map(p=>String(p.metadata?.studioPostId)));
    if(series.some(isWorldSeries)){
      const worldPublications=await this.publications.find({'metadata.countryEpisode.number':{$exists:true},deliveryStatus:{$ne:MediaDeliveryStatus.CANCELLED},isActive:{$ne:false}}).select('metadata deliveryStatus publishedAt manualPublishCompletedAt').lean();
      const next=nextWorldEpisode(worldPublications.filter(p=>p.deliveryStatus===MediaDeliveryStatus.PUBLISHED),studioLocalDate());
      const reserved=worldPublications.find(p=>p.deliveryStatus!==MediaDeliveryStatus.PUBLISHED&&(p.metadata?.countryEpisode as {number?:number}|undefined)?.number===next?.number);
      slots=assignWorldEpisode(slots,series,reserved?undefined:next,date,lockedIds);
    }
    if (!slots.length) throw new BadRequestException('No selected series can publish on the supported platforms');
    const missingChannels=['instagram','youtube','linkedin','x'].filter(ch=>!series.some(s=>s.channels.includes(ch)));
    if (missingChannels.length) throw new BadRequestException(`Required weekly platforms have no active series: ${missingChannels.join(', ')}. Enable these platforms on an active series.`);
      const previous=await this.days.findOne({date}).lean();
      const previousById=new Map(((previous?.posts??[]) as unknown as StudioPost[]).map(p=>[p.id,p]));
      const [ctx,recent,trends]=await Promise.all([this.context(),this.recentCopy(date),
        typeof this.series.trendSignals==='function' ? this.series.trendSignals().catch(()=>({available:false,entries:[]})) : Promise.resolve({available:false,entries:[]})]);
      const evidenceIds=new Set(ctx.evidence.map(e=>e.id));
      const matches=(slot:StudioSlot,post:StudioPost|undefined)=>post && post.seriesKey===slot.seriesKey && JSON.stringify(post.countryEpisode??null)===JSON.stringify(slot.countryEpisode??null);
      const posts=slots.map(slot=>{const old=previousById.get(slot.id);return old&&(lockedIds.has(slot.id)||matches(slot,old))?studioPostForFormat(old):this.normalize(slot,undefined,evidenceIds,[]);});
      for(const old of previousById.values())if(lockedIds.has(old.id)&&!posts.some(p=>p.id===old.id))posts.push(studioPostForFormat(old));
      const pending=slots.filter(slot=>{
        const post=previousById.get(slot.id);
        // Default fills only unfinished writing, preserving review-only and ready packs.
        // An explicit Rewrite Day may rewrite reviewed content as well.
        return !lockedIds.has(slot.id) && (replace || !matches(slot,post) || !hasFinishedWriting(post) || (post?.status!=='ready' && post?.editorial?.version!=='studio-editorial-v3'));
      });
      if (!pending.length) {
        const ready=posts.filter(p=>p.status==='ready').length;
        if(previous)await this.days.updateOne({date},{$set:{posts,status:ready===posts.length?'complete':'needs_attention',lastError:''}});
        return {date,status:ready===posts.length?'complete':'needs_attention',
          total:posts.length,ready,written:posts.filter(hasFinishedWriting).length,unfinished:posts.filter(p=>!hasFinishedWriting(p)).length,retained:0,needsAttention:posts.length-ready,skippedAi:true};
      }
      const maxCalls=envBound('HSAKAA_MEDIA_STUDIO_MAX_CALLS_PER_DAY',18,1,30);
      const maxBudget=envBound('HSAKAA_MEDIA_STUDIO_OUTPUT_TOKEN_BUDGET',150000,2500,250000);
      let calls=0,outputReserved=0,inputTokens=0,outputTokens=0,reasoningTokens=0;
      const unresolved:string[]=[];
      let retained=0;
      const checkpoint=async(error='')=>{
        const ready=posts.filter(p=>p.status==='ready').length;
        await this.days.updateOne({date},{$set:{posts,generatedAt:new Date(),
          status:ready===posts.length?'complete':'needs_attention',lastError:error,
          generationUsage:{calls,inputTokens,outputTokens,reasoningTokens,outputReserved,
            maxCalls,maxOutputBudget:maxBudget}}},{upsert:true});
      };
      await this.days.updateOne({date},{$set:{posts,status:'generating',lastError:''}}, {upsert:true});
      for (const [pendingIndex,slot] of pending.entries()) {
        const index=posts.findIndex(p=>p.id===slot.id);
        if (index<0) continue;
        const limit=STUDIO_OUTPUT_CAPS[slot.format];
        if(calls>=maxCalls || outputReserved+limit>maxBudget){
          if(!hasFinishedWriting(posts[index])) posts[index]={...posts[index],status:'writing_failed',source:'not_generated',
            reason:'Configured writing budget reached. Use Generate All 7 Days or Complete Missing Writing to resume.'};
          if(!hasFinishedWriting(posts[index]))unresolved.push(`${slot.platform} ${slot.format}: configured writing budget reached`);
          else retained++;
          await checkpoint('Writing budget reached; completed packs were saved.');
          continue;
        }
        const selected=series.find(x=>x.key===slot.seriesKey);
        const slotInstructions={...slot,angle:selected?.angle,audience:selected?.audience,
          creativeDirection:selected?.creativeDirection,sourceTopics:selected?.sourceTopics,
          topicKeywords:selected?.topicKeywords};
        const references=recent.slice(0,16).map(({title,hook,seriesKey})=>({title,hook,seriesKey}));
        const slotRecent=recent.filter(p=>!slot.countryEpisode||p.countryEpisode?.number!==slot.countryEpisode.number);
        const seen=[...slotRecent.map(p=>studioFingerprint(`${p.title} ${p.hook}`)),...posts.filter((p,i)=>i!==index&&hasFinishedWriting(p))
          .map(p=>studioFingerprint(`${p.title} ${p.hook}`))];
        let draft:Draft | undefined;
        let best:StudioPost|undefined;
        let feedback:string[]=replace&&hasFinishedWriting(posts[index])?['Create a genuinely different subject or narrative angle from the existing package (keep the assigned country if any).']:[];
        const history=[...slotRecent,...posts.filter((p,i)=>i!==index&&hasFinishedWriting(p)).map(p=>({...p,copy:studioBody(p)}))];
        let failure='';
        // Bounded quality repair, not just transport retries.
        for(let attempt=0;attempt<3;attempt++) {
          const remaining=pending.slice(pendingIndex+1);
          const settings=studioAttemptSettings(slot.format,attempt);
          const attemptLimit=settings.maxOutputTokens;
          // Reserve one initial attempt for each later asset before spending on rewrites.
          if(calls>=maxCalls || outputReserved+attemptLimit>maxBudget || (attempt>0&&(calls+1+remaining.length>maxCalls || outputReserved+attemptLimit+remaining.reduce((sum,s)=>sum+STUDIO_OUTPUT_CAPS[s.format],0)>maxBudget))) break;
          calls++;outputReserved+=attemptLimit;
          try {
            const answer=await this.ai.generateStructuredResponse<{posts:Draft[]}>({
              name:'hsakaa_media_studio_v7_asset',
              model:process.env.HSAKAA_MEDIA_STUDIO_MODEL || process.env.HSAKAA_MEDIA_MODEL || 'gpt-5.4-mini',
              ...settings,verbosity:'low',
              instructions:this.instructions()+`\nWRITE EXACTLY ONE ${slot.platform} ${slot.format} ASSET. Return exactly one posts[] element with the requested slotId. Do not write other slots. The content must be usable verbatim. ${slot.format==='text'?'TEXT POST ONLY: copy must begin exactly with the selected hook; leave all script and shooting fields EMPTY. Never generate a reel or video outline.':''} ${attempt?'Rewrite the weak points below, choose a fresh creative angle if duplicate, and keep the required body complete.':''}`,
              schema:this.schema(slot),
              input:JSON.stringify({date,slot:slotInstructions,approvedContext:this.focusedContext(ctx,slot,selected),
                previousPosts:references,editorialFeedback:feedback,previousCandidate:best,previousPackage:replace&&hasFinishedWriting(posts[index])?posts[index]:undefined,verifiedTrends:trends.available?trends.entries.slice(0,6):[],
                otherCurrentDayHooks:posts.filter((p,i)=>i!==index&&p.hook).map(p=>p.hook).slice(0,7)}),
            });
            inputTokens+=answer.usage.inputTokens;outputTokens+=answer.usage.outputTokens;
            reasoningTokens+=answer.usage.reasoningTokens;
            draft=answer.data?.posts?.find(p=>p.slotId===slot.id);
            if (!draft) throw new Error('AI did not return the requested slotId');
            failure='';
            const candidate=this.normalize(slot,draft,evidenceIds,seen);
            const editorial=reviewStudioPost(candidate,history);
            if(candidate.evidenceId&&!evidenceIds.has(candidate.evidenceId)){editorial.pass=false;editorial.score=Math.min(editorial.score,6);editorial.issues.push('Source evidence ID is not approved');}
            candidate.editorial=editorial;
            if(!editorial.pass){candidate.status='needs_review';candidate.reason=[candidate.reason,...editorial.issues].filter(Boolean).join('; ');}
            if(replace&&hasFinishedWriting(posts[index])&&candidate.fingerprint===posts[index].fingerprint){feedback=['The result repeated the original. Create a different angle, opening and ending.'];continue;}
            if(!best || (hasFinishedWriting(candidate)&&!hasFinishedWriting(best)) || (hasFinishedWriting(candidate)===hasFinishedWriting(best)&&editorial.score>(best.editorial?.score??0)))best=candidate;
            feedback=[...editorial.issues,candidate.reason].filter(Boolean);
            if(editorial.pass&&hasFinishedWriting(candidate))break;
          } catch(error) {
            failure=error instanceof Error?error.message:String(error);
            outputTokens+=Number(failure.match(/outputTokens=(\d+)/)?.[1]??0);
            reasoningTokens+=Number(failure.match(/reasoningTokens=(\d+)/)?.[1]??0);
            feedback=[...feedback,'Previous response was incomplete. Return only the requested schema, compact directions, and the complete publishable body.'];
            this.logger.warn(`Media Studio ${date} ${slot.id} (attempt ${attempt+1}): ${failure}`);
            // Most invalid responses are not recoverable by repeating the same prompt.
            if(!/max_output_tokens|was empty|was not valid JSON|did not return the requested slotId|timeout|timed out|429|5\d\d|connection/i.test(failure))break;
          }
        }
        if (best && hasFinishedWriting(best)) {
          const next=best;
          const matchedTrend=matchVerifiedCreatorTrend(next.title, studioBody(next), trends);
          next.trend=matchedTrend?{status:'verified_signal',...matchedTrend}:{status:'evergreen'};
          // A bad AI response should not destroy an existing complete pack.
          if(hasFinishedWriting(posts[index]) && !(replace&&next.editorial?.pass) && ((posts[index].status==='ready' && next.status!=='ready') || (posts[index].editorial?.score??0)>(next.editorial?.score??0))) {
            retained++;
            // Keep the original content and editorial status unchanged.
          } else {posts[index]=next;}
        } else if(!hasFinishedWriting(posts[index])) {
          posts[index]={...posts[index],status:'writing_failed',source:'not_generated',
            reason:failure?'AI response could not be completed after automatic retries. Use Complete Missing Writing to resume.':
              'AI did not return a complete platform-native package. Retry this asset.'};
          unresolved.push(`${slot.platform} ${slot.format}: ${failure?'AI response incomplete or unavailable':'required writing fields incomplete'}`);
        } else {retained++;}
        await checkpoint(unresolved.length ? 'Some writing remains unfinished. Completed packages were saved.':'');
      }
      const ready=posts.filter(p=>p.status==='ready').length;
      const unfinished=posts.filter(p=>!hasFinishedWriting(p)).length;
      const error=unfinished?`Writing unfinished: ${unresolved.join('; ')||`${unfinished} protected or incomplete packages`}`:'';
      await checkpoint(error);
      return {date,status:ready===posts.length?'complete':'needs_attention',
        total:posts.length,ready,written:posts.length-unfinished,unfinished,retained,needsAttention:posts.length-ready,calls,
        ...(error?{error}:{})};
    } finally {this.generationJobs.delete(date);}
  }

  generationStatus() { return {job:this.currentJob}; }

  assertWritingIdle() {
    if(this.currentJob?.status==='running'||this.generationJobs.size)
      throw new BadRequestException('Writing is already running. Check generation progress before starting another operation.');
  }

  // HTTP starts a server-side job immediately; each date persists its own checkpoints.
  // This state is process-local. After a restart, Fill Missing resumes persisted work.
  startGeneration(date?:string,replace=false) {
    if(date!==undefined)this.ensureDate(date);
    this.assertWritingIdle();
    const today=studioLocalDate();
    const job:StudioGenerationJob={id:randomUUID(),mode:replace?'rewrite':'fill',
      dates:date?[date]:Array.from({length:7},(_,i)=>studioAddDays(today,i)),status:'running',currentDate:null,results:[]};
    this.currentJob=job;
    void this.executeGeneration(job);
    return job;
  }

  private async executeGeneration(job:StudioGenerationJob) {
    try {
      for(const date of job.dates){
        job.currentDate=date;
        try {
          const result=await this.generateDate(date,job.mode==='rewrite');
          job.results.push(result);
        } catch(error) {
          const message=error instanceof Error?error.message:String(error);
          this.logger.error(`Media Studio ${date}: ${message}`);
          job.results.push({date,status:'error',error:message});
        }
      }
    } finally {job.currentDate=null;job.status='finished';}
  }

  async generateRolling() {
    if(this.currentJob?.status==='running'||this.generationJobs.size)return [];
    const job=this.startGeneration();
    // Scheduled calls also use the same job coordinator; the work is executed once.
    return job;
  }

  /** Up to three bounded rewrite requests. Retains the original unless an independent
   * assessment finds a meaningful editorial improvement. Never regenerates a day.
   */
  async improvePost(date:string,id:string) {
    this.ensureDate(date);
    if(this.generationJobs.has(date)||this.currentJob?.status==='running')throw new BadRequestException('Writing is already running. Retry after it finishes.');
    this.generationJobs.add(date);
    try {
      const original=await this.days.findOne({date}).lean();
      const previous=((original?.posts??[]) as unknown as StudioPost[]).find(p=>p.id===id);
      const old=previous?studioPostForFormat(previous):undefined;
      if(!old)throw new NotFoundException('Writing package not found');
      if(!hasFinishedWriting(old))throw new BadRequestException('Complete missing writing with Retry Unfinished before editorial improvement.');
      const [ctx,history]=await Promise.all([this.context(),this.recentCopy(date)]);
      const eligible=[...history.filter(p=>!old.countryEpisode||p.countryEpisode?.number!==old.countryEpisode.number),...((original?.posts??[]) as unknown as StudioPost[]).filter(p=>p.id!==id&&p.title).map(p=>({...p,copy:studioBody(studioPostForFormat(p))}))];
      const before=reviewStudioPost(old,eligible);
      if(isWorldSeries(old)&&!old.countryEpisode)throw new BadRequestException('Regenerate the legacy country draft to assign the correct episode.');
      if(before.pass)return {improved:false,post:old,editorial:before,reason:'Already meets independent editorial gate; no AI call made.'};
      const slot:StudioSlot={id:old.id,date:old.date,platform:old.platform,format:old.format,seriesKey:old.seriesKey,seriesName:old.seriesName,countryEpisode:old.countryEpisode};
      const selected=(await this.series.activePortfolio()).find(x=>x.key===old.seriesKey);
      if(!selected || !selected.channels.includes(old.platform))throw new BadRequestException('Series is not active on this platform. Review the series assignment before rewriting.');
      let best=old, bestReview=before;
      let usage:Awaited<ReturnType<AiService['generateStructuredResponse']>>['usage']|undefined;
      for(let attempt=0;attempt<3;attempt++){
        let output:Awaited<ReturnType<AiService['generateStructuredResponse']>>;
        try { output=await this.ai.generateStructuredResponse<{posts:Draft[]}>({
          name:'hsakaa_media_studio_v7_editorial_single_rewrite',
          model:process.env.HSAKAA_MEDIA_STUDIO_MODEL||process.env.HSAKAA_MEDIA_MODEL||'gpt-5.4-mini',
          ...studioAttemptSettings(slot.format,attempt),verbosity:'low',
          instructions:this.instructions()+`\nRevise ONLY this package. Fix independent reviewer issues: ${bestReview.issues.join(' | ')}. Maintain the verified facts and exactly one slotId. No placeholders.`,
          schema:this.schema(slot),
          input:JSON.stringify({date,slot,previous:best,approvedContext:this.focusedContext(ctx,slot,selected),conflictingHistory:eligible.slice(0,12).map(h=>({title:h.title,hook:h.hook}))}),
        }); } catch(error) {
          const message=error instanceof Error?error.message:String(error);
          this.logger.warn(`Media Studio rewrite ${id}: ${message}`);
          if(!/max_output_tokens|was empty|was not valid JSON|timeout|timed out|429|5\d\d|connection/i.test(message))throw error;
          continue;
        }
        usage=output.usage;
        const draft=(output.data as {posts:Draft[]})?.posts?.find(p=>p.slotId===id);
        if(!draft)break;
        const candidate=this.normalize(slot,draft,new Set(ctx.evidence.map(e=>e.id)),eligible.map(h=>studioFingerprint(`${h.title} ${h.hook}`)));
        const review=reviewStudioPost(candidate,eligible);
        if(candidate.evidenceId&&!ctx.evidence.some(e=>e.id===candidate.evidenceId)){review.pass=false;review.score=Math.min(review.score,6);review.issues.push('Source evidence ID is not approved');}
        candidate.editorial=review;
        if(!review.pass){candidate.status='needs_review';candidate.reason=review.issues.join('; ');}
        if(hasFinishedWriting(candidate)&&review.dimensions.originality>=8&&(review.score>bestReview.score||review.pass&&!bestReview.pass)){best=candidate;bestReview=review;}
        if(bestReview.pass)break;
      }
      if(best===old||(!bestReview.pass&&bestReview.score<before.score+0.2))return {improved:false,post:old,editorial:before,reason:'Rewrite did not measurably improve independent quality; original retained.'};
      const rewritten=best, after=bestReview;
      // Re-read immediately before writing so a concurrent update cannot silently
      // replace a more recent edit or an approved package.
      const record=await this.days.findOne({date});
      if(!record)throw new NotFoundException('Media day no longer exists');
      const posts=record.posts as unknown as StudioPost[];
      const index=posts.findIndex(p=>p.id===id);
      if(index<0||posts[index].fingerprint!==old.fingerprint)
        throw new BadRequestException('This package changed during rewrite; the new draft was not applied.');
      posts[index]=rewritten;
      record.markModified('posts');
      await record.save();
      return {improved:true,post:rewritten,editorial:after,previousScore:before.score,
        usage,reason:after.pass?'Passed independent editorial preflight':'Improved, but still needs editorial review'};
    } finally {this.generationJobs.delete(date);}
  }

  async updatePost(date:string, id:string, change: { status?:string; title?:string; hook?:string; script?:string; copy?:string; caption?:string }) {
    this.ensureDate(date);
    if(this.generationJobs.has(date)||this.currentJob?.status==='running')throw new BadRequestException('Writing is already running. Retry after it finishes.');
    const record=await this.days.findOne({date});
    if(!record) throw new NotFoundException('Media day not found');
    const posts=record.posts as unknown as StudioPost[];
    const post=posts.find(p=>p.id===id);
    if(!post) throw new NotFoundException('Post not found');
    if(post.format==='text' && typeof change.script==='string' && change.script.trim())
      throw new BadRequestException('Text posts have no video script; update the publishable copy instead.');
    for(const field of ['title','hook','script','copy','caption'] as const) {
      if(typeof change[field]==='string') post[field]=trim(change[field],field==='script'?15000:4000);
    }
    Object.assign(post,studioPostForFormat(post));
    if(change.status){
      if(!['ready','needs_review','needs_input'].includes(change.status))
        throw new BadRequestException('Invalid editorial status');
      // Manual approval, not auto-publishing. The owner must still approve publication elsewhere.
      if(change.status==='ready'&&!hasFinishedWriting(post))
        throw new BadRequestException(post.format==='text'?'Complete the publishable text and opening hook before marking ready.':'Finish the script, caption, hook and production directions before marking ready.');
      if(change.status==='ready') {
        if(isWorldSeries(post)&&!post.countryEpisode)throw new BadRequestException('Regenerate the legacy country draft to assign the correct episode.');
        const [history,ctx]=await Promise.all([this.recentCopy(date),this.context()]);
        if(post.evidenceId && !ctx.evidence.some(e=>e.id===post.evidenceId))
          throw new BadRequestException('Source evidence is not currently approved; cannot mark writing ready.');
        const editorial=reviewStudioPost(post,[...history.filter(p=>!post.countryEpisode||p.countryEpisode?.number!==post.countryEpisode.number),...posts.filter(p=>p.id!==id&&p.title).map(p=>({...p,copy:studioBody(studioPostForFormat(p))}))]);
        post.editorial=editorial;
        if(!editorial.pass) throw new BadRequestException(`Editorial gate ${editorial.score}/10: ${editorial.issues.slice(0,3).join('; ')}. Improve the ${post.format==='text'?'publishable text':'script'} first.`);
      }
      post.status=change.status as StudioPost['status'];
      post.reason=change.status==='ready'?'Owner marked writing ready; publishing still requires approval':post.reason;
    }
    post.fingerprint=studioFingerprint(`${post.title} ${post.hook} ${studioBody(post)}`);
    if(change.status!=='ready'){
      post.editorial=reviewStudioPost(post);
      if(post.status==='ready'&&!post.editorial.pass){post.status='needs_review';post.reason=post.editorial.issues.join('; ');}
    }
    record.markModified('posts');
    await record.save();
    return post;
  }

  async growth() {
    const now=new Date();
    const since=new Date(now.getTime()-7*86_400_000);
    const [accountSnapshots,posts,snapshots,audienceSignals]=await Promise.all([
      this.accounts.find({capturedAt:{$gte:new Date(now.getTime()-35*86_400_000)}}).sort({capturedAt:-1}).lean(),
      this.publications.find({deliveryStatus:MediaDeliveryStatus.PUBLISHED,
        $or:[{publishedAt:{$gte:since}},{manualPublishCompletedAt:{$gte:since}}]})
        .select('_id platform publishedAt manualPublishCompletedAt').lean(),
      this.metrics.find({capturedAt:{$gte:since}}).sort({capturedAt:-1}).lean(),
      this.audience.find({generatedAt:{$gte:since},isActive:true}).sort({occurrences:-1,confidence:-1}).limit(8).lean(),
    ]);
    const byPlatform = ['instagram','youtube','linkedin','x'].map(platform=>{
      const accountData=accountSnapshots.filter(x=>x.platform===platform);
      const latest=accountData[0];
      const prior=accountData.find(x=>x.capturedAt<new Date(now.getTime()-7*86_400_000));
      const latestCount=latest?platform==='youtube'?latest.subscribers:latest.followers:null;
      const previousCount=prior?platform==='youtube'?prior.subscribers:prior.followers:null;
      return {platform,followers:latestCount??null,weeklyChange:latestCount!=null&&previousCount!=null?latestCount-previousCount:null,
        target:1000,remaining:latestCount!=null?Math.max(0,1000-latestCount):null,
        note:latest?'Latest connected/manual account snapshot':'No account metric data'};
    });
    const metricsByPub=new Map<string,typeof snapshots>();
    for(const snapshot of snapshots){
      const id=String(snapshot.mediaPublicationId??'');
      if(!id)continue;
      const values=metricsByPub.get(id)??[];values.push(snapshot);metricsByPub.set(id,values);
    }
    const reviews=posts.map(post=>{
      const age=(now.getTime()-new Date(post.publishedAt??post.manualPublishCompletedAt??now).getTime())/3_600_000;
      const all=metricsByPub.get(String(post._id))??[];
      const select=(period:MetricSnapshotPeriod)=>all.find(x=>x.period===period);
      const data=(snap?:MediaMetricSnapshot|null)=>snap?{views:snap.views,reach:snap.reach,likes:snap.likes,
        comments:snap.comments,shares:snap.shares,saves:snap.saves,followersGained:snap.followersGained}:null;
      return {publicationId:String(post._id),platform:post.platform,ageHours:Math.floor(age),
        review24:age<24?{status:'not_due'}:select(MetricSnapshotPeriod.TWENTY_FOUR_HOURS)?
          {status:'available',metrics:data(select(MetricSnapshotPeriod.TWENTY_FOUR_HOURS))}:{status:'awaiting_metrics'},
        review72:age<72?{status:'not_due'}:select(MetricSnapshotPeriod.SEVENTY_TWO_HOURS)?
          {status:'available',metrics:data(select(MetricSnapshotPeriod.SEVENTY_TWO_HOURS))}:{status:'awaiting_metrics'}};
    });
    return {generatedAt:now.toISOString(),goal:'First 1,000 genuine followers/subscribers per network',
      platforms:byPlatform,weeklyAudienceNote:'These are observed questions and engagement themes, not inferred personal traits. Demographics require provider-level audience data and permissions.',
      audienceSignals:audienceSignals.map(x=>({type:x.type,topic:x.topic,summary:x.summary,occurrences:x.occurrences,
        platforms:x.platforms,recommendedContentAngle:x.recommendedContentAngle,confidence:x.confidence})),
      publications:reviews,available24:reviews.filter(x=>x.review24.status==='available').length,
      available72:reviews.filter(x=>x.review72.status==='available').length};
  }
}
