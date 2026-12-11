/** Research replay only. Never use today's financials to synthesize historical signals. */
const DAY=86400000;
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const day=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const text=(s:unknown,max:number):s is string=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
export type ReplayRow={isin:string;signalDate:string;availableDate:string;entryDate:string;exitDate:string;membershipDate:string;model:string;sector:string;qualityPassed:boolean;signalPrice:number;base:number;entryAdjusted:number;exitAdjusted:number;benchmarkEntry:number;benchmarkExit:number};
export type ReplayDataset={source:string;benchmark:string;priceBasis:'total_return_adjusted';membershipBasis:'point_in_time';rows:ReplayRow[]};
export function parseReplay(input:unknown,now=Date.now()):ReplayDataset{
 const d=obj(input);if(!text(d.source,500)||!text(d.benchmark,120)||d.priceBasis!=='total_return_adjusted'||d.membershipBasis!=='point_in_time'||!Array.isArray(d.rows)||!d.rows.length||d.rows.length>500)throw Error('Supply 1–500 dated observations, dataset source, benchmark, total_return_adjusted prices and point_in_time membership.');
 const seen=new Set<string>();const rows=d.rows.map((raw,i)=>{
  const r=obj(raw);const bad=()=>{throw Error(`Observation ${i+1}: invalid identity, dated evidence, comparable horizon or adjusted prices.`);};
  if(typeof r.isin!=='string'||!/^INE[A-Z0-9]{9}$/.test(r.isin)||!day(r.signalDate)||!day(r.availableDate)||!day(r.entryDate)||!day(r.exitDate)||!day(r.membershipDate)||r.availableDate>r.signalDate||r.membershipDate!==r.signalDate||r.entryDate<=r.signalDate||r.exitDate<=r.entryDate||Date.parse(r.exitDate)>now||Date.parse(r.entryDate)-Date.parse(r.signalDate)>7*DAY||Date.parse(r.exitDate)-Date.parse(r.entryDate)<90*DAY||Date.parse(r.exitDate)-Date.parse(r.entryDate)>97*DAY||!text(r.model,150)||!text(r.sector,150)||typeof r.qualityPassed!=='boolean'||![r.signalPrice,r.base,r.entryAdjusted,r.exitAdjusted,r.benchmarkEntry,r.benchmarkExit].every(positive))return bad();
  const key=r.isin+'|'+r.signalDate;if(seen.has(key))throw Error(`Observation ${i+1}: duplicate ISIN / signal date`);seen.add(key);
  // Whitelist fields: no raw payloads or arbitrary user-supplied fields stored.
  return {isin:r.isin,signalDate:r.signalDate,availableDate:r.availableDate,entryDate:r.entryDate,exitDate:r.exitDate,membershipDate:r.membershipDate,model:r.model,sector:r.sector,qualityPassed:r.qualityPassed,signalPrice:r.signalPrice as number,base:r.base as number,entryAdjusted:r.entryAdjusted as number,exitAdjusted:r.exitAdjusted as number,benchmarkEntry:r.benchmarkEntry as number,benchmarkExit:r.benchmarkExit as number};
 });
 return {source:d.source,benchmark:d.benchmark,priceBasis:'total_return_adjusted',membershipBasis:'point_in_time',rows};
}
const median=(xs:number[])=>{const a=[...xs].sort((x,y)=>x-y);return a.length?a.length%2?a[(a.length-1)/2]:(a[a.length/2-1]+a[a.length/2])/2:null;};
function score(rows:ReplayRow[],threshold:number){const picks=rows.filter(r=>r.qualityPassed&&(1-r.signalPrice/r.base)*100>=threshold);const results=picks.map(r=>({stock:(r.exitAdjusted/r.entryAdjusted-1)*100,benchmark:(r.benchmarkExit/r.benchmarkEntry-1)*100}));const excess=results.map(r=>r.stock-r.benchmark);return {threshold,count:results.length,uniqueCompanies:new Set(picks.map(r=>r.isin)).size,dates:new Set(picks.map(r=>r.signalDate)).size,meanReturn:results.length?results.reduce((a,r)=>a+r.stock,0)/results.length:null,medianExcess:median(excess),meanExcess:excess.length?excess.reduce((a,x)=>a+x,0)/excess.length:null,positiveExcessPct:excess.length?100*excess.filter(x=>x>0).length/excess.length:null};}
export function evaluateReplay(d:ReplayDataset){
 // Calibrate separately per model and sector; no comparisons between incomparable valuations.
 const groups=new Map<string,ReplayRow[]>();for(const r of d.rows){const key=JSON.stringify([r.model,r.sector]);groups.set(key,[...(groups.get(key)??[]),r]);}
 return {source:d.source,benchmark:d.benchmark,total:d.rows.length,groups:[...groups.values()].map(rows=>{
  const dates=[...new Set(rows.map(r=>r.signalDate))].sort();const split=dates[Math.floor(dates.length*.7)];
  const train=rows.filter(r=>r.exitDate<split),test=rows.filter(r=>r.signalDate>=split);const grid=[15,25,35,45].map(t=>score(train,t));
  // Purge all training outcomes overlapping the test period; never optimize on holdout.
  const eligible=grid.filter(g=>g.count>=20&&g.uniqueCompanies>=5&&g.dates>=3).sort((a,b)=>b.medianExcess!-a.medianExcess!||b.threshold-a.threshold);
  const selected=eligible[0]??null;const holdout=selected?score(test,selected.threshold):null;const adequate=!!holdout&&holdout.count>=20&&holdout.uniqueCompanies>=5&&holdout.dates>=3;
  return {model:rows[0].model,sector:rows[0].sector,observations:rows.length,split,trainCount:train.length,testCount:test.length,purged:rows.length-train.length-test.length,trainingGrid:grid,selectedThreshold:adequate?selected!.threshold:null,holdout:adequate?holdout:null,note:adequate?'Exploratory holdout only; correlated observations, costs and sample selection remain unvalidated. No live parameters changed.':'Insufficient independent dated coverage for calibration; no threshold promoted.'};
 }),note:'User-supplied historical signals and total-return-adjusted prices, not independently verified. 90–97 calendar day event returns, not strategy/portfolio returns; no execution costs or taxes. No live settings are changed.'};
}
