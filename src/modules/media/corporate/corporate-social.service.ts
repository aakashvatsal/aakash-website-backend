import { approvedWriting } from './corporate-approval-policy';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Connection } from 'mongoose';
import { isBrand, type BrandId } from './corporate-brand-policy';
import { MediaAssetStorageService } from '../media-asset-storage.service';
import { field, httpsUrl } from './corporate-operations.service';
import { historyId, historyMeasurement, saveHistoryPost, historyCohorts, historyExamples, readHistory, type HistoryPost } from './corporate-history-policy';

const PLATFORMS=['linkedin','instagram','facebook','x'] as const;
type Platform=typeof PLATFORMS[number];
type Channel={id:string;name:string;displayName?:string;service:string;externalLink?:string;isDisconnected?:boolean;isLocked?:boolean;isQueuePaused?:boolean};
type Post={id:string;channelId:string;status:string;dueAt?:string;sentAt?:string;externalLink?:string};
type RecordRow={_id:string;brandId:BrandId;kind:string;[key:string]:any};
const activeStates=['provider_scheduled','provider_sending','provider_pending','provider_unknown','provider_error'];
const str=(v:unknown)=>typeof v==='string'?v:'';
const text=(v:unknown)=>str(v).trim();
const config=(brand:BrandId,key:string)=>process.env[`HSAKAA_CORPORATE_${brand.toUpperCase()}_BUFFER_${key}`]?.trim()||'';
const platformFor=(s:string)=>s==='twitter'?'x':s;
function validPlatform(v:unknown):v is Platform{return PLATFORMS.includes(v as Platform);}
export function socialSchedule(raw:unknown,now=Date.now()){
  if(raw==='now')return {mode:'shareNow'};
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw))throw new BadRequestException('Choose now or a valid IST date and time');
  const at=Date.parse(`${raw}:00+05:30`);
  if(!Number.isFinite(at)||new Date(at+19800000).toISOString().slice(0,16)!==raw||at<now+5*60000||at>now+90*86400000)throw new BadRequestException('Schedule 5 minutes to 90 days ahead (IST)');
  return {mode:'customScheduled',dueAt:new Date(at).toISOString()};
}
export function socialCopy(row:RecordRow){
  const d=row.content||{};
  if(!validPlatform(row.platform)||!((row.platform==='linkedin'&&row.format==='text')||(row.platform==='facebook'&&row.format==='facebook-post')||(row.platform==='x'&&row.format==='short-text')||(row.platform==='instagram'&&['carousel','reel'].includes(row.format))))throw new BadRequestException('This format requires manual distribution');
  const body=text(row.platform==='instagram'?d.caption:d.copy);
  if(!body)throw new BadRequestException('Approved native copy is missing');
  const tags=Array.isArray(d.hashtags)?d.hashtags.filter((x:unknown)=>typeof x==='string').join(' '):'';
  const copy=[body,tags].filter(Boolean).join('\n\n');
  const max=row.platform==='x'?280:row.platform==='instagram'?2200:row.platform==='linkedin'?3000:5000;
  if(Array.from(copy).length>max)throw new BadRequestException(`Approved copy exceeds ${row.platform} publishing limit; revise writing first`);
  return copy;
}
export function socialMedia(row:RecordRow,assets:RecordRow[]){
  if(assets.some(a=>a.brandId!==row.brandId||a.kind!=='asset'||a.state!=='ready'||a.rightsConfirmed!==true))throw new ConflictException('Every attached asset must be verified and rights-confirmed for this brand');
  const image=(a:RecordRow)=>['image/png','image/jpeg','image/webp'].includes(a.mimeType)&&Number.isSafeInteger(a.bytes)&&a.bytes>0&&a.bytes<=10*1024*1024;
  const video=(a:RecordRow)=>a.mimeType==='video/mp4'&&Number.isSafeInteger(a.bytes)&&a.bytes>0&&a.bytes<=100*1024*1024;
  if(row.format==='carousel'){
    if(!row.creativeSetId||!Array.isArray(row.content?.slides)||assets.length!==row.content.slides.length||assets.length<5||assets.length>7||!assets.every(image))throw new ConflictException('Attach the complete approved carousel creative set (5–7 images)');
  }else if(row.format==='reel'){
    if(assets.length!==1||!video(assets[0]))throw new ConflictException('Attach one finished MP4 video, not the reel cover or script');
  }else if(assets.length>1||!assets.every(image))throw new ConflictException('Text formats support at most one verified image');
  return assets.map(a=>({id:a._id,type:a.mimeType==='video/mp4'?'video':'image',mimeType:a.mimeType,storageKey:str(a.storageKey),bytes:a.bytes}));
}

