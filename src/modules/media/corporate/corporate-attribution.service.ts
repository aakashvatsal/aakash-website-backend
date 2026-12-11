import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { createHash, timingSafeEqual } from 'node:crypto';
import { isBrand, type BrandId } from './corporate-brand-policy';

const types = ['lead_created','lead_qualified','customer_won','revenue_received','revenue_refunded'] as const;
type EventType = typeof types[number];
const currencies = ['INR','USD','EUR','GBP','AED','SGD'] as const;
type Currency = typeof currencies[number];
type Utm = {utm_source:string;utm_medium:string;utm_campaign:string;utm_content:string};
type Input = {type:EventType;leadId:string;occurredAt:string;transactionId?:string;currency?:Currency;amountMinor?:number;utm?:Utm};
type Attribution = {deliveryId:string;campaignId:string;channel:string;title:string};
type EventRow = Input & {_id:string;brandId:BrandId;fingerprint:string;receivedAt:Date;attribution?:Attribution;match?:'matched'|'missing'|'unmatched'};
type Delivery = {_id:string;brandId:BrandId;kind:string;draftId:string;campaignId?:string;platform:string;title:string;trackingUrl:string};
const hash = (value:string) => createHash('sha256').update(value).digest('hex');
function object(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new BadRequestException('Object required');
  return value as Record<string,unknown>;
}
function opaque(value:unknown,field:string,max=150){
  if(typeof value!=='string'||value.length>max||!(/^[A-Za-z0-9_-]+$/).test(value))throw new BadRequestException(`Invalid ${field}; use an opaque identifier, not personal data`);
  return value;
}
function keys(v:Record<string,unknown>,allowed:string[]){
  if(Object.keys(v).some(k=>!allowed.includes(k)))throw new BadRequestException('Unexpected field');
}
export function attributionInput(raw:unknown,now=Date.now()):Input{
  const v=object(raw);
  if(!types.includes(v.type as EventType))throw new BadRequestException('Invalid event type');
  const type=v.type as EventType;
  const money=type==='revenue_received'||type==='revenue_refunded';
  keys(v,['type','leadId','occurredAt',...(money?['transactionId','currency','amountMinor']:type==='lead_created'?['utm']:[])]);
  const leadId=opaque(v.leadId,'leadId');
  if(typeof v.occurredAt!=='string'||!(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/).test(v.occurredAt))throw new BadRequestException('occurredAt must be UTC ISO 8601');
  const date=Date.parse(v.occurredAt);
  if(!Number.isFinite(date)||new Date(date).toISOString()!==(v.occurredAt.length===20?v.occurredAt.replace('Z','.000Z'):v.occurredAt)||date>now+300000)throw new BadRequestException('Invalid or future event time');
  const base:Input={type,leadId,occurredAt:new Date(date).toISOString()};
  if(money){
    if(!currencies.includes(v.currency as Currency)||typeof v.amountMinor!=='number'||!Number.isSafeInteger(v.amountMinor)||v.amountMinor<1||v.amountMinor>1e12)throw new BadRequestException('Use a supported currency and positive integer amountMinor');
    return {...base,transactionId:opaque(v.transactionId,'transactionId'),currency:v.currency as Currency,amountMinor:v.amountMinor};
  }
  if(type==='lead_created'&&v.utm!==undefined){
    const u=object(v.utm),names=['utm_source','utm_medium','utm_campaign','utm_content'] as const;
    keys(u,[...names]);
    // Partial/external UTM values are not evidence; accept only a complete opaque tuple.
    const utm=Object.fromEntries(names.map(k=>[k,opaque(u[k],k)])) as Utm;
    return {...base,utm};
  }
  return base;
}
export function attributionKey(brand:BrandId,e:Input){
  // One milestone per lead; one receipt/refund per stable transaction ID, across leads.
  return `${brand}:${e.type}:${e.transactionId??e.leadId}`;
}
export function matchingDelivery(d:Delivery|undefined|null,utm:Utm):Attribution|undefined{
  if(!d||d.draftId!==utm.utm_content||d.platform!==utm.utm_source||(d.campaignId||'evergreen')!==utm.utm_campaign)return;
  try{
    const u=new URL(d.trackingUrl);
    if(u.protocol!=='https:'||Object.entries(utm).some(([k,v])=>u.searchParams.getAll(k).length!==1||u.searchParams.get(k)!==v))return;
  }catch{return;}
  return {deliveryId:d._id,campaignId:d.campaignId||'evergreen',channel:d.platform,title:d.title};
}
function token(brand:BrandId){return process.env[`HSAKAA_CORPORATE_${brand.toUpperCase()}_ATTRIBUTION_TOKEN`]||'';}
function configured(brand:BrandId){
  const s=token(brand),other=brand==='8lete'?'frayto':'8lete';
  return process.env.HSAKAA_CORPORATE_ATTRIBUTION_ENABLED==='true'&&s.length>=32&&s.length<=512&&s!==token(other)&&!['8LETE','FRAYTO'].some(b=>s===process.env[`HSAKAA_CORPORATE_${b}_EVENT_TOKEN`]);
}
type Totals={leads:number;qualified:number;won:number;money:Map<string,{received:bigint;refunded:bigint}>};
function totals():Totals{return {leads:0,qualified:0,won:0,money:new Map()};}
function count(t:Totals,e:Input){
  if(e.type==='lead_created')t.leads++;
  if(e.type==='lead_qualified')t.qualified++;
  if(e.type==='customer_won')t.won++;
  if(e.currency&&e.amountMinor!==undefined){
    const v=t.money.get(e.currency)??{received:0n,refunded:0n};
    if(e.type==='revenue_received')v.received+=BigInt(e.amountMinor);
    if(e.type==='revenue_refunded')v.refunded+=BigInt(e.amountMinor);
    t.money.set(e.currency,v);
  }
}
function serialize(t:Totals){
  return {leads:t.leads,qualified:t.qualified,won:t.won,revenue:[...t.money].sort(([a],[b])=>a.localeCompare(b)).map(([currency,v])=>({currency,receivedMinor:v.received.toString(),refundedMinor:v.refunded.toString(),netMinor:(v.received-v.refunded).toString()}))};
}
export function attributionReport(rows:EventRow[], include:(e:EventRow)=>boolean=()=>true){
  const leads=new Map(rows.filter(e=>e.type==='lead_created').map(e=>[e.leadId,e]));
  const all=totals(),matched=totals(),unattributed=totals(),pending=totals();
  const byDelivery=new Map<string,{attribution:Attribution;totals:Totals}>();
  for(const e of rows){
    if(!include(e))continue;
    const lead=leads.get(e.leadId);
    if(!lead){count(pending,e);continue;}
    // A stage/payment earlier than the recorded lead is not credited to marketing.
    if(e.occurredAt<lead.occurredAt){count(pending,e);continue;}
    count(all,e);
    const a=lead.attribution;
    if(!a){count(unattributed,e);continue;}
    count(matched,e);
    const row=byDelivery.get(a.deliveryId)??{attribution:a,totals:totals()};
    count(row.totals,e);
    byDelivery.set(a.deliveryId,row);
  }
  const byCampaign=new Map<string,Totals>();
  const byChannel=new Map<string,Totals>();
  // Roll up from the same event ledger, never from provider/manual metric snapshots.
  for(const e of rows){
    if(!include(e))continue;
    const lead=leads.get(e.leadId),a=lead?.attribution;
    if(!lead||!a||e.occurredAt<lead.occurredAt)continue;
    for(const [map,key] of [[byCampaign,a.campaignId],[byChannel,a.channel]] as const){
      const t=map.get(key)??totals();count(t,e);map.set(key,t);
    }
  }
  return {events:rows.filter(include).length,total:serialize(all),matched:serialize(matched),unattributed:serialize(unattributed),pending:serialize(pending),
    deliveries:[...byDelivery.values()].map(r=>({...r.attribution,...serialize(r.totals)})).sort((a,b)=>b.leads-a.leads||a.deliveryId.localeCompare(b.deliveryId)),
    campaigns:[...byCampaign].map(([campaignId,t])=>({campaignId,...serialize(t)})).sort((a,b)=>b.leads-a.leads),
    channels:[...byChannel].map(([channel,t])=>({channel,...serialize(t)})).sort((a,b)=>b.leads-a.leads)};
}
@Injectable()
export class CorporateAttributionService{
  constructor(@InjectConnection() private readonly connection:Connection){}
  private get events(){return this.connection.db!.collection<EventRow>('corporate_brand_attribution');}
  private get deliveries(){return this.connection.db!.collection<Delivery>('corporate_brand_operations');}
  private brand(raw:string):BrandId{if(!isBrand(raw))throw new NotFoundException('Unknown corporate brand');return raw;}
  private authorize(brand:BrandId,secret:unknown){
    if(!configured(brand))throw new ServiceUnavailableException('Company attribution intake is not configured');
    if(typeof secret!=='string'||secret.length>512||!timingSafeEqual(Buffer.from(hash(secret),'hex'),Buffer.from(hash(token(brand)),'hex')))throw new UnauthorizedException('Invalid company attribution token');
  }
  private ready?:Promise<unknown>;
  private async init(){
    if(!this.ready)this.ready=this.events.createIndex({brandId:1,receivedAt:-1},{name:'corporate_attribution_brand_received'}).catch(e=>{this.ready=undefined;throw e;});
    await this.ready;
  }
  async ingest(raw:string,secret:unknown,body:unknown){
    const brandId=this.brand(raw);this.authorize(brandId,secret);
    const e=attributionInput(body),_id=attributionKey(brandId,e),fingerprint=hash(JSON.stringify(e));
    await this.init();
    // Preserve the original match decision on retry; do not move a lead retroactively.
    const old=await this.events.findOne({_id,brandId});
    if(old){if(old.fingerprint!==fingerprint)throw new ConflictException('Stable event reference already exists with different data');return {accepted:true,duplicate:true};}
    const row:EventRow={...e,_id,brandId,fingerprint,receivedAt:new Date()};
    if(e.type==='lead_created'){
      const d=e.utm?await this.deliveries.findOne({_id:`delivery:${brandId}:${e.utm.utm_content}`,brandId,kind:'delivery'}):null;
      const a=e.utm?matchingDelivery(d,e.utm):undefined;
      row.match=a?'matched':e.utm?'unmatched':'missing';
      if(a)row.attribution=a;
    }
    try{await this.events.insertOne(row);return {accepted:true,duplicate:false};}
    catch(error){
      if((error as {code?:number})?.code!==11000)throw error;
      const existing=await this.events.findOne({_id,brandId});
      if(existing?.fingerprint===fingerprint)return {accepted:true,duplicate:true};
      throw new ConflictException('Stable event reference already exists with different data');
    }
  }
  async periodOverview(raw:string,from:string,until:string){
    const brandId=this.brand(raw);await this.init();
    const rows=await this.events.find({brandId}).limit(50001).toArray();
    if(rows.length>50000)throw new ServiceUnavailableException('Attribution ledger exceeds report limit');
    return {configured:configured(brandId),...attributionReport(rows,e=>e.occurredAt>=from&&e.occurredAt<until)};
  }
  async overview(raw:string){
    const brandId=this.brand(raw);await this.init();
    const cap=50000;
    const rows=await this.events.find({brandId}).limit(cap+1).toArray();
    if(rows.length>cap)throw new ServiceUnavailableException('Attribution ledger exceeds this release report limit; no partial totals are shown');
    const recent=[...rows].sort((a,b)=>b.receivedAt.getTime()-a.receivedAt.getTime()).slice(0,30).map(e=>({type:e.type,occurredAt:e.occurredAt,receivedAt:e.receivedAt,match:e.match,currency:e.currency,amountMinor:e.amountMinor}));
    const campaignRows=await this.connection.db!.collection<{_id:string;brandId:BrandId;kind:string;name:string}>('corporate_brand_operations').find({brandId,kind:'campaign'},{projection:{name:1}}).toArray();
    return {configured:configured(brandId),model:'first recorded lead UTM',...attributionReport(rows),campaignNames:Object.fromEntries(campaignRows.map(c=>[c._id,c.name])),recent};
  }
}
