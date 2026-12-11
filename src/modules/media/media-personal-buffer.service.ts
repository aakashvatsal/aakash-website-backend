import { BadRequestException, ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Connection } from 'mongoose';
import { createHash } from 'crypto';
import { MediaBufferService } from './media-buffer.service';
import { personalMetrics, personalCorporateChannelIds, personalPlatform, personalPromotion, personalLearning, personalProfileTips, PersonalHistory } from './media-personal-buffer-policy';

type ChannelState={id:string;organizationId:string;platform:string;name:string;cursor?:string|null;lastSync?:string;error?:string;metricsWarning?:string};
type Settings={_id:string;channels:ChannelState[];updatedAt:string;lastSync?:string};
const supported=new Set(['instagram','linkedin','youtube','x']);
@Injectable()
export class MediaPersonalBufferService{
  private readonly logger=new Logger(MediaPersonalBufferService.name);
  private running=false;
  constructor(@InjectConnection() private readonly connection:Connection,private readonly buffer:MediaBufferService){}
  private get settings(){return this.connection.db!.collection<Settings>('media_personal_buffer_settings');}
  private get history(){return this.connection.db!.collection<PersonalHistory>('media_personal_buffer_history');}
  private async saved():Promise<Settings>{return await this.settings.findOne({_id:'personal'})??{_id:'personal',channels:[] as ChannelState[],updatedAt:''};}
  private safeChannels(channels:ChannelState[]){const corporate=personalCorporateChannelIds();return channels.filter(c=>!corporate.has(c.id));}
  private async rows(channels:ChannelState[],limit=3000){
    if(!channels.length)return [];
    return this.history.find({$or:channels.map(c=>({channelId:c.id,organizationId:c.organizationId}))}).sort({sentAt:-1}).limit(limit).toArray();
  }
  async discover(){
    const status=await this.buffer.status(),corporate=personalCorporateChannelIds();
    const channels=status.channels.filter(c=>supported.has(personalPlatform(c.service))&&!corporate.has(c.id)).map(c=>({
      id:c.id,organizationId:c.organizationId,platform:personalPlatform(c.service),name:c.displayName||c.name,
      externalLink:c.externalLink,unavailable:!!(c.isDisconnected||c.isLocked),
    }));
    return {configured:status.configured,reachable:status.reachable,error:'error' in status?status.error:undefined,channels};
  }
  async select(input:unknown){
    if(this.running)throw new ConflictException('Buffer history sync is running. Try again after it completes.');
    if(!Array.isArray(input)||input.length>8||input.some(id=>typeof id!=='string'||!id||id.length>300))throw new BadRequestException('Select up to eight personal channels.');
    const ids=[...new Set(input as string[])];
    const existing=await this.saved();
    if(!ids.length){await this.settings.updateOne({_id:'personal'},{$set:{channels:[],updatedAt:new Date().toISOString()}},{upsert:true});return this.overview();}
    const discovered=await this.discover();
    if(!discovered.reachable)throw new ServiceUnavailableException(discovered.error||'Configure BUFFER_API_KEY and reconnect Buffer.');
    const channels=ids.map(id=>{
      const c=discovered.channels.find(x=>x.id===id);
      if(!c||c.unavailable)throw new BadRequestException('Select only connected personal channels, not configured company channels.');
      const old=existing.channels.find(x=>x.id===c.id&&x.organizationId===c.organizationId);
      return {...(old??{}),id:c.id,organizationId:c.organizationId,platform:c.platform,name:c.name};
    });
    await this.settings.updateOne({_id:'personal'},{$set:{channels,updatedAt:new Date().toISOString()}},{upsert:true});
    return this.overview();
  }
  async overview(){
    const saved=await this.saved(),channels=this.safeChannels(saved.channels),rows=await this.rows(channels);
    const ranks=personalPromotion(rows);
    const profiles=personalProfileTips;
    const roadmap=channels.map(c=>{
      const posts=rows.filter(r=>r.channelId===c.id);
      const candidates=ranks.filter(r=>r.channelId===c.id);
      return {platform:c.platform,channelId:c.id,postCount:posts.length,measured:posts.filter(p=>Object.values(p.metrics).some(v=>v>0)).length,
        suggestion:candidates.length?'Create a new episode with a similar audience benefit or format, not a duplicate hook. Test a different opening on the next planned slot.':'Keep the existing series schedule. Collect comparable observations before changing the content mix.',
        candidate:candidates[0]?.text.slice(0,140)};
    });
    return {configured:this.buffer.isConfigured(),channels,lastSync:saved.lastSync??null,running:this.running,imported:rows.length,
      measured:rows.filter(r=>Object.values(r.metrics).some(v=>v>0)).length,posts:rows.slice(0,50).map(({observations,...row})=>row),
      promotions:ranks,profiles,roadmap,notes:['Latest 3,000 selected-channel records are used for learning. History remains stored when a channel is deselected.','Experimental metrics: missing or reported zero may mean unavailable. Story history is provider-dependent. No ad spend or profile changes are submitted.']};
  }
  async learning(platform:string,format:string){
    try{const saved=await this.saved();return personalLearning(await this.rows(this.safeChannels(saved.channels).filter(c=>c.platform===platform)),platform,format);}
    catch{return undefined;} // historical data cannot block normal writing
  }
  async sync(){
    if(this.running)throw new ConflictException('Personal Buffer sync is already running.');
    this.running=true;
    try{
      const saved=await this.saved(),channels=this.safeChannels(saved.channels);
      if(!channels.length)throw new BadRequestException('Select your personal Buffer channels first.');
      const discovered=await this.discover();
      if(!discovered.reachable)throw new ServiceUnavailableException(discovered.error||'Buffer is not reachable.');
      for(const channel of channels){
        const live=discovered.channels.find(c=>c.id===channel.id&&c.organizationId===channel.organizationId&&!c.unavailable);
        if(!live){channel.error='Channel unavailable or no longer authorized.';continue;}
        try{
          channel.error=undefined;channel.metricsWarning=undefined;
          // Always refresh newest posts; also resume older history at a bounded checkpoint.
          const first=await this.buffer.personalHistoryPage(channel.organizationId,channel.id);
          await this.savePage(channel,first.posts);
          if(first.warning)channel.metricsWarning=first.warning;
          let cursor=channel.cursor===undefined?first.next:channel.cursor;
          if(cursor===null)cursor=first.next; // start a fresh sweep after completing one
          for(let i=0;i<4&&cursor;i++){
            const page=await this.buffer.personalHistoryPage(channel.organizationId,channel.id,cursor);
            await this.savePage(channel,page.posts);
            if(page.warning)channel.metricsWarning=page.warning;
            if(page.next===cursor)throw new Error('Buffer pagination did not advance.');
            cursor=page.next;
            channel.cursor=cursor;
          }
          channel.cursor=cursor;
          channel.lastSync=new Date().toISOString();
        }catch(e){channel.error=e instanceof Error?e.message:'Buffer history import failed.';channel.cursor=undefined;}
      }
      // Do not re-add a channel removed in another process.
      await this.settings.updateOne({_id:'personal',updatedAt:saved.updatedAt},{$set:{channels,lastSync:new Date().toISOString()}});
      return this.overview();
    }finally{this.running=false;}
  }
  private async savePage(channel:ChannelState,posts:Awaited<ReturnType<MediaBufferService['personalHistoryPage']>>['posts']){
    const now=new Date().toISOString();
    for(const p of posts){
      if(p.channelId!==channel.id||p.status!=='sent'||typeof p.id!=='string'||!p.id||p.id.length>300)continue;
      const sent=Date.parse(p.sentAt||'');if(!Number.isFinite(sent)||sent>Date.now()+60000)continue;
      const _id=createHash('sha256').update(JSON.stringify([channel.organizationId,channel.id,p.id])).digest('hex');
      const old=await this.history.findOne({_id});
      const values=personalMetrics(p.metrics),at=Date.parse(p.metricsUpdatedAt||'');
      const hasValues=Object.keys(values).length>0;
      const positive=Object.values(values).some(v=>v>0);
      const oldPositive=Object.values(old?.metrics??{}).some(v=>v>0);
      const measured=hasValues&&Number.isFinite(at)&&at>=sent&&at<=Date.now()+60000;
      const newer=measured&&(!old?.metricsUpdatedAt||at>=Date.parse(old.metricsUpdatedAt))&&(positive||!oldPositive);
      // Useful counts without a reliable provider measurement time can be displayed,
      // but never enter age-based comparisons or overwrite a dated observation.
      const undated=hasValues&&!Number.isFinite(at)&&!old?.metricsUpdatedAt&&(positive||!oldPositive);
      const observedAt=newer||undated?now:old?.observedAt??now;
      const externalLink=typeof p.externalLink==='string'&&/^https:\/\//i.test(p.externalLink)?p.externalLink:old?.externalLink;
      const row:PersonalHistory={_id,channelId:channel.id,organizationId:channel.organizationId,platform:channel.platform,
        format:p.metadata?.type||old?.format||'unknown',postId:p.id,text:typeof p.text==='string'?p.text.slice(0,6000):old?.text??'',sentAt:new Date(sent).toISOString(),
        ...(externalLink?{externalLink}:{}),metrics:newer||undated?values:old?.metrics??{},observedAt,
        ...(newer?{metricsUpdatedAt:new Date(at).toISOString()}:old?.metricsUpdatedAt?{metricsUpdatedAt:old.metricsUpdatedAt}:{}),
        observations:old?.observations??[]};
      if(newer&&!row.observations!.some(o=>o.at===row.metricsUpdatedAt))row.observations=[...row.observations!,{at:row.metricsUpdatedAt!,metrics:values}].slice(-24);
      // Prevent an older overlapping sync from overwriting a newer provider measurement.
      if(old)await this.history.replaceOne({_id,observedAt:old.observedAt},row);
      else await this.history.updateOne({_id},{$setOnInsert:row},{upsert:true});
    }
  }
  @Cron('0 17 * * * *',{timeZone:'Asia/Kolkata'})
  async hourly(){
    if(!this.buffer.isConfigured()||this.running)return;
    try{if(this.safeChannels((await this.saved()).channels).length)await this.sync();}
    catch(e){this.logger.warn(e instanceof Error?e.message:'Personal Buffer sync failed.');}
  }
}