// Buffer preview: a reported zero can also mean the network did not supply a value.
const countTypes=['impressions','reach','clicks','reactions','comments','shares','reposts','saves','views','follows','viewers'] as const;
export function bufferMetricValues(raw:unknown){
  const values:Record<string,number>={};
  if(!Array.isArray(raw))return values;
  for(const m of raw){if(!m||typeof m!=='object'||typeof m.type!=='string'||typeof m.value!=='number'||!Number.isFinite(m.value)||m.value<0||m.value>1e12)continue;
    if((countTypes as readonly string[]).includes(m.type)&&Number.isSafeInteger(m.value))values[m.type]=m.value;
    else if(m.type==='engagementRate')values.engagementRate=m.value;
  }
  // Not Buffer's native engagement total: retain the component counts, and label the sum.
  const components=['reactions','comments','shares','reposts','saves'].filter(k=>values[k]!==undefined);
  if(components.length)values.engagements=components.reduce((sum,k)=>sum+values[k],0);
  return values;
}

function withEngagement(v?:Record<string,number>){if(!v)return undefined;const values={...v},keys=['reactions','comments','shares','reposts','saves'].filter(k=>values[k]!==undefined);if(keys.length)values.engagements=keys.reduce((sum,k)=>sum+values[k],0);return values;}

