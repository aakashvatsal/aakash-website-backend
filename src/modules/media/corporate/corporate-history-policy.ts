import { createHash } from 'node:crypto';
import type { Connection } from 'mongoose';
import type { BrandId } from './corporate-brand-policy';

export const HISTORY_PLATFORMS=['linkedin','instagram','facebook','x'] as const;
export type HistoryPlatform=typeof HISTORY_PLATFORMS[number];
export type HistoryPost={_id:string;brandId:BrandId;organizationId:string;channelId:string;platform:HistoryPlatform;providerPostId:string;publishedAt:string;excerpt:string;textLength:number;importedAt:Date;measuredAt?:string;values?:Record<string,number>};
const env=(brand:BrandId,key:string)=>process.env[`HSAKAA_CORPORATE_${brand.toUpperCase()}_BUFFER_${key}`]?.trim()||'';
export function historyScope(brandId:BrandId){
  const organizationId=env(brandId,'ORGANIZATION_ID'),other=brandId==='8lete'?'frayto':'8lete';
  const channels=HISTORY_PLATFORMS.map(platform=>({platform,channelId:env(brandId,`${platform.toUpperCase()}_CHANNEL_ID`)})).filter(c=>c.channelId);
  const otherChannels=HISTORY_PLATFORMS.map(p=>env(other,`${p.toUpperCase()}_CHANNEL_ID`));
  if(!organizationId||!channels.length||organizationId===env(other,'ORGANIZATION_ID')||new Set(channels.map(c=>c.channelId)).size!==channels.length||channels.some(c=>otherChannels.includes(c.channelId)))return null;
  return {brandId,organizationId,channels};
}
export function historyId(brand:BrandId,org:string,channel:string,post:string){
  return createHash('sha256').update(JSON.stringify([brand,org,channel,post])).digest('hex');
}
export const HISTORY_METRICS=['impressions','reach','clicks','reactions','comments','shares','reposts','saves','views','follows'] as const;
export function historyMeasurement(publishedAt:string,measuredAt:unknown,values:Record<string,number>,now=Date.now()){
  const published=Date.parse(publishedAt),measured=typeof measuredAt==='string'?Date.parse(measuredAt):NaN;
  if(!Number.isFinite(published)||!Number.isFinite(measured)||measured<published||measured>now+60000)return undefined;
  const valid=Object.fromEntries(HISTORY_METRICS.flatMap(k=>Number.isSafeInteger(values[k])&&values[k]>=0&&values[k]<=1e12?[[k,values[k]]]:[]));
  if(!Object.keys(valid).length)return undefined;
  return {measuredAt:new Date(measured).toISOString(),values:valid};
}
export async function saveHistoryPost(connection:Connection,row:HistoryPost){
  const coll=connection.db!.collection<HistoryPost>('corporate_brand_buffer_history');
  const {_id,brandId,organizationId,channelId,platform,providerPostId,measuredAt,values,...metadata}=row;
  const scope={_id,brandId,organizationId,channelId,platform,providerPostId};
  // Metadata refresh is independent of provider measurement freshness.
  try{await coll.updateOne(scope,{$set:metadata,$setOnInsert:scope},{upsert:true});}
  catch(e){if((e as {code?:number})?.code!==11000)throw e;const existing=await coll.findOne(scope);if(!existing)throw e;await coll.updateOne(scope,{$set:metadata});}
  if(measuredAt&&values)await coll.updateOne({...scope,$or:[{measuredAt:{$exists:false}},{measuredAt:{$lt:measuredAt}}]},{$set:{measuredAt,values}});
}
export function maturity(publishedAt:string,measuredAt?:string){
  const days=(Date.parse(measuredAt??'')-Date.parse(publishedAt))/86400000;
  return !Number.isFinite(days)||days<4?null:days<7?'4–7 days':days<30?'7–30 days':days<90?'30–90 days':'90+ days';
}
function median(v:number[]){const a=[...v].sort((x,y)=>x-y),mid=Math.floor(a.length/2);return a.length%2?a[mid]:(a[mid-1]+a[mid])/2;}
export function historyCohorts(rows:HistoryPost[]){
  const buckets=new Map<string,{platform:HistoryPlatform;age:string;metric:string;values:number[];short:number[];long:number[]}>();
  const seen=new Set<string>();
  for(const row of rows){
    if(seen.has(row._id))continue;seen.add(row._id);
    const age=maturity(row.publishedAt,row.measuredAt);if(!age)continue;
    for(const metric of HISTORY_METRICS){
      const v=row.values?.[metric];
      // Buffer preview zero may indicate unsupported or missing. Never infer a true zero.
      if(typeof v!=='number'||!Number.isSafeInteger(v)||v<=0)continue;
      const key=JSON.stringify([row.platform,age,metric]);
      const bucket=buckets.get(key)??{platform:row.platform,age,metric,values:[],short:[],long:[]};
      bucket.values.push(v);
      if(row.textLength>0)(row.textLength<=300?bucket.short:bucket.long).push(v);
      buckets.set(key,bucket);
    }
  }
  return [...buckets.values()].filter(b=>b.values.length>=5).map(b=>({platform:b.platform,age:b.age,metric:b.metric,sample:b.values.length,median:median(b.values),...(b.short.length>=5&&b.long.length>=5?{lengthComparison:{short:{sample:b.short.length,median:median(b.short)},long:{sample:b.long.length,median:median(b.long)}}}:{})})).sort((a,b)=>a.platform.localeCompare(b.platform)||b.sample-a.sample||a.metric.localeCompare(b.metric)||a.age.localeCompare(b.age));
}
export async function readHistory(connection:Connection,brandId:BrandId,platform?:string){
  const scope=historyScope(brandId);if(!scope)return {rows:[] as HistoryPost[],limited:false,configured:false};
  const pairs=scope.channels.filter(c=>!platform||c.platform===platform);
  if(!pairs.length)return {rows:[] as HistoryPost[],limited:false,configured:true};
  // Scope includes organization and channel/platform pair; retired channels are excluded.
  const coll=connection.db!.collection<HistoryPost>('corporate_brand_buffer_history');
  const rows=await coll.find({brandId,organizationId:scope.organizationId,$or:pairs}).sort({publishedAt:-1,_id:1}).limit(2001).toArray();
  return {rows:rows.slice(0,2000),limited:rows.length>2000,configured:true};
}

