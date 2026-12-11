import { approvedWriting } from './corporate-approval-policy';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { Cron } from '@nestjs/schedule';
import { isBrand, type BrandId } from './corporate-brand-policy';
import { createHash } from 'node:crypto';

type Row={_id:string;brandId:BrandId;kind:string;[key:string]:any};
const text=(v:unknown)=>typeof v==='string'?v.trim():'';
const cfg=(brand:BrandId,key:string)=>text(process.env[`HSAKAA_CORPORATE_${brand.toUpperCase()}_RESEND_${key}`]);
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const escape=(s:string)=>s.replace(/[&<>"'{}]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','{':'&#123;','}':'&#125;'}[c]!));
export function newsletterCopy(r:Row,address:string){
 if(r.platform!=='email'||r.format!=='newsletter'||r.mode!=='handoff')throw new BadRequestException('Only an approved newsletter handoff can be sent');
 const subject=text(r.content?.subject),preview=text(r.content?.preview),body=text(r.content?.body);
 if(!subject||subject.length>100||/[\r\n\x00-\x1f{}]/.test(subject)||!preview||preview.length>150||!body||body.length>5000)throw new BadRequestException('Invalid approved newsletter');
 const html=`<div style="display:none;max-height:0;overflow:hidden">${escape(preview)}</div><div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;line-height:1.6;color:#222">${body.split(/\n\s*\n/).map(p=>`<p>${escape(p).replace(/\n/g,'<br>')}</p>`).join('')}<hr><p style="font-size:12px;color:#555">${escape(address)}<br>You are receiving this newsletter because you subscribed. <a href="{{{RESEND_UNSUBSCRIBE_URL}}}">Unsubscribe</a></p></div>`;
 return {subject,preview,body,html};
}
export function emailSchedule(raw:unknown,now=Date.now()){
 if(raw==='now')return undefined;
 if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw))throw new BadRequestException('Choose now or an IST date and time');
 const at=Date.parse(`${raw}:00+05:30`);
 if(!Number.isFinite(at)||new Date(at+19800000).toISOString().slice(0,16)!==raw||at<now+5*60000||at>now+30*86400000)throw new BadRequestException('Schedule 5 minutes to 30 days ahead (IST)');
 return new Date(at).toISOString();
}
export function broadcastMetrics(raw:Record<string,unknown>){
 const result:Record<string,number>={};
 for(const k of ['total','sent','remaining','delivered','opened','clicked','unsubscribed','bounced','complained','suppressed']){const x=raw[k];const v=x&&typeof x==='object'?(x as Record<string,unknown>).total:x;if(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)result[k]=v;}
 return result;
}
@Injectable()
export class CorporateEmailService{
 constructor(@InjectConnection() private readonly connection:Connection){}
 private get records(){return this.connection.db!.collection<Row>('corporate_brand_operations');}
 private brand(raw:string):BrandId{if(!isBrand(raw))throw new NotFoundException('Unknown corporate brand');return raw;}
 private config(brand:BrandId){
  if(process.env.HSAKAA_CORPORATE_EMAIL_ENABLED!=='true')throw new ServiceUnavailableException('Corporate email delivery is disabled');
  const other=brand==='8lete'?'frayto':'8lete',key=cfg(brand,'API_KEY'),segment=cfg(brand,'SEGMENT_ID'),from=cfg(brand,'FROM'),address=cfg(brand,'POSTAL_ADDRESS');
  if(!key||!uuid(segment)||!/^([a-zA-Z0-9 .&_-]+ <)?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/.test(from)||/[\r\n{}]/.test(from)||!address||address.length>500)throw new ServiceUnavailableException('Configure the company Resend key, segment UUID, verified sender and postal address');
  if(key===cfg(other,'API_KEY')||segment===cfg(other,'SEGMENT_ID')||from.replace(/^.*</,'').replace(/>$/,'').toLowerCase()===cfg(other,'FROM').replace(/^.*</,'').replace(/>$/,'').toLowerCase()||key===text(process.env.RESEND_API_KEY))throw new ConflictException('Use separate company Resend teams, keys, sender addresses and subscriber segments');
  return {key,segment,from,address};
 }
 private async request(brand:BrandId,path:string,body?:unknown){const c=this.config(brand);const r=await fetch(`https://api.resend.com${path}`,{method:body===undefined?'GET':'POST',headers:{Authorization:`Bearer ${c.key}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(25000)});if(!r.ok)throw new ServiceUnavailableException(`Resend returned HTTP ${r.status}`);const data=await r.json();if(!data||typeof data!=='object'||Array.isArray(data))throw new ServiceUnavailableException('Invalid Resend response');return data as Record<string,any>;}
 private async verify(brand:BrandId){const c=this.config(brand);const s=await this.request(brand,`/segments/${c.segment}`);if(s.id!==c.segment||!text(s.name))throw new ConflictException('Configured subscriber segment could not be verified');return {segmentId:c.segment,segmentName:text(s.name),from:c.from,address:c.address};}
 private async delivery(brand:BrandId,id:string){const r=await this.records.findOne({_id:id,brandId:brand,kind:'delivery',mode:'handoff',platform:'email',format:'newsletter'});if(!r)throw new NotFoundException('Newsletter handoff not found in this brand');return r;}
 private async approved(r:Row){const d=await this.connection.db!.collection('corporate_brand_drafts').findOne({_id:r.draftId,brandId:r.brandId,state:'approved'});const p=await this.connection.db!.collection<{_id:string;approved:boolean;version:number}>('corporate_brand_profiles').findOne({_id:r.brandId});if(!d||!approvedWriting(d)||!p?.approved||d.profileVersion!==p.version||d.platform!=='email'||d.format!=='newsletter'||JSON.stringify(d.draft)!==JSON.stringify(r.content))throw new ConflictException('Approved writing or brand knowledge changed');if(r.campaignId&&!await this.records.findOne({_id:r.campaignId,brandId:r.brandId,kind:'campaign',status:{$ne:'archived'}}))throw new ConflictException('Campaign is unavailable or archived');}
 async overview(raw:string){const brand=this.brand(raw),enabled=process.env.HSAKAA_CORPORATE_EMAIL_ENABLED==='true';let destination:Awaited<ReturnType<CorporateEmailService['verify']>>|null=null,error='';if(enabled)try{destination=await this.verify(brand);}catch(e){error=e instanceof ConflictException||e instanceof ServiceUnavailableException?e.message:'Resend verification failed';}const rows=await this.records.find({brandId:brand,kind:'delivery',mode:'handoff',platform:'email',format:'newsletter'}).sort({createdAt:-1}).limit(100).toArray();return {enabled,automatic:process.env.HSAKAA_CORPORATE_EMAIL_SYNC_ENABLED==='true',destination,error,rows:rows.map(r=>({_id:r._id,title:r.title,status:r.status,subject:r.content?.subject,preview:r.content?.preview,body:r.content?.body,emailBroadcastId:r.emailBroadcastId,emailName:r.emailName,emailProviderStatus:r.emailProviderStatus,emailError:r.emailError,emailScheduledAt:r.emailScheduledAt,emailCheckedAt:r.emailCheckedAt,emailMetrics:r.emailMetrics,emailMetricsError:r.emailMetricsError,emailMetricsAt:r.emailMetricsAt}))};}
 async send(raw:string,id:string,body:unknown){
  const brand=this.brand(raw),c=this.config(brand);const v=body as Record<string,unknown>|null;if(!v||v.confirmed!==true||v.consentConfirmed!==true)throw new BadRequestException('Confirm approved content and opt-in subscribers');
  const r=await this.delivery(brand,id);if(r.status!=='ready'||r.emailBroadcastId||r.providerPostId)throw new ConflictException('Only never-submitted ready handoffs can be sent');
  const schedule=emailSchedule(v.schedule),copy=newsletterCopy(r,c.address);if(r.assetId||r.creativeSetId||r.assetIds?.length)throw new ConflictException('This email version sends text-only newsletters; prepare a handoff without attachments');
  const dest=await this.verify(brand);if(v.segmentId!==dest.segmentId||v.segmentName!==dest.segmentName||v.from!==dest.from||v.address!==dest.address)throw new ConflictException('Destination changed; refresh and confirm again');
  await this.approved(r);
  const name=`HSAKAA-${brand}-${createHash('sha256').update(id).digest('hex').slice(0,24)}`;
  const claim=await this.records.updateOne({_id:id,brandId:brand,kind:'delivery',status:'ready',emailBroadcastId:{$exists:false},providerPostId:{$exists:false}},{$set:{status:'provider_email_submitting',emailSegmentId:c.segment,emailFrom:c.from,emailName:name,emailScheduledAt:schedule??null,emailSubmittedAt:new Date(),emailError:''}});
  if(!claim.matchedCount)throw new ConflictException('Already submitted or handoff changed');
  // Any ambiguous mutation outcome is locked. Never auto-resend or create a second broadcast.
  try{const out=await this.request(brand,'/broadcasts',{name,segment_id:c.segment,from:c.from,subject:copy.subject,html:copy.html,send:true,...(schedule?{scheduled_at:schedule}:{})});if(!uuid(out.id))throw new Error('Missing broadcast ID');await this.records.updateOne({_id:id,brandId:brand,status:'provider_email_submitting'},{$set:{status:'provider_email_accepted',emailBroadcastId:out.id,emailProviderStatus:'accepted'}});return {accepted:true,broadcastId:out.id};}
  catch{await this.records.updateOne({_id:id,brandId:brand,status:'provider_email_submitting'},{$set:{status:'provider_email_unknown',emailError:'Submission uncertain. Check Resend for the named broadcast; never resend automatically.'}});throw new ServiceUnavailableException('Submission uncertain. Reconcile in Resend before taking any further action.');}
 }
 async refresh(raw:string,id:string){const brand=this.brand(raw),r=await this.delivery(brand,id);this.config(brand);if(!uuid(r.emailBroadcastId))throw new ConflictException('No known broadcast ID. Check Resend manually; do not resend.');const p=await this.request(brand,`/broadcasts/${r.emailBroadcastId}`);if(p.id!==r.emailBroadcastId||p.segment_id!==r.emailSegmentId||p.from!==r.emailFrom||p.name!==r.emailName||p.subject!==r.content?.subject)throw new ConflictException('Provider broadcast does not match this handoff');const status=text(p.status);const allowed=['draft','scheduled','queued','sent','canceled','cancelled','failed','sending'];const next=allowed.includes(status)?status:'unknown';await this.records.updateOne({_id:id,brandId:brand,kind:'delivery',emailBroadcastId:r.emailBroadcastId},{$set:{status:`provider_email_${next}`,emailProviderStatus:next,emailCheckedAt:new Date(),emailError:next==='draft'?'Provider has a draft, not a sent email. Manage it in Resend.':''}});return {status:next};}
 async metrics(raw:string,id:string){const brand=this.brand(raw),r=await this.delivery(brand,id);if(!uuid(r.emailBroadcastId))throw new ConflictException('No broadcast ID');await this.refresh(brand,id);try{const p=await this.request(brand,`/broadcasts/${r.emailBroadcastId}/metrics`);if(p.broadcast_id!==r.emailBroadcastId)throw new Error('Mismatched broadcast');const values=broadcastMetrics(p);if(!Object.keys(values).length)throw new Error('No metrics');await this.records.updateOne({_id:id,brandId:brand,emailBroadcastId:r.emailBroadcastId},{$set:{emailMetrics:values,emailMetricsAt:new Date(),emailMetricsError:''}});return {values};}catch{await this.records.updateOne({_id:id,brandId:brand,emailBroadcastId:r.emailBroadcastId},{$set:{emailMetricsError:'Broadcast metrics may require Resend private beta access. Check the provider dashboard.'}});return {unavailable:true};}}
 private syncing=false;
 @Cron('0 10 * * * *',{timeZone:'Asia/Kolkata'}) async sync(){if(this.syncing||process.env.HSAKAA_CORPORATE_EMAIL_SYNC_ENABLED!=='true'||process.env.HSAKAA_CORPORATE_EMAIL_ENABLED!=='true')return;this.syncing=true;try{for(const brand of ['8lete','frayto'] as const){try{this.config(brand);const rows=await this.records.find({brandId:brand,kind:'delivery',platform:'email',emailBroadcastId:{$type:'string'},status:{$in:['provider_email_accepted','provider_email_scheduled','provider_email_queued','provider_email_sending','provider_email_unknown']}}).sort({emailCheckedAt:1}).limit(4).toArray();for(const r of rows){try{await this.refresh(brand,r._id);}catch{await this.records.updateOne({_id:r._id,brandId:brand},{$set:{emailCheckedAt:new Date(),emailError:'Status lookup failed; check Resend.'}});}await new Promise(resolve=>setTimeout(resolve,600));}}catch{/* disabled or unconfigured brand must not affect the other */}}}finally{this.syncing=false;}}
}
