import { lockedOpeningMatches, type HookPlan } from './media-hook-planner';
/** Independent, zero-token editorial preflight for Media Studio V7.
 * This evaluates delivered copy, not fields the writing model claims to have filled.
 * It is a conservative screening heuristic, NOT a promise of audience retention.
 */
import { reviewMatches, validateReview, reviewDigest, conceptConflicts, actualBrandHistory, streamHistory, BRAND_VERSION, type BrandHistory } from './media-brand-intelligence';
import { StudioPost, studioFingerprint, studioSimilar } from './media-studio-policy';

export type StudioQualityDimension = 'hook'|'story'|'originality'|'authenticity'|'entertainment'|'platform';
export type StudioEditorialResult = {
  score:number;pass:boolean;dimensions:Record<string,number>;
  issues:string[];version:string;
};
export const STUDIO_QUALITY_TARGET=9;
const round=(v:number)=>Math.round(Math.max(0,Math.min(10,v))*10)/10;
const words=(v:string)=>String(v||'').trim().split(/\s+/).filter(Boolean);
const normalize=(v:string)=>studioFingerprint(v);
const generic=/(?:here is (?:the|a) (?:lesson|thing|experiment)|the first step can still be small|that is not a victory speech|not a motivational speech|the problem isn't a lack of inspiration|try it once, notice what happens|i do not think the answer is|it is worth remembering|a better question|the practical difference is|i care more about the next real attempt|stay with the concrete moment|pick one real practice moment|your audience|say this on camera|use a stronger hook|write a script|film this shot)/i;
const productionSpeech=/(?:^|[.!?]\s+)(?:film|cut to|add b-roll|show the viewer|camera pans|insert footage|zoom in|capture a clip|on.screen text|punch.in|voiceover direction|say this line)\b/i;
const specificity=/\b(?:chess|guitar|spanish|book|chapter|dog|coach|academy|football|cricket|parent|player|invoice|shipping|freight|container|customer|meeting|bug|screen|payment|calendar|voice|piano|school|street|kitchen|desk|notebook|airport|train|phone|app|deadline|rehearsal|walk|practice|conversation|interview|feature|dashboard|test|refund|booking|reel|camera|mic|microphone|chord|pawn|move|code|deployment|release)\b/i;
const action=/\b(?:tried|tested|opened|closed|played|recorded|asked|answered|built|wrote|read|watched|looked|clicked|changed|noticed|stopped|failed|laughed|learned|showed|removed|kept|said|started|decided|measured|discovered|compared|practised|practiced)\b/i;
const contrast=/\b(?:but|until|instead|yet|however|actually|except|although|then|turned out|rather than|even though|versus|vs\.?|on the other hand)\b/i;
const firstSentence=(t:string)=>String(t||'').split(/(?<=[.!?])\s+|\n/).find(Boolean)?.trim()||'';
function related(a:string,b:string){
  const na=normalize(a),nb=normalize(b);
  if(!na||!nb)return false;
  if(na===nb || na.includes(nb) && nb.length>=35 || nb.includes(na) && na.length>=35)return true;
  return studioSimilar(na,nb)>=0.81;
}
export function technicalStudioReview(post:Pick<StudioPost,'title'|'hook'|'script'|'copy'|'format'|'platform'|'evidenceId'|'shotList'|'slides'|'caption'|'seriesKey'|'countryEpisode'> & Partial<Pick<StudioPost,'shotLocation'>>,
  history:ReadonlyArray<{title?:string;hook?:string;copy?:string;fingerprint?:string;seriesKey?:string}>=[],
):StudioEditorialResult {
  const countryDiscovery=!!post.countryEpisode||/^(world-a-to-z|world-a-z)$/.test(post.seriesKey||'');
  const video=['reel','short','long_video'].includes(post.format);
  const body=String(video?post.script:['carousel','story'].includes(post.format)?post.slides.map(s=>[s.headline,s.copy].filter(Boolean).join('. ')).join('\n'):post.format==='text'?post.copy:post.caption||'');
  const hook=String(post.hook||'').trim();
  const headline=`${post.title||''} ${hook}`;
  const text=words(body);
  const issues:string[]=[];
  const spokenOrText=video || post.format==='text';
  const story=post.format==='story';
  const visual=story||post.format==='carousel'||post.format==='image';
  const hasDetail=(t:string)=>specificity.test(t)||/\b\d+\b|\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+\b/.test(t);
  const hookIsFirst=!spokenOrText || normalize(firstSentence(body)).startsWith(normalize(hook).slice(0,28));
  let h=7.6;
  if(words(hook).length>=5 && words(hook).length<=21)h+=0.8;
  else {h-=2;issues.push('Hook is too short, too long, or generic');}
  if(hasDetail(hook))h+=0.9;
  else {h-=1.3;issues.push('Opening needs a concrete subject or visible situation');}
  if(contrast.test(hook)||/[!?]/.test(hook))h+=0.5;
  if(!hookIsFirst){h-=3;issues.push(video?'Spoken script must begin with the selected hook':'Publishable text must begin with the selected hook');}
  if(generic.test(hook)){h-=3;issues.push('Opening uses a recycled motivational template');}

  let s=6.7;
  const sentences=body.split(/(?<=[.!?])\s+|\n+/).filter(x=>x.trim().length>10);
  if(sentences.length >= (video?5:post.format==='carousel'?5:story?1:2))s+=0.6;
  if(hasDetail(body))s+=0.9;else {s-=1.7;issues.push('Story lacks a concrete scene, object, or situation');}
  if(action.test(body)||countryDiscovery)s+=0.8;else {s-=0.9;issues.push('Story needs a visible action or decision');}
  if(contrast.test(body)||countryDiscovery&&/[?]|\b(?:because|known for|means|called|fact)\b/i.test(body))s+=0.8;else {s-=1;issues.push('No meaningful tension, contrast, or turn');}
  if(sentences.length>=(story?2:4) && !related(sentences[0],sentences[sentences.length-1]))s+=0.5;
  if(story && post.slides.length>=1 && post.slides.every(frame=>frame.copy.trim()&&frame.visual.trim()&&words(frame.copy).length<=35))s+=0.5;
  if(generic.test(body)){s-=2.4;issues.push('Generic filler or an instruction appears in the final copy');}
  if(video && productionSpeech.test(body)){s-=3.5;issues.push('Filming instructions appear inside spoken dialogue');}
  if(video && post.format==='long_video' && text.length<650){s-=2.6;issues.push('Long-form script is too short to develop a complete story');}
  if(video && post.format!=='long_video' && (text.length<65||text.length>170)){s-=1.9;issues.push('Short-form script length needs editing for retention');}
  const xOverLimit=post.format==='text' && post.platform==='x' && body.length>280;
  if(xOverLimit){issues.push(`X text exceeds the 280-character limit (${body.length}/280)`);}
  if(post.format==='carousel' && post.slides.length<6){s-=1.5;issues.push('Carousel needs a developed visual progression');}
  if(post.format==='carousel' && new Set(post.slides.map(x=>normalize(x.headline))).size<post.slides.length){s-=2;issues.push('Carousel repeats slide headlines');}

  const contentKey=`${headline} ${body.slice(0,300)}`;
  const duplicates=history.filter(h=>related(headline,`${h.title||''} ${h.hook||''}`) ||
    (String(h.copy||'').length>=50 && related(body.slice(0,450),String(h.copy).slice(0,450))));
  let o=duplicates.length?2.5:9.5;
  if(duplicates.length)issues.push('Near-duplicate of existing planned or published content');
  const phrases=body.toLowerCase().match(/\b(?:the first step|small experiment|real attempt|a better question|not a victory speech)\b/g)||[];
  if(phrases.length>1)o-=1.7;
  if(generic.test(body))o-=2.5;

  let a=post.evidenceId?9.5:post.countryEpisode?9:6.5;
  if(!post.evidenceId)issues.push(post.countryEpisode?'Educational country facts require owner verification before approval':'No approved source evidence: personal-story claims require verification');
  // First-person past-tense anecdotes need an approved source, not an invented recollection.
  if(!post.evidenceId && /\b(?:i|we) (?:saw|built|met|spoke|tried|learned|realized|realised|failed|visited|received|was told)\b/i.test(body)){
    a=2;issues.push('Unverified first-person anecdote');
  }
  let e=6.9;
  if(hasDetail(body))e+=0.9;
  if(sentences.length>=2&&!related(sentences[0],sentences[sentences.length-1]))e+=0.5;
  if(contrast.test(body))e+=0.7;
  if(/\b(?:funny|laughed|laugh|awkward|surprising|ridiculous|honestly|unexpected|mistake|oops|plot twist)\b/i.test(body))e+=0.6;
  if(generic.test(body))e-=2;
  // Native fit is earned through concrete deliverables, not a constant ceiling.
  let p=6.5;
  if(post.seriesKey)p+=0.5;
  if(video){
    if(post.shotList?.length>=3 && post.shotList.every(x=>x.shot&&x.direction))p+=1.2;
    if(post.caption)p+=0.6;
    if(text.length>=(post.format==='long_video'?650:65) && (post.format==='long_video'||text.length<=170))p+=1.2;
  } else if(story){
    if(post.slides.length>=1&&post.slides.length<=4)p+=1;
    if(post.slides.every(x=>x.copy.trim()&&x.visual.trim()&&words(x.copy).length<=35))p+=1.5;
    if(post.slides.length&&post.slides.every(x=>words(x.copy).length<=22))p+=0.5;
  } else if(post.format==='carousel'){
    if(post.slides.length>=6&&post.slides.every(x=>x.copy&&x.visual))p+=2;
    if(post.caption)p+=1;
  } else if(post.format==='text'){
    if(hookIsFirst)p+=1;
    if(!xOverLimit&&text.length>=8)p+=1;
    if(!generic.test(body))p+=1;
  } else if(visual && post.caption)p+=2;
  const invalidStory=story&&(!post.slides.length||post.slides.length>4||post.slides.some(x=>!x.copy.trim()||!x.visual.trim()||words(x.copy).length>35));
  if(invalidStory)issues.push('Story needs 1–4 visual frames with concise overlay copy (maximum 35 words per frame)');
  const dimensions={hook:round(h),story:round(s),originality:round(o),authenticity:round(a),entertainment:round(e),platform:round(p)};
  const score=round(h*.20+s*.25+o*.20+a*.15+e*.10+p*.10);
  const wrongCountry=!!post.countryEpisode && !normalize(`${post.title} ${hook} ${body}`).includes(normalize(post.countryEpisode.country));
  if(wrongCountry)issues.push('Assigned country is missing from the writing');
  const world=!!post.countryEpisode||/^(world-a-to-z|world-a-z)$/.test(post.seriesKey||'');
  const travelClaim=world&&/\b(?:i|we) (?:landed in|arrived in|flew to|travelled to|traveled to|visited|walked through|checked into|am here in|are here in)\b/i.test(`${headline} ${body} ${post.caption}`);
  const locations=[post.shotLocation??'',...(post.shotList??[]).map(x=>`${x.shot} ${x.direction}`),...(post.slides??[]).map(x=>x.visual)].join(' ');
  const travelProduction=world&&/\b(?:film|shoot|capture|record)\b[^.!?]{0,60}\b(?:airport departure|hotel room abroad|foreign streets|on location abroad|at the destination)\b/i.test(locations);
  const destinationLocation=world&&!!post.countryEpisode&&!!post.shotLocation&&normalize(post.shotLocation).includes(normalize(post.countryEpisode.country))&&!/\b(?:mumbai|desk|home|office|map|archive|illustration|studio|screen)\b/i.test(post.shotLocation);
  if(travelClaim||travelProduction||destinationLocation)issues.push('World A to Z is filmed from Mumbai; remove implied foreign travel or destination filming.');
  const forcedLesson=world&&/\b(?:life (?:is|was) (?:like|a journey)|(?:this|it) (?:taught|teaches|reminded|reminds) me (?:that|about)|(?:lesson|metaphor) (?:for|about) (?:life|success|resilience|leadership)|we all need to remember)\b/i.test(sentences.slice(-2).join(' '));
  if(forcedLesson)issues.push('Country discovery ends in a forced personal lesson; replace it with a factual reveal, joke or audience question.');
  const hardBlock=forcedLesson||travelClaim||travelProduction||destinationLocation||wrongCountry || duplicates.length>0 || generic.test(body) || (spokenOrText && !hookIsFirst) ||
    (video && productionSpeech.test(body)) || xOverLimit || invalidStory || (!post.evidenceId && a<4);
  const pass=!hardBlock && score>=STUDIO_QUALITY_TARGET && dimensions.hook>=8 && dimensions.story>=8 &&
    dimensions.originality>=8 && dimensions.authenticity>=7.5;
  if(score<STUDIO_QUALITY_TARGET)issues.push(`Independent editorial preflight ${score}/10, target ${STUDIO_QUALITY_TARGET}/10`);
  return {score,pass,dimensions,issues:[...new Set(issues)],version:'studio-editorial-v3'};
}

/** Deterministic validation is not a creative score. Legacy or edited content needs a new independent review. */
export function reviewStudioPost(post:StudioPost,history:readonly BrandHistory[]=[]):StudioEditorialResult {
  history=streamHistory(post,history);
  const technical=technicalStudioReview(post,actualBrandHistory(history));
  const r=post.brandReview&&post.brandReview.digest===reviewDigest(post)?validateReview(post.brandReview,post.brandReview.digest):undefined;
  const structural=technical.issues.filter(x=>/near-duplicate|template|filler|filming instructions|280-character|must begin|assigned country|filmed from Mumbai|forced personal lesson|unverified first-person anecdote|incomplete|story needs 1|too short to develop|length needs editing|carousel repeats|carousel needs/i.test(x));
  const conflicts=post.concept?conceptConflicts(post.concept,post.concept.hookPlanId?.startsWith('episode:direct:')&&!post.countryEpisode?history.map(h=>({...h,attemptOnly:true})):history):[];
  if(/[—]/.test(`${post.title} ${post.hook} ${post.script} ${post.copy} ${post.caption} ${post.slides.map(s=>s.copy).join(' ')}`))structural.push('Remove em dashes from audience copy');
  if(post.concept&&post.concept.evidenceId!==post.evidenceId)structural.push('Selected source changed');
  if(post.concept?.hookPlanId&&!lockedOpeningMatches(post,post.concept as HookPlan))structural.push('Reserved hook must be the actual first line or visual headline');
  if(post.countryEpisode&&post.concept?.hookPlanId&&!post.concept.researchSources?.length)structural.push('Documentary research sources required before this country episode can be approved');
  const issues=[...new Set([...(r?[...r.issues,...r.hardBlocks]:['Independent creative review required; previous heuristic ratings are not creative scores']),...structural,...conflicts])];
  return {version:BRAND_VERSION,score:r?.score??0,dimensions:r?.dimensions??{},pass:!!r&&reviewMatches(post)&&structural.length===0&&conflicts.length===0,issues};
}
