/** Read-only research evidence and provisional price observations. No investment approvals. */
import type { AllocationPortfolio, DiscoveryRow } from './wealth-discovery';
const DAY=86400000;
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const text=(v:unknown,max:number)=>typeof v==='string'?v.trim().slice(0,max):'';
const positive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const nonnegative=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const dayValid=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export const istDay=(d:Date)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
export const addDays=(d:string,n:number)=>new Date(Date.parse(d+'T00:00:00Z')+n*DAY).toISOString().slice(0,10);
export type CompanyEvidence={retrievedAt:string;description:string;promoter:{day:string;percent:number}[];news:{headline:string;day:string;url:string|null}[];actions:{kind:string;day:string;announcementDay:string|null;description:string;dividendPerShare:number|null}[];sections:string[]};
export function normalizeCompanyEvidence(raw:unknown,retrievedAt:string):CompanyEvidence{
 const r=obj(raw),p=obj(r.companyProfile),actions=obj(r.stockCorporateActionData),today=istDay(new Date(retrievedAt));
 const news=arr(r.recentNews).slice(0,100).flatMap(v=>{const n=obj(v),headline=text(n.headline,320),date=text(n.date,80),day=date.slice(0,10);if(!headline||!dayValid(day)||day>today||!Number.isFinite(Date.parse(date)))return [];let url:string|null=null;try{const u=new URL(text(n.url,1500));if(u.protocol==='https:'&&!u.username&&!u.password)url=u.href;}catch{/* Relative links lack a verified origin. */}return [{headline,day,url}];}).sort((a,b)=>b.day.localeCompare(a.day));
 const uniqueNews=[...new Map(news.map(n=>[`${n.day}:${n.headline}`,n])).values()].slice(0,12);
 const events:CompanyEvidence['actions']=[];const sections:string[]=[];
 for(const [key,kind,dateField] of [['dividend','Dividend','xdDate'],['splits','Split','xsDate'],['bonus','Bonus','xbDate'],['rights','Rights','xrDate'],['annualGeneralMeeting','AGM','agmDate'],['boardMeetings','Board meeting','boardMeetDate']]){
  if(!Array.isArray(actions[key]))continue;sections.push(key);
  for(const v of arr(actions[key]).slice(0,100)){const a=obj(v);const date=a[dateField],announcement=a.dateOfAnnouncement; // Never substitute a record date for an ex-date.
   const d=dayValid(date)?date:null;const announced=dayValid(announcement)&&announcement<=today?announcement:null;if(!d)continue;
   if(d>today&&!announced)continue;const description=text(a.remarks,240)||text(a.purpose,240)||kind;
   events.push({kind,day:d,announcementDay:announced,description,dividendPerShare:kind==='Dividend'&&positive(a.value)?a.value:null});
  }
 }
 const promoter=arr(r.shareholding).filter(x=>obj(x).displayName==='Promoter').flatMap(x=>arr(obj(x).categories)).flatMap(v=>{const x=obj(v);const percent=typeof x.percentage==='string'&&/^\d+(?:\.\d+)?$/.test(x.percentage)?Number(x.percentage):x.percentage;return dayValid(x.holdingDate)&&x.holdingDate<=today&&nonnegative(percent)&&percent<=100?[{day:x.holdingDate,percent}]:[];}).sort((a,b)=>a.day.localeCompare(b.day));
 const promoterByDay=new Map<string,number>();const conflicts=new Set<string>();for(const x of promoter){if(promoterByDay.has(x.day)&&promoterByDay.get(x.day)!==x.percent)conflicts.add(x.day);promoterByDay.set(x.day,x.percent);}
 return {retrievedAt,description:text(p.companyDescription,2500),promoter:[...promoterByDay].filter(([d])=>!conflicts.has(d)).map(([day,percent])=>({day,percent})).slice(-8),news:uniqueNews,actions:[...new Map(events.map(e=>[`${e.kind}:${e.day}:${e.description}:${e.dividendPerShare}`,e])).values()].sort((a,b)=>b.day.localeCompare(a.day)).slice(0,60),sections};
}
export type DailyPoint={day:string;asOf:string;value:number;cost:number;holdings:number};
export function portfolioPoint(p:AllocationPortfolio&{totals:{cost?:number}},now=Date.now()):DailyPoint|null{
 const stamp=Date.parse(p.asOf);if(!Number.isFinite(stamp)||stamp>now||now-stamp>DAY||!nonnegative(p.totals.value)||!nonnegative(p.totals.cost)||!Array.isArray(p.holdings)||p.holdings.some(h=>!nonnegative(h.value))||Math.abs(p.holdings.reduce((s,h)=>s+h.value!,0)-p.totals.value)>.02)return null;
 return {day:istDay(new Date(stamp)),asOf:p.asOf,value:p.totals.value,cost:p.totals.cost,holdings:p.holdings.length};
}
export type PriceBar={day:string;close:number};
export function normalizeCandles(raw:unknown,from:string,to:string):PriceBar[]{
 const candles=obj(raw).candles;if(!Array.isArray(candles)||!candles.length||candles.length>200)throw Error('Unexpected Groww daily candle response');
 const rows=new Map<string,number>();for(const row of candles){if(!Array.isArray(row)||row.length<5||!positive(row[4]))throw Error('Invalid daily candle');const ts=row[0];const d=typeof ts==='string'&&/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}$/.test(ts)?ts.slice(0,10):typeof ts==='number'&&Number.isFinite(ts)&&Math.abs(ts)<1e11?istDay(new Date(ts*1000)):null;if(!dayValid(d)||d<from||d>to)throw Error('Out-of-range candle date');if(rows.has(d)&&rows.get(d)!==row[4])throw Error('Conflicting daily candles');rows.set(d,row[4]);}
 return [...rows].map(([day,close])=>({day,close})).sort((a,b)=>a.day.localeCompare(b.day));
}
export type Observation={symbol:string;isin:string;day:string;observedAt:string;assessment:string;revision:number};
export type PriceOutcome={symbol:string;isin:string;signalDay:string;assessment:string;horizon:number;entryDay:string;endDay:string;priceChangePct:number;benchmarkChangePct:number;differencePct:number;knownAction:boolean};
export function priceOutcomes(o:Observation,stock:PriceBar[],benchmark:PriceBar[],actions:CompanyEvidence['actions']=[]):PriceOutcome[]{
 if(!dayValid(o.day)||!Number.isFinite(Date.parse(o.observedAt))||istDay(new Date(o.observedAt))!==o.day)return [];
 const b=new Map(benchmark.map(x=>[x.day,x.close]));const s=new Map(stock.map(x=>[x.day,x.close]));
 // Use the next benchmark trading close after the observation, never a same-day retrospective close.
 const start=benchmark.find(x=>x.day>o.day&&x.day<=addDays(o.day,7));if(!start||!positive(s.get(start.day))||!positive(start.close))return [];
 const result:PriceOutcome[]=[];for(const horizon of [30,90]){const target=addDays(start.day,horizon);const end=benchmark.find(x=>x.day>=target&&x.day<=addDays(target,7));if(!end||!positive(s.get(end.day))||!positive(end.close))continue;
  const priceChangePct=(s.get(end.day)!/s.get(start.day)!-1)*100,benchmarkChangePct=(end.close/start.close-1)*100;
  const knownAction=actions.some(a=>a.day>start.day&&a.day<=end.day&&['Split','Bonus','Rights','Dividend'].includes(a.kind));
  result.push({symbol:o.symbol,isin:o.isin,signalDay:o.day,assessment:o.assessment,horizon,entryDay:start.day,endDay:end.day,priceChangePct,benchmarkChangePct,differencePct:priceChangePct-benchmarkChangePct,knownAction});
 }
 return result;
}
/** Prefer the oldest not-yet-attempted securities, so priority names cannot monopolize the queue. */
export function historyQueue(observations:Observation[],last:Record<string,string>,today:string,limit=10){
 const byIsin=new Map<string,Observation>();for(const o of observations){if(!dayValid(o.day)||!/^INE[A-Z0-9]{9}$/.test(o.isin)||!/^[A-Z0-9&.-]{1,30}$/.test(o.symbol)||o.day<addDays(today,-155)||o.day>addDays(today,-31))continue;const prev=byIsin.get(o.isin);if(!prev||o.day<prev.day)byIsin.set(o.isin,o);}
 return [...byIsin.values()].sort((a,b)=>(Date.parse(last[a.isin]??'')||0)-(Date.parse(last[b.isin]??'')||0)||a.day.localeCompare(b.day)||a.isin.localeCompare(b.isin)).filter(o=>!last[o.isin]||!Number.isFinite(Date.parse(last[o.isin]))||istDay(new Date(last[o.isin]))!==today).slice(0,Math.max(0,Math.min(10,limit)));
}
export function allocationDiagnostics(rows:DiscoveryRow[],portfolio:AllocationPortfolio|null,budget:number,lines:{symbol:string;amount:number}[]){
 const candidates=rows.filter(r=>r.decision.fresh==='RESEARCH_CANDIDATE'||r.decision.fresh==='VALUE_REVIEW').slice(0,20).map(r=>({symbol:r.symbol,eligible:r.status==='SHORTLIST'&&r.allocationEligible,reasons:r.status==='SHORTLIST'&&r.allocationEligible?[]:r.reasons.slice(0,6),peerCount:r.peerCount,price:r.price,entry:r.entry}));
 if(!portfolio||!nonnegative(portfolio.totals.value)||portfolio.holdings.some(h=>!nonnegative(h.value)))return {candidates,exposures:[],cashWeight:null};
 const total=portfolio.totals.value+budget;const amounts=new Map(lines.map(l=>[l.symbol,l.amount]));const values=new Map(portfolio.holdings.map(h=>[h.symbol,h.value!]));const keys=new Set([...values.keys(),...amounts.keys()]);
 const exposures=[...keys].map(symbol=>({symbol,before:portfolio.totals.value!>0?(values.get(symbol)??0)/portfolio.totals.value!*100:0,after:total>0?((values.get(symbol)??0)+(amounts.get(symbol)??0))/total*100:0})).sort((a,b)=>b.after-a.after);
 return {candidates,exposures,cashWeight:total>0?(budget-lines.reduce((s,l)=>s+l.amount,0))/total*100:null};
}