@Injectable()
export class CorporateSocialService {
  constructor(@InjectConnection() private readonly connection:Connection,private readonly storage:MediaAssetStorageService){}
  private get records(){return this.connection.db!.collection<RecordRow>('corporate_brand_operations');}
  private brand(raw:string):BrandId{if(!isBrand(raw))throw new NotFoundException('Unknown corporate brand');return raw;}
  private async request<T>(brand:BrandId,query:string,variables:Record<string,unknown>={}):Promise<T>{
    const response=await fetch('https://api.buffer.com',{method:'POST',headers:{Authorization:`Bearer ${config(brand,'API_KEY')}`,'Content-Type':'application/json'},body:JSON.stringify({query,variables}),redirect:'error',signal:AbortSignal.timeout(25000)});
    if(!response.ok)throw new ServiceUnavailableException(`Buffer returned HTTP ${response.status}`);
    const payload=await response.json() as {data?:T;errors?:unknown[]};
    if(payload.errors?.length||!payload.data)throw new ServiceUnavailableException('Buffer returned a GraphQL error; check permissions and API compatibility');
    return payload.data;
  }
  private requireConfig(brand:BrandId){
    if(process.env.HSAKAA_CORPORATE_SOCIAL_ENABLED!=='true')throw new ServiceUnavailableException('Corporate social publishing is disabled');
    const other=brand==='8lete'?'frayto':'8lete';
    const key=config(brand,'API_KEY'),org=config(brand,'ORGANIZATION_ID');
    if(!key||!org)throw new ServiceUnavailableException('Configure this company’s Buffer API key and organization');
    if(key===process.env.BUFFER_API_KEY?.trim()||key===config(other,'API_KEY')||org===config(other,'ORGANIZATION_ID'))throw new ConflictException('Use separate company Buffer organizations and keys; never reuse the personal key');
    const channels=PLATFORMS.map(p=>config(brand,`${p.toUpperCase()}_CHANNEL_ID`)).filter(Boolean);
    const otherChannels=PLATFORMS.map(p=>config(other,`${p.toUpperCase()}_CHANNEL_ID`)).filter(Boolean);
    if(new Set(channels).size!==channels.length||channels.some(c=>otherChannels.includes(c)))throw new ConflictException('A channel cannot be assigned to multiple corporate workspaces or platforms');
    return {org,channels};
  }
  private async channels(brand:BrandId){
    const {org,channels}=this.requireConfig(brand);
    if(!channels.length)return [];
    const collision=await this.connection.db!.collection('media_accounts').findOne({isActive:true,$or:[{'buffer.channelId':{$in:channels}},{'buffer.organizationId':org}]});
    if(collision)throw new ConflictException('Company organization or channel overlaps an active personal media account');
    const data=await this.request<{channels:Channel[]}>(brand,`query CompanyChannels($organizationId: OrganizationId!) { channels(input:{organizationId:$organizationId}) { id name displayName service externalLink isDisconnected isLocked isQueuePaused } }`,{organizationId:org});
    if(!Array.isArray(data.channels))throw new ServiceUnavailableException('Buffer returned no channel list');
    return data.channels.filter(c=>channels.includes(c.id)&&validPlatform(platformFor(c.service))&&config(brand,`${platformFor(c.service).toUpperCase()}_CHANNEL_ID`)===c.id).map(c=>({id:c.id,name:c.displayName||c.name,platform:platformFor(c.service),externalLink:c.externalLink,available:c.isDisconnected===false&&c.isLocked===false&&c.isQueuePaused===false}));
  }
  async overview(raw:string){
    const brand=this.brand(raw);const enabled=process.env.HSAKAA_CORPORATE_SOCIAL_ENABLED==='true';
    const rows=await this.records.find({brandId:brand,kind:'delivery',mode:'handoff',platform:{$in:[...PLATFORMS]}},{projection:{storageKey:0}}).sort({createdAt:-1}).limit(100).toArray();
    let channels:Awaited<ReturnType<CorporateSocialService['channels']>>=[];let error='';
    if(enabled){try{channels=await this.channels(brand);}catch(e){error=e instanceof ServiceUnavailableException||e instanceof ConflictException?e.message:'Connection verification failed';}}
    return {enabled,channels,error,rows:rows.map(r=>{let copy='';try{copy=socialCopy(r);}catch{}return {_id:r._id,title:r.title,platform:r.platform,format:r.format,status:r.status,copy,assetCount:Array.isArray(r.assetIds)?r.assetIds.length:r.assetId?1:0,providerPostId:r.providerPostId,providerChannelId:r.providerChannelId,providerStatus:r.providerStatus,providerDueAt:r.providerDueAt,providerError:r.providerError,publicationUrl:r.publicationUrl,publishedAt:r.publishedAt};})};
  }
  private async approved(row:RecordRow){
    const draft=await this.connection.db!.collection('corporate_brand_drafts').findOne({_id:row.draftId,brandId:row.brandId,state:'approved'});
    const p=await this.connection.db!.collection<{_id:string;approved:boolean;version:number}>('corporate_brand_profiles').findOne({_id:row.brandId});
    if(!draft||!approvedWriting(draft)||!p?.approved||draft.profileVersion!==p.version||draft.platform!==row.platform||draft.format!==row.format||JSON.stringify(draft.draft)!==JSON.stringify(row.content))throw new ConflictException('Approved writing or brand knowledge changed; do not publish this handoff');
    if(row.campaignId){const c=await this.records.findOne({_id:row.campaignId,brandId:row.brandId,kind:'campaign'});if(!c||c.status==='archived')throw new ConflictException('Campaign is unavailable or archived');}
    if(row.creativeSetId){const s=await this.records.findOne({_id:row.creativeSetId,brandId:row.brandId,kind:'creative-set',status:'approved'});if(!s||s.draftId!==row.draftId||s.profileVersion!==p.version||JSON.stringify(s.assetIds)!==JSON.stringify(row.assetIds))throw new ConflictException('Creative set is no longer approved for this writing');}
  }
  private async upload(brand:BrandId,asset:ReturnType<typeof socialMedia>[number]){
    if(!asset.storageKey)throw new ConflictException('Asset storage is missing');
    const head=await this.storage.headObject(asset.storageKey);
    if(!head.exists||head.contentLength!==asset.bytes||head.contentType!==asset.mimeType)throw new ConflictException('Stored asset has changed or is missing');
    // The provider ingests the private signed URL now; scheduled posts refer to its stored asset ID.
    const ext=asset.mimeType==='image/jpeg'?'jpg':asset.mimeType==='image/png'?'png':asset.mimeType==='image/webp'?'webp':'mp4';
    const org=config(brand,'ORGANIZATION_ID');
    const url=this.storage.createReadUrl(asset.storageKey,900);
    const response=await fetch('https://uploads.buffer.com/uploads/url',{method:'POST',headers:{Authorization:`Bearer ${config(brand,'API_KEY')}`,'Content-Type':'application/json',Prefer:'wait=30'},body:JSON.stringify({url,metadata:{name:`asset.${ext}`,organizationId:org}}),redirect:'error',signal:AbortSignal.timeout(40000)});
    if(!response.ok)throw new ServiceUnavailableException(`Buffer media upload HTTP ${response.status}`);
    let result=await response.json() as {id:string;status:string;type?:string};
    if(!result.id)throw new ServiceUnavailableException('Buffer did not return an asset ID');
    for(const delay of [5000,10000]){if(result.status!=='processing')break;await new Promise(resolve=>setTimeout(resolve,delay));const data=await this.request<{assets:{edges:{node:typeof result}[]}}>(brand,`query CorporateAsset($input:AssetsInput!){assets(input:$input){edges{node{id status type}}}}`,{input:{organizationId:org,ids:[result.id]}});result=data.assets?.edges?.find(x=>x.node.id===result.id)?.node||result;}
    if(result.status!=='ready'||result.type!==asset.type)throw new ServiceUnavailableException('Buffer media is not ready or its type differs; no post was submitted');
    return {[asset.type]:{id:result.id}};
  }
  private async getDelivery(brand:BrandId,id:string){const row=await this.records.findOne({_id:id,brandId:brand,kind:'delivery',mode:'handoff'});if(!row)throw new NotFoundException('Social handoff not found in this brand');return row;}
  async send(raw:string,id:string,body:unknown){
    const brand=this.brand(raw);this.requireConfig(brand);
    if(!body||typeof body!=='object'||Array.isArray(body))throw new BadRequestException('Submission details required');const v=body as Record<string,unknown>;
    if(v.confirmed!==true)throw new BadRequestException('Confirm this exact approved post, destination and media rights');
    const row=await this.getDelivery(brand,id);if(row.status!=='ready'||row.providerPostId)throw new ConflictException('Only a ready, never-submitted handoff can be sent');
    const copy=socialCopy(row),schedule=socialSchedule(v.schedule),channelId=field(v,'channelId',200);
    const channel=(await this.channels(brand)).find(c=>c.id===channelId&&c.platform===row.platform&&c.available);
    if(!channel)throw new ConflictException('Select the verified, available channel for this brand and platform');
    await this.approved(row);
    const ids=Array.isArray(row.assetIds)?row.assetIds:row.assetId?[row.assetId]:[];
    if(ids.length>7||ids.some(x=>typeof x!=='string')||new Set(ids).size!==ids.length)throw new BadRequestException('Invalid attachment list');
    const assets:RecordRow[]=[];for(const key of ids){const a=await this.records.findOne({_id:key,brandId:brand,kind:'asset'});if(!a)throw new ConflictException('Attachment not found in this brand');assets.push(a);}
    const media=socialMedia(row,assets);
    // Claim before any write to Buffer. Never reclaim automatically after a crash/timeout.
    const claim=await this.records.updateOne({_id:id,brandId:brand,kind:'delivery',status:'ready',providerPostId:{$exists:false}},{$set:{status:'provider_submitting',providerChannelId:channelId,providerSubmittedAt:new Date(),providerDueAt:schedule.dueAt??null,providerError:''}});
    if(!claim.matchedCount)throw new ConflictException('This handoff is already being submitted or its status changed');
    let submitted=false;
    try{
      const results=await Promise.allSettled(media.map(a=>this.upload(brand,a)));
      const failed=results.find(r=>r.status==='rejected');if(failed?.status==='rejected')throw failed.reason;
      const attached=results.map(r=>(r as PromiseFulfilledResult<Record<string,unknown>>).value);
      await this.approved(row);
      if(!(await this.channels(brand)).some(c=>c.id===channelId&&c.available&&c.platform===row.platform))throw new ConflictException('Channel is no longer available');
      if(schedule.dueAt&&Date.parse(schedule.dueAt)<=Date.now())throw new ConflictException('Scheduled time has passed during preparation');
      const input={text:copy,channelId,schedulingType:'automatic',...schedule,assets:attached,aiAssisted:true,needsApproval:false,...(row.platform==='instagram'?{metadata:{instagram:{type:row.format==='reel'?'reel':'post',...(row.format==='reel'?{shouldShareToFeed:true}:{})}}}:{})};
      submitted=true;
      const data=await this.request<{createPost:{post?:Post;message?:string}}>(brand,`mutation CompanyCreate($input:CreatePostInput!){createPost(input:$input){__typename ... on PostActionSuccess{post{id channelId status dueAt sentAt externalLink}} ... on MutationError{message}}}`,{input});
      const post=data.createPost?.post;
      if(!post?.id||post.channelId!==channelId)throw new ServiceUnavailableException('No matching provider receipt; reconcile in Buffer before any retry');
      const receipt=await this.records.updateOne({_id:id,brandId:brand,status:'provider_submitting'},{$set:{providerPostId:post.id,status:'provider_pending'}});
      if(!receipt.matchedCount)throw new ConflictException('Provider receipt could not be saved; reconcile in Buffer');
      await this.apply(brand,id,post,channelId);
      return {ok:true,providerPostId:post.id};
    }catch(e){
      // Do not leak upstream payloads, URLs or API credentials into saved records.
      await this.records.updateOne({_id:id,brandId:brand,status:'provider_submitting'},{$set:{status:submitted?'provider_unknown':'ready',providerError:submitted?'Submission outcome uncertain or rejected. Check Buffer; do not resend.':'Preparation failed before any post submission. Check channel, media and approved writing, then retry.'}});
      throw new ServiceUnavailableException(submitted?'Submission outcome uncertain or rejected. Check Buffer before any retry.':`No post submitted. ${e instanceof Error&&e.message.startsWith('Buffer media')?e.message:'Preparation failed; check media, channel and approved writing.'}`);
    }
  }
  private async apply(brand:BrandId,id:string,post:Post,channelId:string){
    if(post.channelId!==channelId||!post.id)throw new ConflictException('Provider receipt belongs to a different channel');
    const sent=post.status==='sent'&&typeof post.sentAt==='string'&&Number.isFinite(Date.parse(post.sentAt));
    const status=sent?'published':post.status==='error'?'provider_error':post.status==='scheduled'?'provider_scheduled':post.status==='sending'?'provider_sending':'provider_pending';
    let link='';if(sent&&post.externalLink){try{link=httpsUrl(post.externalLink);}catch{}}
    await this.records.updateOne({_id:id,brandId:brand,kind:'delivery',providerPostId:post.id,providerChannelId:channelId,status:{$in:activeStates}},{$set:{status,providerStatus:post.status,providerCheckedAt:new Date(),providerError:status==='provider_error'?'Buffer reports publication failure. Inspect the provider record.':'',...(post.dueAt?{providerDueAt:post.dueAt}:{}),...(sent?{publishedAt:new Date(post.sentAt!),...(link?{publicationUrl:link}:{})}:{})}});
  }
  async refresh(raw:string,id:string){const brand=this.brand(raw);this.requireConfig(brand);const row=await this.getDelivery(brand,id);if(!row.providerPostId||!activeStates.includes(row.status))throw new ConflictException('No pending provider post to refresh');const channels=await this.channels(brand);if(!channels.some(c=>c.id===row.providerChannelId&&c.platform===row.platform))throw new ConflictException('Provider channel assignment changed; verify it in Buffer');const data=await this.request<{post:Post}>(brand,`query CompanyPost($input:PostInput!){post(input:$input){id channelId status dueAt sentAt externalLink}}`,{input:{id:row.providerPostId}});if(data.post?.id!==row.providerPostId)throw new ConflictException('Provider post identity mismatch');await this.apply(brand,id,data.post,row.providerChannelId);return {ok:true};}
  private historyRunning=new Set<BrandId>();
  async importHistory(raw:string,body:unknown){
    const brand=this.brand(raw),{org}=this.requireConfig(brand);
    if(!body||typeof body!=='object'||Array.isArray(body))throw new BadRequestException('Import options required');
    const v=body as Record<string,unknown>;
    if(v.cursor!==undefined&&(typeof v.cursor!=='string'||!v.cursor||v.cursor.length>4000))throw new BadRequestException('Invalid history cursor');
    if(this.historyRunning.has(brand))throw new ConflictException('History import already running for this brand');
    this.historyRunning.add(brand);
    try{
      const channels=await this.channels(brand);
      if(!channels.length)throw new ConflictException('No verified company channels available for historical import');
      const channelIds=channels.map(c=>c.id);
      // Cursor is bound to the exact organization and channel list; do not resume after reconfiguration.
      const scope=historyId(brand,org,[...channelIds].sort().join(','),'history-scope');
      if(v.cursor!==undefined&&v.scope!==scope)throw new ConflictException('Channel configuration changed; restart the historical import');
      // Use the documented posts query; keep cursors opaque. Fetch metadata even if experimental metrics are unavailable.
      const args=`first:20${v.cursor!==undefined?`,after:${JSON.stringify(v.cursor)}`:''},input:{organizationId:${JSON.stringify(org)},filter:{status:[sent],channelIds:${JSON.stringify(channelIds)}}}`;
      type Node=Post&{text?:string;metrics?:unknown;metricsUpdatedAt?:string};
      type Page={posts:{edges:{node:Node}[];pageInfo:{endCursor?:string;hasNextPage:boolean}}};
      let data:Page,metricsAvailable=true;
      try{data=await this.request<Page>(brand,`query CompanyHistory{posts(${args}){edges{node{id channelId status sentAt text metrics{type name value unit} metricsUpdatedAt}} pageInfo{endCursor hasNextPage}}}`);}
      catch(e){if(!(e instanceof ServiceUnavailableException))throw e;metricsAvailable=false;data=await this.request<Page>(brand,`query CompanyHistoryMetadata{posts(${args}){edges{node{id channelId status sentAt text}} pageInfo{endCursor hasNextPage}}}`);}
      const page=data.posts;
      if(!Array.isArray(page?.edges)||page.edges.length>20||typeof page.pageInfo?.hasNextPage!=='boolean')throw new ServiceUnavailableException('Invalid Buffer history page');
      const next=page.pageInfo.hasNextPage?page.pageInfo.endCursor:null;
      if(page.pageInfo.hasNextPage&&(typeof next!=='string'||!next||next.length>4000||next===v.cursor))throw new ServiceUnavailableException('Buffer pagination did not advance; restart import');
      let imported=0,measured=0,skipped=0;const now=new Date();
      for(const edge of page.edges){
        const p=edge?.node,c=channels.find(c=>c.id===p?.channelId);
        const at=Date.parse(p?.sentAt||'');
        if(!p||!c||!validPlatform(c.platform)||p.status!=='sent'||typeof p.id!=='string'||!p.id||p.id.length>300||!Number.isFinite(at)||at>now.getTime()+60000){skipped++;continue;}
        const publishedAt=new Date(at).toISOString(),text=typeof p.text==='string'?p.text:'';
        const measurement=historyMeasurement(publishedAt,p.metricsUpdatedAt,bufferMetricValues(p.metrics),now.getTime());
        const row:HistoryPost={_id:historyId(brand,org,c.id,p.id),brandId:brand,organizationId:org,channelId:c.id,platform:c.platform,providerPostId:p.id,publishedAt,excerpt:Array.from(text.slice(0,1000)).slice(0,220).join(''),textLength:Array.from(text.slice(0,50000)).length,importedAt:now,...measurement};
        await saveHistoryPost(this.connection,row);imported++;if(measurement)measured++;
      }
      return {imported,measured,skipped,metricsAvailable,nextCursor:next,scope};
    }finally{this.historyRunning.delete(brand);}
  }
  async historyOverview(raw:string){
    const brand=this.brand(raw),{rows,limited,configured}=await readHistory(this.connection,brand);
    const page=rows.slice(0,100);
    const linked=page.length?await this.records.find({brandId:brand,kind:'delivery',status:'published',providerPostId:{$in:page.map(r=>r.providerPostId)}},{projection:{_id:1,providerPostId:1,providerChannelId:1,platform:1}}).toArray():[];
    const result=page.map(r=>{
      const matches=linked.filter(d=>d.providerPostId===r.providerPostId&&d.providerChannelId===r.channelId&&d.platform===r.platform);
      return {id:r._id,platform:r.platform,providerPostId:r.providerPostId,publishedAt:r.publishedAt,excerpt:r.excerpt,measuredAt:r.measuredAt,values:r.values,deliveryId:matches.length===1?matches[0]._id:undefined};
    });
    return {configured,enabled:process.env.HSAKAA_CORPORATE_SOCIAL_ENABLED==='true',learningEnabled:process.env.HSAKAA_CORPORATE_HISTORY_LEARNING_ENABLED!=='false',limited,posts:rows.length,withMeasurements:rows.filter(r=>r.measuredAt&&Object.keys(r.values??{}).length).length,cohorts:historyCohorts(rows),rows:result};
  }
  private analyticsRunning=new Set<BrandId>();
  async analyticsOverview(raw:string){
    const brand=this.brand(raw);
    const rows=await this.records.find({brandId:brand,kind:'delivery',status:'published',providerPostId:{$type:'string'}}).sort({publishedAt:-1}).limit(100).toArray();
    const archive=await readHistory(this.connection,brand);const sync=await this.records.findOne({_id:`history-sync:${brand}`,brandId:brand,kind:'history-sync'});
    const external=archive.rows.map(r=>({_id:r._id,title:r.excerpt||'Buffer post',platform:r.platform,publishedAt:r.publishedAt,providerPostId:r.providerPostId,providerChannelId:r.channelId,metricsUpdatedAt:r.measuredAt,values:withEngagement(r.values),historical:true}));
    const local=rows.map(r=>({_id:r._id,title:r.title,platform:r.platform,publishedAt:r.publishedAt,providerPostId:r.providerPostId,checkedAt:r.analyticsCheckedAt,error:r.analyticsError,metricsUpdatedAt:r.analyticsMetricsUpdatedAt,stage:r.analyticsStage,values:r.analyticsValues,providerChannelId:r.providerChannelId}));
    const byKey=new Map(external.map(r=>[JSON.stringify([r.providerChannelId,r.providerPostId]),r as typeof external[number]|typeof local[number]]));
    for(const r of local){const k=JSON.stringify([r.providerChannelId,r.providerPostId]),old=byKey.get(k);byKey.set(k,{...old,...r,values:old?.values&&(!r.values||Date.parse(old.metricsUpdatedAt||'')>Date.parse(r.metricsUpdatedAt||''))?old.values:r.values,metricsUpdatedAt:old?.metricsUpdatedAt&&(!r.metricsUpdatedAt||Date.parse(old.metricsUpdatedAt)>Date.parse(r.metricsUpdatedAt))?old.metricsUpdatedAt:r.metricsUpdatedAt});}
    const merged=[...byKey.values()].sort((a,b)=>Date.parse(String(b.publishedAt))-Date.parse(String(a.publishedAt)));
    return {enabled:process.env.HSAKAA_CORPORATE_SOCIAL_ENABLED==='true',automatic:process.env.HSAKAA_CORPORATE_ANALYTICS_SYNC_ENABLED==='true',eligible:merged.length,rows:merged,limited:archive.limited,historySync:sync?{checkedAt:sync.checkedAt,error:sync.error,metricsAvailable:sync.metricsAvailable,more:!!sync.cursor}:null,examples:historyExamples(archive.rows)};
  }
  async syncAnalytics(raw:string,automatic=false){
    const brand=this.brand(raw);this.requireConfig(brand);
    if(this.analyticsRunning.has(brand))throw new ConflictException('Analytics sync already running for this brand');
    this.analyticsRunning.add(brand);
    try{
      const now=new Date();const cutoff=new Date(now.getTime()-30*86400000);
      const rows=await this.records.find({brandId:brand,kind:'delivery',mode:'handoff',status:'published',providerPostId:{$type:'string'},...(automatic?{publishedAt:{$gte:cutoff},analyticsStage:{$ne:'96h'},$or:[{analyticsCheckedAt:{$exists:false}},{analyticsCheckedAt:{$lte:new Date(now.getTime()-3*3600000)}}]}:{})}).sort({analyticsCheckedAt:1,publishedAt:1}).limit(4).toArray();
      if(!rows.length)return {checked:0,imported:0,failed:0,waiting:0};
      const channels=await this.channels(brand);
      const result={checked:rows.length,imported:0,failed:0,waiting:0};
      await Promise.all(rows.map(async r=>{
        const filter={_id:r._id,brandId:brand,kind:'delivery',status:'published',providerPostId:r.providerPostId,providerChannelId:r.providerChannelId};
        try{
          if(!channels.some(c=>c.id===r.providerChannelId&&c.platform===r.platform))throw new ConflictException('Channel assignment changed');
          const response=await this.request<{post:Post&{metrics?:unknown;metricsUpdatedAt?:string}}>(brand,`query CompanyPostMetrics($input:PostInput!){post(input:$input){id channelId status metrics{type name value unit} metricsUpdatedAt}}`,{input:{id:r.providerPostId}});
          const post=response.post;
          if(!post||post.id!==r.providerPostId||post.channelId!==r.providerChannelId||post.status!=='sent')throw new ConflictException('Provider post identity or publication status mismatch');
          const values=bufferMetricValues(post.metrics),published=new Date(r.publishedAt).getTime(),measured=Date.parse(post.metricsUpdatedAt||'');
          if(!Object.keys(values).length||!Number.isFinite(measured)||!Number.isFinite(published)||measured<published||measured>now.getTime()+60000){await this.records.updateOne(filter,{$set:{analyticsCheckedAt:now,analyticsError:'Buffer has not supplied dated post metrics yet.'}});result.waiting++;return;}
          // Use the provider measurement time, not the fetch time, for review milestones.
          const hours=(measured-published)/3600000,stage=hours>=96?'96h':hours>=48?'48h':'custom';
          if(r.analyticsMetricsUpdatedAt&&measured<Date.parse(r.analyticsMetricsUpdatedAt)){result.waiting++;await this.records.updateOne(filter,{$set:{analyticsCheckedAt:now,analyticsError:'Buffer returned an older measurement; previous data retained.'}});return;}
          const sourceAt=new Date(measured).toISOString();
          const key=`buffer-metric:${brand}:${r._id}:${stage}`;
          // Freeze first observation for each milestone. Latest values are kept separately below.
          await this.records.updateOne({_id:key,brandId:brand,kind:'metric'},{$setOnInsert:{createdAt:now,updatedAt:now,deliveryId:r._id,measuredAt:new Date(measured+19800000).toISOString().slice(0,10),providerMeasuredAt:sourceAt,values,source:'Buffer experimental post metrics',provider:'buffer',stage}},{upsert:true});
          await this.records.updateOne({_id:`buffer-metric:${brand}:${r._id}:latest`,brandId:brand,kind:'metric'},{$set:{deliveryId:r._id,measuredAt:new Date(measured+19800000).toISOString().slice(0,10),providerMeasuredAt:sourceAt,values,source:'Buffer experimental post metrics',provider:'buffer',stage:'custom',updatedAt:now},$setOnInsert:{createdAt:now}},{upsert:true});
          await this.records.updateOne(filter,{$set:{analyticsCheckedAt:now,analyticsMetricsUpdatedAt:sourceAt,analyticsStage:stage,analyticsValues:values,analyticsError:''}});result.imported++;
        }catch(e){await this.records.updateOne(filter,{$set:{analyticsCheckedAt:now,analyticsError:e instanceof ConflictException?e.message:'Buffer metrics unavailable; check personal API key and preview support. Existing measurements retained.'}});result.failed++;}
      }));return result;
    }finally{this.analyticsRunning.delete(brand);}
  }
  private combinedRunning=new Set<BrandId>();
  async syncAllAnalytics(raw:string,automatic=false){
    const brand=this.brand(raw);this.requireConfig(brand);if(this.combinedRunning.has(brand))throw new ConflictException('Analytics sync already running');this.combinedRunning.add(brand);
    try{const key=`history-sync:${brand}`,filter={_id:key,brandId:brand,kind:'history-sync'};
      const prior=await this.records.findOne(filter);let imported=0,measured=0,metricsAvailable=true,error='',cursor:string|null=null,scope='';
      try{const first=await this.importHistory(brand,{});imported+=first.imported;measured+=first.measured;metricsAvailable=first.metricsAvailable;scope=first.scope;cursor=first.nextCursor??null;
        const resume=prior?.scope===scope&&prior?.cursor?prior.cursor:cursor;
        if(resume){const next=await this.importHistory(brand,{cursor:resume,scope});imported+=next.imported;measured+=next.measured;metricsAvailable=metricsAvailable&&next.metricsAvailable;cursor=next.nextCursor??null;}
      }catch(e){error=e instanceof Error?e.message.slice(0,300):'History sync failed';metricsAvailable=false;cursor=prior?.cursor??null;scope=prior?.scope??'';}
      await this.records.updateOne(filter,{$set:{checkedAt:new Date(),error,metricsAvailable,cursor,scope},$setOnInsert:{createdAt:new Date()}},{upsert:true});
      const local=await this.syncAnalytics(brand,automatic);
      return {...local,historyImported:imported,historyMeasured:measured,historyError:error,metricsAvailable,more:!!cursor};
    }finally{this.combinedRunning.delete(brand);}
  }
  @Cron('0 15 * * * *')
  async syncMetrics(){if(process.env.HSAKAA_CORPORATE_ANALYTICS_SYNC_ENABLED!=='true'||process.env.HSAKAA_CORPORATE_SOCIAL_ENABLED!=='true')return;for(const brand of ['8lete','frayto'] as const){try{await this.syncAllAnalytics(brand,true);}catch{/* A read-only sync failure must not interrupt publishing. */}}}
  private polling=false;
  @Cron('0 */10 * * * *')
  async sync(){if(this.polling||process.env.HSAKAA_CORPORATE_SOCIAL_ENABLED!=='true'||process.env.HSAKAA_CORPORATE_SOCIAL_STATUS_SYNC_ENABLED!=='true')return;this.polling=true;try{const rows=await this.records.find({kind:'delivery',status:{$in:activeStates},providerPostId:{$type:'string'}}).sort({providerCheckedAt:1}).limit(12).toArray();for(const r of rows){try{await this.refresh(r.brandId,r._id);}catch{/* Read-only failure. Never resubmit a post. */}}}finally{this.polling=false;}}
}
