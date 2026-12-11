import { CorporateSocialService } from './corporate-social.service';
import { historyCohorts, historyExamples, historyId, historyMeasurement, historyScope, maturity, readHistory, saveHistoryPost, type HistoryPost } from './corporate-history-policy';
const beforeEnv={...process.env};
const originalFetch=global.fetch;
const at='2026-01-01T00:00:00.000Z', measured='2026-01-12T00:00:00.000Z';
const row=(n=1,override:Partial<HistoryPost>={}):HistoryPost=>({_id:`post-${n}`,brandId:'8lete',organizationId:'org-8',channelId:'li-8',platform:'linkedin',providerPostId:`provider-${n}`,publishedAt:at,excerpt:'Example',textLength:100,importedAt:new Date(at),measuredAt:measured,values:{impressions:n*100},...override});
beforeEach(()=>{process.env={...beforeEnv,HSAKAA_CORPORATE_SOCIAL_ENABLED:'true',HSAKAA_CORPORATE_8LETE_BUFFER_API_KEY:'key-8',HSAKAA_CORPORATE_8LETE_BUFFER_ORGANIZATION_ID:'org-8',HSAKAA_CORPORATE_8LETE_BUFFER_LINKEDIN_CHANNEL_ID:'li-8',HSAKAA_CORPORATE_FRAYTO_BUFFER_API_KEY:'key-f',HSAKAA_CORPORATE_FRAYTO_BUFFER_ORGANIZATION_ID:'org-f',HSAKAA_CORPORATE_FRAYTO_BUFFER_LINKEDIN_CHANNEL_ID:'li-f',BUFFER_API_KEY:'personal-key'};});
afterEach(()=>{process.env={...beforeEnv};global.fetch=originalFetch;});
function setup(){
 const docs:HistoryPost[]=[];
 const archive={
  findOne:jest.fn(async(q:any)=>docs.find(r=>r._id===q._id&&r.brandId===q.brandId&&r.organizationId===q.organizationId)??null),
  updateOne:jest.fn(async(q:any,u:any,opts?:any)=>{
   const r=docs.find(r=>r._id===q._id&&r.brandId===q.brandId&&r.organizationId===q.organizationId&&(!q.$or||!r.measuredAt||r.measuredAt<q.$or[1].measuredAt.$lt));
   if(r)Object.assign(r,u.$set);else if(opts?.upsert)docs.push({...u.$setOnInsert,...u.$set});return {matchedCount:r?1:0};
  }),
  find:jest.fn((q:any)=>({sort:()=>({limit:(n:number)=>({toArray:async()=>docs.filter(r=>r.brandId===q.brandId&&r.organizationId===q.organizationId&&q.$or.some((p:any)=>p.channelId===r.channelId&&p.platform===r.platform)).slice(0,n)})})}))
 };
 const delivery={find:jest.fn(()=>({toArray:async()=>[]}))};
 const connection={db:{collection:(name:string)=>name==='corporate_brand_buffer_history'?archive:name==='media_accounts'?{findOne:async()=>null}:delivery}} as any;
 const svc=new CorporateSocialService(connection,{} as any);
 const makePage=(nodes:any[],next:string|null=null)=>({data:{posts:{edges:nodes.map(node=>({node})),pageInfo:{hasNextPage:!!next,endCursor:next}}}});
 const node=(overrides:any={})=>({id:'buffer-1',channelId:'li-8',status:'sent',sentAt:at,text:'Example history',metrics:[{type:'impressions',value:100}],metricsUpdatedAt:measured,...overrides});
 let result=makePage([node()]);
 const request=jest.fn(async(_url:string,o:any)=>{const {query}=JSON.parse(o.body);if(query.includes('CompanyChannels'))return {ok:true,json:async()=>({data:{channels:[{id:'li-8',service:'linkedin',name:'Company'}]}})};return {ok:true,json:async()=>result};});
 global.fetch=request as any;
 return {docs,archive,connection,svc,request,makePage,node,setResult:(r:any)=>{result=r;}};
}
describe('corporate historical intelligence',()=>{
 it('creates stable IDs scoped to company, org, channel and post',()=>{
  expect(historyId('8lete','org','ch','p')).toBe(historyId('8lete','org','ch','p'));
  expect(new Set([historyId('8lete','org','ch','p'),historyId('frayto','org','ch','p'),historyId('8lete','other','ch','p'),historyId('8lete','org','other','p')]).size).toBe(4);
 });
 it('rejects stale, future and malformed measurements',()=>{
  expect(historyMeasurement(at,'2025-12-31T00:00:00Z',{impressions:10})).toBeUndefined();
  expect(historyMeasurement(at,'2030-01-01T00:00:00Z',{impressions:10},Date.parse(measured))).toBeUndefined();
  expect(historyMeasurement(at,measured,{impressions:3.5,clicks:-1,reactions:10,engagementRate:4},Date.parse(measured))).toEqual({measuredAt:measured,values:{reactions:10}});
 });
 it('uses separate maturity ranges, excludes zero, and requires five positive observations',()=>{
  const rows=[1,2,3,4,5].map(n=>row(n));
  rows.push(row(6,{values:{impressions:0}}),row(7,{platform:'instagram'}),row(8,{measuredAt:'2026-02-20T00:00:00Z'}),rows[0]);
  expect(historyCohorts(rows)).toEqual([{platform:'linkedin',age:'7–30 days',metric:'impressions',sample:5,median:300}]);
  expect(maturity(at,'2026-01-04T00:00:00Z')).toBeNull();
 });
 it('requires five observations per copy-length group before comparison',()=>{
  const rows=Array.from({length:10},(_,i)=>row(i+1,{textLength:i<5?100:400}));
  expect(historyCohorts(rows)[0].lengthComparison).toEqual({short:{sample:5,median:300},long:{sample:5,median:800}});
  expect(historyCohorts(rows.slice(0,9))[0].lengthComparison).toBeUndefined();
 });
 it('does not regress a dated metric snapshot or erase it on metadata-only import',async()=>{
  const t=setup();await saveHistoryPost(t.connection,row());
  await saveHistoryPost(t.connection,row(1,{excerpt:'updated',measuredAt:'2026-01-10T00:00:00.000Z',values:{impressions:2}}));
  await saveHistoryPost(t.connection,row(1,{measuredAt:undefined,values:undefined}));
  expect(t.docs).toHaveLength(1);expect(t.docs[0].measuredAt).toBe(measured);expect(t.docs[0].values).toEqual({impressions:100});
 });
 it('excludes another company, retired channels, and overlapping channel config',async()=>{
  const t=setup();t.docs.push(row(),row(2,{brandId:'frayto'}),row(3,{channelId:'retired'}));
  expect((await readHistory(t.connection,'8lete')).rows.map(r=>r._id)).toEqual(['post-1']);
  process.env.HSAKAA_CORPORATE_FRAYTO_BUFFER_LINKEDIN_CHANNEL_ID='li-8';
  expect(historyScope('8lete')).toBeNull();expect((await readHistory(t.connection,'8lete')).rows).toHaveLength(0);
 });
 it('imports only verified sent posts and returns a resumable cursor',async()=>{
  const t=setup();t.setResult(t.makePage([t.node(),t.node({id:'wrong',channelId:'li-f'}),t.node({id:'draft',status:'draft'})],'next'));
  const first=await t.svc.importHistory('8lete',{});
  expect(first).toMatchObject({imported:1,measured:1,skipped:2,nextCursor:'next'});
  t.setResult(t.makePage([t.node()]));
  expect(await t.svc.importHistory('8lete',{cursor:'next',scope:first.scope})).toMatchObject({nextCursor:null,imported:1});
  expect(t.docs).toHaveLength(1);
  expect(JSON.parse(t.request.mock.calls[t.request.mock.calls.length-1][1].body).query).toContain('after:"next"');
 });
 it('rejects invalid or cross-scope cursors and non-advancing provider pages',async()=>{
  const t=setup();await expect(t.svc.importHistory('8lete',{cursor:'next',scope:'wrong'})).rejects.toThrow('configuration changed');
  t.setResult(t.makePage([t.node()],'next'));const first=await t.svc.importHistory('8lete',{});
  await expect(t.svc.importHistory('8lete',{cursor:'next',scope:first.scope})).rejects.toThrow('did not advance');
 });
 it('falls back to metadata when provider metrics are unavailable',async()=>{
  const t=setup();
  t.request.mockImplementation(async(_url:string,o:any)=>{
   const {query}=JSON.parse(o.body);
   if(query.includes('CompanyChannels'))return {ok:true,json:async()=>({data:{channels:[{id:'li-8',service:'linkedin'}]}})};
   if(query.includes('CompanyHistoryMetadata'))return {ok:true,json:async()=>t.makePage([t.node({metrics:undefined,metricsUpdatedAt:undefined})])};
   return {ok:true,json:async()=>({errors:[{message:'Unsupported metrics'}]})};
  });
  expect(await t.svc.importHistory('8lete',{})).toMatchObject({imported:1,measured:0,metricsAvailable:false});
  expect(t.docs[0].values).toBeUndefined();
 });
 it('does not import when social integration is disabled',async()=>{
  const t=setup();process.env.HSAKAA_CORPORATE_SOCIAL_ENABLED='false';
  await expect(t.svc.importHistory('8lete',{})).rejects.toThrow('disabled');expect(t.request).not.toHaveBeenCalled();
 });
});

it('learns high and low examples only within one channel and maturity cohort',()=>{const a=[1,2,3,4,5].map(n=>row(n,{excerpt:`Hook ${n}`}));a.push(row(100,{channelId:'different'}),row(101,{measuredAt:'2026-04-20T00:00:00Z'}),row(0));const r=historyExamples(a);expect(r).toHaveLength(1);expect(r[0]).toMatchObject({metric:'impressions',median:300,strong:[{excerpt:'Hook 5',value:500},{excerpt:'Hook 4',value:400}],weak:[{excerpt:'Hook 2',value:200},{excerpt:'Hook 1',value:100}]});expect(historyExamples(a.slice(0,4))).toEqual([]);});
