import { BadRequestException } from '@nestjs/common';
import { validDate } from './corporate-brand-policy';
export const periods=['week','month','quarter'] as const;
export type Period=typeof periods[number];
export function periodWindow(raw:unknown, anchor:unknown){
 if(!periods.includes(raw as Period)||typeof anchor!=='string'||!validDate(anchor)||anchor<'2000-01-01'||anchor>'2099-12-31')throw new BadRequestException('Choose a valid reporting period and date');
 const period=raw as Period,d=new Date(anchor+'T00:00:00Z'),y=d.getUTCFullYear(),m=d.getUTCMonth();
 let start:Date,end:Date;
 if(period==='week'){start=new Date(d);start.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);end=new Date(start);end.setUTCDate(start.getUTCDate()+7);}
 else {const month=period==='quarter'?Math.floor(m/3)*3:m;start=new Date(Date.UTC(y,month,1));end=new Date(Date.UTC(y,month+(period==='quarter'?3:1),1));}
 const day=(v:Date)=>v.toISOString().slice(0,10);
 return {period,start:day(start),endExclusive:day(end),from:new Date(start.getTime()-19800000).toISOString(),until:new Date(end.getTime()-19800000).toISOString()};
}
export function object(raw:unknown){if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new BadRequestException('Object required');return raw as Record<string,unknown>;}
export function text(v:Record<string,unknown>,key:string,max=1000){const s=v[key];if(typeof s!=='string'||!s.trim()||s.length>max)throw new BadRequestException(`Invalid ${key}`);return s.trim();}
function integer(v:unknown,key:string,max=1e12){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0||v>max)throw new BadRequestException(`Invalid ${key}`);return v;}
export function goalInput(raw:unknown){const v=object(raw),w=periodWindow(v.period,v.anchor);if(w.period==='week')throw new BadRequestException('Goals are monthly or quarterly');const targets=object(v.targets);const parsed:Record<string,number>={};for(const k of ['leads','qualified','won'])if(targets[k]!==undefined)parsed[k]=integer(targets[k],k);if(!Object.keys(parsed).length)throw new BadRequestException('Enter at least one target');return {period:w.period,start:w.start,objective:text(v,'objective'),targets:parsed};}
function url(v:Record<string,unknown>){try{const u=new URL(text(v,'source',1000));if(u.protocol!=='https:'||u.username||u.password)throw new Error();return u.href;}catch{throw new BadRequestException('Provide an HTTPS evidence source');}}
export function competitorInput(raw:unknown){const v=object(raw);if(!validDate(v.observedOn))throw new BadRequestException('Invalid observation date');return {name:text(v,'name',150),observation:text(v,'observation'),source:url(v),observedOn:v.observedOn,implication:text(v,'implication')};}
export function experimentInput(raw:unknown){const v=object(raw);if(!validDate(v.start)||!validDate(v.end)||v.end<v.start)throw new BadRequestException('Invalid experiment dates');return {name:text(v,'name',150),hypothesis:text(v,'hypothesis'),channel:text(v,'channel',80),variantA:text(v,'variantA'),variantB:text(v,'variantB'),metric:text(v,'metric',100),start:v.start,end:v.end};}
export function experimentResult(raw:unknown){const v=object(raw),a=integer(v.a,'A successes'),b=integer(v.b,'B successes'),na=integer(v.na,'A exposures'),nb=integer(v.nb,'B exposures');if(!na||!nb||a>na||b>nb)throw new BadRequestException('Counts must be within positive exposure totals');return {a,b,na,nb,evidence:text(v,'evidence',2000),decision:text(v,'decision'),rateA:a/na,rateB:b/nb};}
