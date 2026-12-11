import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import { randomUUID } from 'node:crypto';
import { isBrand, istDate, type BrandId } from './corporate-brand-policy';
import { CorporateAttributionService } from './corporate-attribution.service';
import { CorporateSocialService } from './corporate-social.service';
import { periodWindow, goalInput, competitorInput, experimentInput, experimentResult } from './corporate-strategy-policy';
type RecordRow={_id:string;brandId:BrandId;kind:'goal'|'competitor'|'experiment';createdAt:Date;[key:string]:unknown};
@Injectable()
export class CorporateStrategyService{
 constructor(@InjectConnection() private readonly connection:Connection,private readonly attribution:CorporateAttributionService,private readonly social:CorporateSocialService){}
 private get records(){return this.connection.db!.collection<RecordRow>('corporate_brand_strategy');}
 private brand(raw:string){if(!isBrand(raw))throw new NotFoundException('Unknown corporate brand');return raw;}
 private async add(brandId:BrandId,kind:RecordRow['kind'],data:Record<string,unknown>){const row={...data,_id:randomUUID(),brandId,kind,createdAt:new Date()};await this.records.insertOne(row);return row;}
 async goal(raw:string,body:unknown){const brandId=this.brand(raw),data=goalInput(body),_id=`${brandId}:goal:${data.period}:${data.start}`;await this.records.updateOne({_id,brandId,kind:'goal'},{$set:{...data,updatedAt:new Date()},$setOnInsert:{createdAt:new Date()}},{upsert:true});return {ok:true};}
 async competitor(raw:string,body:unknown){return this.add(this.brand(raw),'competitor',competitorInput(body));}
 async experiment(raw:string,body:unknown){return this.add(this.brand(raw),'experiment',{...experimentInput(body),status:'planned'});}
 async result(raw:string,id:string,body:unknown){const brandId=this.brand(raw),result=experimentResult(body);const row=await this.records.updateOne({_id:id,brandId,kind:'experiment',status:'planned'},{$set:{result,status:'completed',completedAt:new Date()}});if(!row.matchedCount)throw new ConflictException('Experiment is not open in this brand');return {ok:true};}
 async overview(raw:string,period:unknown='month',anchor:unknown=istDate()){
  const brandId=this.brand(raw),window=periodWindow(period,anchor);
  const [goal,competitors,experiments,attribution,history]=await Promise.all([
   this.records.findOne({brandId,kind:'goal',period:window.period,start:window.start}),
   this.records.find({brandId,kind:'competitor'}).sort({createdAt:-1}).limit(50).toArray(),
   this.records.find({brandId,kind:'experiment'}).sort({createdAt:-1}).limit(50).toArray(),
   this.attribution.periodOverview(brandId,window.from,window.until).catch(()=>null),
   this.social.historyOverview(brandId).catch(()=>null),
  ]);
  const outcomes=attribution&&attribution.events>0?attribution.total:null;
  const targets=(goal?.targets??{}) as Record<string,number>;
  const progress=Object.entries(targets).map(([metric,target])=>({metric,target,actual:outcomes?outcomes[metric as 'leads'|'qualified'|'won']:null}));
  const recommendations:string[]=[];
  if(!goal&&window.period!=='week')recommendations.push('Set a measurable growth objective for this period.');
  if(!attribution||!attribution.events)recommendations.push('Verify company event intake and tracked links before evaluating business performance.');
  else if(attribution.unattributed.leads||attribution.unattributed.qualified||attribution.unattributed.won||attribution.unattributed.revenue.length||attribution.pending.qualified||attribution.pending.won||attribution.pending.revenue.length)recommendations.push('Audit missing attribution and reconcile unresolved events before comparing channels.');
  if(!history?.withMeasurements)recommendations.push('Import comparable historical platform measurements before changing editorial strategy.');
  else {const comparison=history.cohorts.find(c=>c.lengthComparison&&c.lengthComparison.short.median!==c.lengthComparison.long.median);if(comparison?.lengthComparison){const c=comparison.lengthComparison;recommendations.push(`Test ${c.short.median>c.long.median?'shorter':'longer'} copy on ${comparison.platform}: historical ${comparison.metric} medians were ${c.short.median} (short, n=${c.short.sample}) vs ${c.long.median} (long, n=${c.long.sample}) at ${comparison.age}. Observational only; validate with a controlled experiment.`);}else recommendations.push('Keep collecting comparable observations; there is not yet a usable content-length contrast.');}
  if(!experiments.some(r=>r.status==='planned'))recommendations.push('Plan one controlled experiment with a predefined metric and comparable audiences.');
  if(!competitors.length)recommendations.push('Record dated, sourced competitor observations before changing positioning.');
  return {brandId,window,goal,progress,competitors,experiments,attribution:attribution?{configured:attribution.configured,events:attribution.events,total:attribution.total,matched:attribution.matched,unattributed:attribution.unattributed,pending:attribution.pending,channels:attribution.channels}:null,history:history?{posts:history.posts,withMeasurements:history.withMeasurements,cohorts:history.cohorts.length}:null,recommendations,asOf:new Date().toISOString()};
 }
}
