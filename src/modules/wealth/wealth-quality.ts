import type { IndianFinancials, IndianPeriod } from './wealth-indian';
import type { DiscoveryRow } from './wealth-discovery';
// Narrow structural view of the cached filing. No exchange-client dependency.
type Filing={symbol:string;isin:string;periodEnd:string;retrievedAt:string;sourceUrl:string;audited:boolean;auditRemark:string|null;interestCoverage:number|null};

const DAY=86400000;
const n=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const pos=(x:unknown):x is number=>n(x)&&x>0;
const pct=(a:unknown,b:unknown)=>n(a)&&pos(b)?100*a/b:null;
const multiple=(a:unknown,b:unknown)=>n(a)&&pos(b)?a/b:null;
const median=(xs:(number|null)[])=>{const v=xs.filter(n).sort((a,b)=>a-b);return !v.length?null:(v[Math.floor((v.length-1)/2)]+v[Math.floor(v.length/2)])/2;};
const date=(s:unknown)=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const age=(s:unknown,now:number,max:number)=>typeof s==='string'&&Number.isFinite(Date.parse(s))&&now-Date.parse(s)>=0&&now-Date.parse(s)<max;
const yearAgo=(s:string)=>`${Number(s.slice(0,4))-1}${s.slice(4)}`;
export type RiskSeverity='MINOR'|'MODERATE'|'MATERIAL'|'CRITICAL';
export type QualityFinding={severity:RiskSeverity;code:string;detail:string;followUp:string};
export type Thesis={symbol:string;isin:string;updatedAt:string;thesis:string;moat:string;risks:string;invalidation:string;governance:string;sourceUrl:string;reviewDate:string|null;status:'RESEARCHING'|'ACTIVE'|'UNDER_REVIEW'|'INVALIDATED'};
export type ThesisRecord={current:Thesis;history:Thesis[]};
export type QualityCache={status:string;successAt?:string;financials?:IndianFinancials};
export type FilingCache={status:string;filings:Filing[]};
export type QualityIdentity={symbol:string;isin:string;classification?:string;held:boolean};
export function normalizeThesis(input:unknown,identity:QualityIdentity,now=Date.now()):Thesis {
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Provide a thesis object.');
 const x=input as Record<string,unknown>;const get=(key:string,max:number)=>{const v=x[key]??'';if(typeof v!=='string'||v.length>max)throw Error(`${key} must be text, maximum ${max} characters.`);return v.trim();};
 const thesis=get('thesis',3000);if(!thesis)throw Error('Investment thesis is required.');
 const status=x.status??'RESEARCHING';if(typeof status!=='string'||!['RESEARCHING','ACTIVE','UNDER_REVIEW','INVALIDATED'].includes(status))throw Error('Invalid thesis status.');
 const sourceUrl=get('sourceUrl',1200);if(sourceUrl){let u:URL;try{u=new URL(sourceUrl);}catch{throw Error('Evidence link must be a valid HTTPS URL.');}if(u.protocol!=='https:'||u.username||u.password)throw Error('Evidence link must be a valid HTTPS URL.');}
 const reviewDate=x.reviewDate??null;if(reviewDate!==null&&reviewDate!==''&&!date(reviewDate))throw Error('Review date must be YYYY-MM-DD.');
 return {...{symbol:identity.symbol,isin:identity.isin},updatedAt:new Date(now).toISOString(),thesis,moat:get('moat',2000),risks:get('risks',2000),invalidation:get('invalidation',2000),governance:get('governance',2000),sourceUrl,reviewDate:reviewDate?String(reviewDate):null,status:status as Thesis['status']};
}
function governance(identity:QualityIdentity,cache:FilingCache|undefined,now:number){
 const rows=(cache?.status==='CONFLICTING_DATA'?[]:cache?.filings??[]).filter(f=>f.symbol===identity.symbol&&f.isin===identity.isin&&date(f.periodEnd)&&age(f.periodEnd,now,400*DAY)&&age(f.retrievedAt,now,365*DAY)&&typeof f.sourceUrl==='string'&&/^https:\/\/nsearchives\.nseindia\.(com|in)\/corporate\/ixbrl\//i.test(f.sourceUrl)).sort((a,b)=>b.periodEnd.localeCompare(a.periodEnd));
 const f=rows.find(f=>typeof f.auditRemark==='string'&&f.auditRemark.trim());
 return {status:f?'DECLARATION_CAPTURED':'NOT_ASSESSED',auditDeclaration:f?{text:f.auditRemark!,periodEnd:f.periodEnd,source:f.sourceUrl,audited:f.audited}:null,note:'A filing declaration is evidence to inspect, not an independent governance assessment. Management integrity, related-party transactions, auditor qualifications, ownership and competitive advantages require document-level review.',reviewChecklist:['Full independent auditor report and qualifications','Related-party transactions, promoter pledges and ownership changes','Board composition, remuneration and capital-allocation history','Regulatory proceedings and material disclosures']};
}
export function businessQuality(id:QualityIdentity,cache:QualityCache|undefined,filings:FilingCache|undefined,thesis:ThesisRecord|undefined,now=Date.now()){
 const data=cache?.financials;const f=data?.symbol===id.symbol&&data?.isin===id.isin&&Array.isArray(data.periods)?data:undefined;
 const latest=f?.periods.filter(p=>p.type==='Interim'&&p.incomeMonths===3&&date(p.end)).sort((a,b)=>b.end.localeCompare(a.end))[0];
 const current=!!f&&!f.conflict&&filings?.status!=='CONFLICTING_DATA'&&cache?.status==='retrieved'&&age(cache.successAt,now,7*DAY)&&!!latest&&age(latest.end,now,200*DAY);
 const lender=/\bbanks?\b|finance|financial|lending|nbfc|insurance/i.test(f?.industry??'')||['bank','financial'].includes(id.classification??'');
 const annual:IndianPeriod[]=[];const sorted=(f?.periods??[]).filter(p=>p.type==='Annual'&&p.incomeMonths===12&&date(p.end)&&age(p.end,now,8*365*DAY)).sort((a,b)=>b.end.localeCompare(a.end));
 for(const p of sorted){if(!annual.length&&!age(p.end,now,500*DAY))break;if(annual.length&&p.end!==yearAgo(annual[annual.length-1].end))break;annual.push(p);if(annual.length===6)break;}
 const years=annual.slice(0,5).map((p,i)=>{const prev=annual[i+1];const roe=prev&&pos(p.equity)&&pos(prev.equity)?pct(p.profit,(p.equity+prev.equity)/2):null;return {end:p.end,profitable:n(p.profit)?p.profit>0:null,roe,operatingMargin:lender?null:pct(p.operatingIncome,p.revenue),cashConversion:lender||p.cashMonths!==12?null:pct(p.cashFlow,p.profit),freeCashPositive:lender||p.cashMonths!==12||!n(p.cashFlow)||!n(p.capex)||p.capex>0?null:p.cashFlow+p.capex>0};});
 const validProfit=years.filter(y=>y.profitable!==null);const profitable=validProfit.filter(y=>y.profitable).length;
 const validRoe=years.filter(y=>n(y.roe));const cashYears=years.filter(y=>n(y.cashConversion));const freeYears=years.filter(y=>y.freeCashPositive!==null);
 const revenueCagr=years.length>=3&&pos(annual[0]?.revenue)&&pos(annual[years.length-1]?.revenue)?100*(Math.pow(annual[0].revenue!/annual[years.length-1].revenue!,1/(years.length-1))-1):null;
 const medianRoe=median(years.map(y=>y.roe));const medianCash=median(years.map(y=>y.cashConversion));const medianMargin=median(years.map(y=>y.operatingMargin));
 const niiCagr=lender&&years.length>=3&&pos(annual[0]?.nii)&&pos(annual[years.length-1]?.nii)?100*(Math.pow(annual[0].nii!/annual[years.length-1].nii!,1/(years.length-1))-1):null;
 const q=latest;const prevQ=q?f?.periods.find(p=>p.type==='Interim'&&p.incomeMonths===3&&p.end===yearAgo(q.end)):undefined;
 const cashToDebt=lender||!n(q?.cash)||q.cash<0?null:multiple(q.cash,q.borrowings);const debtToAssets=lender||!n(q?.borrowings)||q.borrowings<0?null:pct(q.borrowings,q.assets);const loansToDeposits=lender&&n(q?.loans)&&q.loans>=0?pct(q.loans,q.deposits):null;const debtGrowth=!lender&&pos(prevQ?.borrowings)&&n(q?.borrowings)&&q.borrowings>=0?100*(q.borrowings/prevQ.borrowings-1):null;
 const netCash=lender||!n(q?.cash)||q.cash<0||!n(q?.borrowings)||q.borrowings<0?null:q.cash>=q.borrowings;
 const quarters=(f?.periods??[]).filter(p=>p.type==='Interim'&&p.incomeMonths===3&&date(p.end)&&age(p.end,now,400*DAY)).sort((a,b)=>b.end.localeCompare(a.end)).slice(0,4);
 const contiguous=quarters.length===4&&quarters.every((p,i)=>!i||(Number(quarters[i-1].end.slice(0,4))-Number(p.end.slice(0,4)))*12+Number(quarters[i-1].end.slice(5,7))-Number(p.end.slice(5,7))===3);
 const ebitda=!lender&&contiguous&&quarters.every(p=>n(p.operatingIncome)&&n(p.depreciation)&&p.depreciation>=0)?quarters.reduce((a,p)=>a+p.operatingIncome!+p.depreciation!,0):null;
 const netDebtEbitda=!lender&&n(q?.borrowings)&&q.borrowings>=0&&n(q?.cash)&&q.cash>=0?multiple(q.borrowings-q.cash,ebitda):null;
 const interest=(!lender&&filings?.status!=='CONFLICTING_DATA'?filings?.filings??[]:[]).find(p=>p.isin===id.isin&&p.symbol===id.symbol&&p.periodEnd===q?.end&&n(p.interestCoverage)&&age(p.retrievedAt,now,365*DAY));
 const findings:QualityFinding[]=[];const strengths:string[]=[];const add=(severity:RiskSeverity,code:string,detail:string,followUp:string)=>findings.push({severity,code,detail,followUp});
 if(current){
  if(n(q?.equity)&&q.equity<=0)add('CRITICAL','NONPOSITIVE_EQUITY','Latest reported equity is non-positive.','Reconcile the balance sheet and solvency disclosures.');
  if(validProfit.length>=3&&validProfit.length-profitable>=2)add('MATERIAL','REPEATED_LOSSES',`${validProfit.length-profitable} of ${validProfit.length} observed fiscal years were non-profitable.`,'Investigate operating recovery and sources of funding.');
  if(n(medianRoe)&&validRoe.length>=3&&medianRoe<5)add('MATERIAL','LOW_SUSTAINED_ROE',`Median annual ROE proxy is ${medianRoe.toFixed(1)}%.`,'Check sustainable profitability and capital employed.');
  if(n(q?.profit)&&pos(prevQ?.profit)){const g=100*(q.profit/prevQ.profit-1);if(g< -20)add(q.profit<0?'MATERIAL':'MODERATE','QUARTERLY_EARNINGS',`Latest quarterly profit changed ${g.toFixed(1)}% YoY.`,'Compare several reporting periods, exceptional items and segment performance.');}
  if(lender&&n(q?.nii)&&pos(prevQ?.nii)&&q.nii/prevQ.nii<.9)add('MODERATE','NII_DECLINE','Reported quarterly net interest income declined more than 10% YoY.','Review spreads, loan growth, funding costs and asset quality.');
  if(!lender){
   if(years.length>=2&&years.slice(0,2).every(y=>y.profitable&&n(y.cashConversion)&&y.cashConversion<0))add('MATERIAL','NEGATIVE_CASH_WITH_PROFIT','Both latest annual periods report profits but negative operating cash flow.','Reconcile cash generation, inventory, receivables and funding before assessing the recovery.');
   if(cashYears.length>=3&&n(medianCash)&&medianCash<70)add('MATERIAL','PERSISTENT_CASH_CONVERSION',`Median annual cash conversion is ${medianCash.toFixed(1)}% across ${cashYears.length} positive-profit years.`,'Check receivables, inventory and working capital.');
   if(freeYears.length>=3&&freeYears.filter(y=>!y.freeCashPositive).length>=Math.ceil(freeYears.length/2))add('MODERATE','FREE_CASH_FLOW','Non-positive free cash flow in at least half of comparable years.','Separate growth capex from maintenance and reconcile financing.');
   if(n(netDebtEbitda)&&netDebtEbitda>4)add(netDebtEbitda>6&&n(medianCash)&&cashYears.length>=3&&medianCash<70?'CRITICAL':'MATERIAL','LEVERAGE',`Latest net debt / trailing EBITDA proxy is ${netDebtEbitda.toFixed(2)}x.`,'Verify debt maturities, leases, liquidity and covenants.');
   if(n(debtGrowth)&&debtGrowth>50)add(netCash===true?'MINOR':n(netDebtEbitda)&&netDebtEbitda>3?'MATERIAL':'MODERATE','DEBT_GROWTH',`Reported debt grew ${debtGrowth.toFixed(1)}% YoY${netCash===true?', but reported cash covers debt':''}.`,'Reconcile borrowing, leases and funding purpose; percentage growth alone is not impairment.');
   if(interest&&n(interest.interestCoverage)&&interest.interestCoverage<1)add('MATERIAL','INTEREST_COVERAGE',`Reported filing interest coverage is ${interest.interestCoverage.toFixed(2)}x.`,'Verify the filing definition, interest costs and financing obligations.');
   if(n(q?.shares)&&pos(prevQ?.shares)&&Math.abs(q.shares/prevQ.shares-1)>.10)add('MODERATE','SHARE_CHANGE','Reported share count changed by more than 10% YoY.','Distinguish dilution from bonus issues, splits or corporate actions.');
  }
  if(validProfit.length>=3&&profitable===validProfit.length)strengths.push(`Positive reported profit in all ${profitable} observed fiscal years.`);
  if(validRoe.length>=3&&n(medianRoe)&&medianRoe>=10)strengths.push(`Median annual ROE proxy ${medianRoe.toFixed(1)}% across ${validRoe.length} years.`);
  if(!lender&&cashYears.length>=3&&n(medianCash)&&medianCash>=100)strengths.push('Median annual operating cash conversion is at least 100% of profit.');
  if(netCash===true)strengths.push('Reported cash and short-term investments cover reported debt.');
 }
 const rank={MINOR:1,MODERATE:2,MATERIAL:3,CRITICAL:4};findings.sort((a,b)=>rank[b.severity]-rank[a.severity]);
 const sufficient=current&&validProfit.length>=3&&validRoe.length>=3&&(lender||cashYears.length>=3);
 const qualityStatus=!current?'EVIDENCE_NEEDED':findings.some(x=>rank[x.severity]>=3)?'MATERIAL_REVIEW':!sufficient?'PARTIAL':findings.length?'MIXED':strengths.length>=2?'RESILIENT_INDICATORS':'MIXED';
 return {...id,evidence:current?'CURRENT_SECONDARY':f?'STALE_OR_CONFLICTING':'MISSING',source:f?.source??null,financialRetrievedAt:cache?.successAt??null,periodEnd:latest?.end??null,lender,qualityStatus,severity:!current?'UNASSESSED':findings[0]?.severity??'NONE_OBSERVED',years,metrics:{profitableYears:profitable,observedProfitYears:validProfit.length,roeYears:validRoe.length,cashYears:cashYears.length,medianRoe,medianCash,medianMargin,revenueCagr,niiCagr,loansToDeposits,cashToDebt,debtToAssets,netDebtEbitda,debtGrowth,interestCoverage:interest?.interestCoverage??null},strengths,findings,governance:governance(id,filings,now),moatStatus:'NOT_ASSESSED',moatChecklist:lender?['Funding cost and access to stable funding','Credit underwriting and asset-quality track record','Customer retention, distribution and competitive spreads','Regulatory capital and liquidity resilience']:['Market share, pricing power and customer retention','Cost advantages, distribution and switching costs','Segment margins, competitive threats and reinvestment returns'],thesis:thesis?.current??null,thesisHistory:thesis?.history??[],limitations:['Annual ROE is a reported-profit/average-equity proxy; financial statement consolidation and monetary scale are not independently reconciled.','Risk severity thresholds are exploratory, not calibrated. No finding establishes permanent impairment or a sale instruction.','Debt ratios require consistent reported units; lease obligations and debt maturity schedules are not established.',...(lender?['Lenders: industrial cash conversion and leverage screens are intentionally excluded. Capital adequacy, asset quality, provisioning, funding and liquidity remain unverified.']:[]),...(!current?['Historical metrics may be displayed for context; no current quality assessment is issued until fresh consistent financial evidence is available.']:[])]};
}

/** Extra current-evidence risk check. Research visibility and all existing allocation gates remain intact. */
export function applyQualityAllocationGate(rows:DiscoveryRow[],quality:ReturnType<typeof businessQuality>[]){
 const reviews=new Map(quality.map(q=>[q.isin,q]));
 for(const row of rows){const q=row.isin?reviews.get(row.isin):undefined;if(!q||q.symbol!==row.symbol||q.evidence!=='CURRENT_SECONDARY'||!['MATERIAL','CRITICAL'].includes(q.severity))continue;row.allocationEligible=false;row.reasons.push(`V13 multi-year financial review: ${q.severity.toLowerCase()} risk; allocation held for investigation.`);}
 return rows;
}
