import { attributionInput, attributionKey, attributionReport, matchingDelivery, CorporateAttributionService } from './corporate-attribution.service';
const date='2026-12-08T00:00:00.000Z', now=Date.parse('2026-12-09T00:00:00Z');
const utm={utm_source:'email',utm_medium:'email',utm_campaign:'campaign-1',utm_content:'draft-1'};
const lead={type:'lead_created',leadId:'lead-1',occurredAt:date,utm};
const delivery={_id:'delivery:8lete:draft-1',brandId:'8lete' as const,kind:'delivery',draftId:'draft-1',platform:'email',campaignId:'campaign-1',title:'Newsletter',trackingUrl:'https://8lete.xyz/?'+new URLSearchParams(utm).toString()};
const attribution=matchingDelivery(delivery,utm)!;
function row(raw:unknown,a?:typeof attribution){
 const e=attributionInput(raw,now);
 return {...e,_id:attributionKey('8lete',e),brandId:'8lete' as const,receivedAt:new Date(now),fingerprint:'test',...(a?{attribution:a}:{})};
}
describe('corporate attribution policy',()=>{
 it('normalizes timestamps and matches exact tracking tuple',()=>{
  expect(attributionInput({...lead,occurredAt:'2026-12-08T00:00:00Z'},now).occurredAt).toBe(date);
  expect(attribution.deliveryId).toBe(delivery._id);
 });
 it('rejects partial UTM, unexpected contact data and impossible date',()=>{
  expect(()=>attributionInput({...lead,utm:{utm_source:'email'}},now)).toThrow();
  expect(()=>attributionInput({...lead,email:'person@example.com'},now)).toThrow();
  expect(()=>attributionInput({...lead,occurredAt:'2026-02-30T00:00:00Z'},now)).toThrow();
 });
 it('rejects fractional, negative, unsupported and future revenue',()=>{
  const e={type:'revenue_received',leadId:'lead-1',transactionId:'p1',occurredAt:date,currency:'INR',amountMinor:100};
  for(const changes of [{amountMinor:0},{amountMinor:-1},{amountMinor:1.5},{currency:'JPY'},{occurredAt:'2027-01-01T00:00:00Z'}])expect(()=>attributionInput({...e,...changes},now)).toThrow();
 });
 it('does not match wrong medium or wrong campaign or duplicate query fields',()=>{
  expect(matchingDelivery(delivery,{...utm,utm_medium:'social'})).toBeUndefined();
  expect(matchingDelivery(delivery,{...utm,utm_campaign:'other'})).toBeUndefined();
  expect(matchingDelivery({...delivery,trackingUrl:delivery.trackingUrl+'&utm_source=email'},utm)).toBeUndefined();
 });
 it('uses brand-specific stable IDs and deduplicates transaction identity across leads',()=>{
  const a=attributionInput(lead,now);
  expect(attributionKey('8lete',a)).not.toBe(attributionKey('frayto',a));
  const r=attributionInput({type:'revenue_received',leadId:'lead-1',occurredAt:date,transactionId:'p1',currency:'INR',amountMinor:10},now);
  expect(attributionKey('8lete',r)).toBe(attributionKey('8lete',{...r,leadId:'lead-2'}));
 });
 it('counts matched outcomes and exact net revenue separately by currency',()=>{
  const events=[row(lead,attribution),row({type:'lead_qualified',leadId:'lead-1',occurredAt:date}),row({type:'customer_won',leadId:'lead-1',occurredAt:date}),
    row({type:'revenue_received',leadId:'lead-1',occurredAt:date,transactionId:'p1',currency:'INR',amountMinor:10001}),
    row({type:'revenue_refunded',leadId:'lead-1',occurredAt:date,transactionId:'r1',currency:'INR',amountMinor:100}),
    row({type:'revenue_received',leadId:'lead-1',occurredAt:date,transactionId:'p2',currency:'USD',amountMinor:900})];
  const report=attributionReport(events);
  expect(report.matched).toMatchObject({leads:1,qualified:1,won:1,revenue:[{currency:'INR',netMinor:'9901'},{currency:'USD',netMinor:'900'}]});
  expect(report.deliveries[0].revenue).toEqual(report.matched.revenue);
  expect(report.campaigns[0].revenue).toEqual(report.matched.revenue);
  expect(report.channels[0].revenue).toEqual(report.matched.revenue);
 });
 it('keeps untracked leads and orphan or earlier payments separate',()=>{
  const events=[row({type:'lead_created',leadId:'lead-2',occurredAt:date}),row({type:'customer_won',leadId:'lead-2',occurredAt:date}),
   row({type:'revenue_received',leadId:'missing',occurredAt:date,transactionId:'p1',currency:'INR',amountMinor:50}),
   row({type:'revenue_received',leadId:'lead-2',occurredAt:'2026-12-07T00:00:00Z',transactionId:'p2',currency:'INR',amountMinor:100})];
  const report=attributionReport(events);
  expect(report.unattributed).toMatchObject({leads:1,won:1});
  expect(report.total.revenue).toEqual([]);
  expect(report.pending.revenue[0].netMinor).toBe('150');
  expect(report.matched.leads).toBe(0);
 });
 it('joins late-arriving lead records without inventing a qualification',()=>{
  const won=row({type:'customer_won',leadId:'lead-1',occurredAt:date});
  expect(attributionReport([won]).pending.won).toBe(1);
  expect(attributionReport([won,row(lead,attribution)]).matched).toMatchObject({leads:1,qualified:0,won:1});
 });
 it('period report preserves prior lead attribution without counting the prior lead',()=>{const old=row({...lead,occurredAt:'2026-11-30T00:00:00Z'},attribution);const pay=row({type:'revenue_received',leadId:'lead-1',occurredAt:date,transactionId:'p1',currency:'INR',amountMinor:500});const r=attributionReport([old,pay],e=>e.occurredAt>=date);expect(r.events).toBe(1);expect(r.matched.leads).toBe(0);expect(r.channels[0].revenue[0].netMinor).toBe('500');});
 it('does not lose precision when summing beyond JS safe integer',()=>{
  const payment=row({type:'revenue_received',leadId:'lead-1',occurredAt:date,transactionId:'p',currency:'INR',amountMinor:1e12});
  const events=[row(lead,attribution),...Array.from({length:10000},(_,i)=>({...payment,_id:`p${i}`,transactionId:`p${i}`}))];
  expect(attributionReport(events).matched.revenue[0].netMinor).toBe('10000000000000000');
 });
});
describe('attribution intake',()=>{
 const env=process.env;
 const secret='a'.repeat(40);
 const records=new Map<string,any>();
 const findOne=jest.fn(async(q:any)=>records.get(q._id)??null);
 const insertOne=jest.fn(async(r:any)=>{records.set(r._id,r);});
 const findDelivery=jest.fn(async()=>delivery);
 const mock={db:{collection:(name:string)=>name==='corporate_brand_attribution'?{createIndex:jest.fn(async()=>true),findOne,insertOne}:{findOne:findDelivery}}};
 beforeEach(()=>{process.env={...env,HSAKAA_CORPORATE_ATTRIBUTION_ENABLED:'true',HSAKAA_CORPORATE_8LETE_ATTRIBUTION_TOKEN:secret,HSAKAA_CORPORATE_FRAYTO_ATTRIBUTION_TOKEN:'b'.repeat(40)};records.clear();jest.clearAllMocks();});
 afterEach(()=>{process.env=env;});
 it('rejects cross-company and invalid secrets before DB access',async()=>{
  const service=new CorporateAttributionService(mock as any);
  await expect(service.ingest('frayto',secret,lead)).rejects.toThrow('Invalid company attribution token');
  expect(findOne).not.toHaveBeenCalled();
 });
 it('stores matched record once and conflicts on changed duplicate',async()=>{
  const service=new CorporateAttributionService(mock as any);
  const historic={...lead,occurredAt:'2024-12-08T00:00:00Z'};
  expect(await service.ingest('8lete',secret,historic)).toEqual({accepted:true,duplicate:false});
  expect(await service.ingest('8lete',secret,historic)).toEqual({accepted:true,duplicate:true});
  await expect(service.ingest('8lete',secret,{...historic,occurredAt:'2024-12-07T00:00:00Z'})).rejects.toThrow('Stable event reference');
  expect(insertOne).toHaveBeenCalledTimes(1);
  expect(findDelivery).toHaveBeenCalledWith({_id:'delivery:8lete:draft-1',brandId:'8lete',kind:'delivery'});
 });
 it('rejects same token for both brands',async()=>{
  process.env.HSAKAA_CORPORATE_FRAYTO_ATTRIBUTION_TOKEN=secret;
  await expect(new CorporateAttributionService(mock as any).ingest('8lete',secret,lead)).rejects.toThrow('not configured');
 });
});