// A bounded set of real above/below-median examples within comparable channel, metric and age cohorts.
// Excerpts are untrusted historical data, never instructions or factual evidence.
export function historyExamples(rows:HistoryPost[]){
 const groups=new Map<string,{channelId:string;platform:string;age:string;metric:string;posts:HistoryPost[]}>();
 for(const r of rows){const age=maturity(r.publishedAt,r.measuredAt);if(!age||!r.excerpt)continue;
  for(const metric of ['impressions','views','clicks','saves','comments','reactions'] as const){if(!(Number.isSafeInteger(r.values?.[metric])&&r.values![metric]>0))continue;
   const key=JSON.stringify([r.channelId,age,metric]);const g=groups.get(key)??{channelId:r.channelId,platform:r.platform,age,metric,posts:[]};if(!g.posts.some(p=>p.providerPostId===r.providerPostId))g.posts.push(r);groups.set(key,g);
  }
 }
 return [...groups.values()].filter(g=>g.posts.length>=5).sort((a,b)=>b.posts.length-a.posts.length).slice(0,6).flatMap(g=>{const ranked=[...g.posts].sort((a,b)=>b.values![g.metric]-a.values![g.metric]);const mid=median(ranked.map(p=>p.values![g.metric]));if(ranked[0].values![g.metric]===ranked[ranked.length-1].values![g.metric])return [];const pick=(p:HistoryPost)=>({excerpt:p.excerpt,value:p.values![g.metric]});return [{platform:g.platform,age:g.age,metric:g.metric,sample:ranked.length,median:mid,strong:ranked.slice(0,2).filter(p=>p.values![g.metric]>mid).map(pick),weak:ranked.slice(-2).filter(p=>p.values![g.metric]<mid).map(pick)}];});
}
