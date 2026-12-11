import type { ProviderPeer } from './wealth-intelligence';
/** Pure, cost-free portfolio research screens. All valuations are provisional. */
const DAY=86400000;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const positive=(x:unknown):x is number=>finite(x)&&x>0;
const age=(x:unknown,now:number)=>typeof x==='string'?now-Date.parse(x):NaN;
const fresh=(x:unknown,now:number,max:number)=>{const a=age(x,now);return Number.isFinite(a)&&a>=0&&a<max;};
export type DiscoveryReport={symbol:string;isin?:string;companyName?:string;industry?:string|null;asOf:string;researchVersion:number;decisionRevision?:number;peerSnapshotStatus?:string;peerRetryAt?:string|null;researchStatus?:string;marketPrice?:number|null;priceSource?:string;classification?:string;secondary?:{status?:string;successAt?:string}|null;referenceScenario?:{base:number;entry:number;method:string;metric?:{periodEnd?:string}}|null;intrinsic?:{base:number;entry:number;method:string;metric?:{periodEnd?:string}}|null;secondaryScreen?:{intelligence?:{peer:{count:number;medianPe:number|null;medianPb:number|null;medianRoe:number|null;peDiscount:number|null;roePercentile:number|null;rows:ProviderPeer[]}};periodEnd?:string|null;stale?:boolean;conflict?:boolean;eps?:number|null;roe?:number|null;quarterProfitGrowth?:number|null;quarterRevenueGrowth?:number|null;quarterNiiGrowth?:number|null;loanGrowth?:number|null;depositGrowth?:number|null;providerPrice?:number|null;providerPriceDate?:string|null;annualProfitGrowth?:number|null;pe?:number|null;priceToBook?:number|null;sector?:{classification?:string;debtChange?:number|null;operatingMargin?:number|null;ttmCashConversion?:number|null;cashConversion?:number|null;shareGrowth?:number|null;cyclicalMetrics?:{netDebtToNormalizedEbitda?:number|null;trailingFreeCashFlowPerShare?:number|null;medianMargin?:number|null;shareSafe?:boolean}|null}}|null};
export type AllocationPortfolio={asOf:string;holdings:{symbol:string;isin:string;value:number|null;quantity?:number;lastPrice?:number|null}[];totals:{value:number|null;unpriced?:number}};
export type DiscoveryRow={symbol:string;isin:string|null;companyName:string;industry:string;classification:string;asOf:string;held:boolean;price:number|null;priceRetrievedAt?:string|null;referencePrice:number|null;referencePriceDate:string|null;referenceBase:number|null;referenceEntry:number|null;pe:number|null;decision:Assessment;allocationEligible:boolean;base:number|null;entry:number|null;margin:number|null;qualityScore:number|null;peerCount:number;providerPeers?:{count:number;medianPe:number|null;medianPb:number|null;medianRoe:number|null;peDiscount:number|null;roePercentile:number|null};metrics:{label:string;value:number}[];status:'SHORTLIST'|'WATCH'|'BLOCKED';reasons:string[]};
const industryKey=(s:unknown)=>typeof s==='string'?s.trim().toLowerCase().replace(/\s+/g,' '):'';
export function brokerQuoteTimestamp(r:DiscoveryReport,now:number):string|null {
 if(!positive(r.marketPrice)||!fresh(r.asOf,now,DAY))return null;
 if(r.priceSource==='Groww NSE LTP (retrieval time)')return r.asOf;
 for(const prefix of ['Portfolio snapshot ','Cached Groww quote '])if(r.priceSource?.startsWith(prefix)){const at=r.priceSource.slice(prefix.length);return fresh(at,now,DAY)&&Date.parse(at)<=Date.parse(r.asOf)?at:null;}
 return null;
}
function brokerPrice(r:DiscoveryReport,now:number){return brokerQuoteTimestamp(r,now)?r.marketPrice!:null;}
function quality(r:DiscoveryReport){const s=r.secondaryScreen,sector=s?.sector,c=sector?.classification;const xs:{label:string;value:unknown}[]=c==='bank'?[{label:'Trailing ROE %',value:s?.roe},{label:'NII growth %',value:s?.quarterNiiGrowth},{label:'Quarterly profit growth %',value:s?.quarterProfitGrowth}]:c==='operating'?[{label:'Trailing ROE %',value:s?.roe},{label:'Quarterly revenue growth %',value:s?.quarterRevenueGrowth},{label:'Trailing cash conversion %',value:sector?.ttmCashConversion}]:c==='cyclical'?[{label:'Median EBITDA margin %',value:sector?.cyclicalMetrics?.medianMargin},{label:'Quarterly revenue growth %',value:s?.quarterRevenueGrowth},{label:'Negative net debt / normalized EBITDA',value:finite(sector?.cyclicalMetrics?.netDebtToNormalizedEbitda)?-sector!.cyclicalMetrics!.netDebtToNormalizedEbitda!:null}]:[];return xs.filter(x=>finite(x.value)) as {label:string;value:number}[];}
function riskGates(r:DiscoveryReport){const s=r.secondaryScreen!,v=s.sector!,c=v.classification;const reasons:string[]=[];
 if(c==='bank'){if(!positive(s.roe)||s.roe<10||!positive(s.quarterProfitGrowth)||!positive(s.quarterNiiGrowth))reasons.push('Bank profitability / recent earnings screen not passed.');if(!positive(s.loanGrowth)||!positive(s.depositGrowth))reasons.push('Comparable lending and deposit growth not established.');}
 else if(c==='operating'){if(!positive(s.roe)||s.roe<10||!positive(s.quarterRevenueGrowth)||!positive(s.quarterProfitGrowth)||!finite(v.ttmCashConversion)||v.ttmCashConversion<80||!finite(v.shareGrowth)||Math.abs(v.shareGrowth)>10)reasons.push('Operating quality, cash conversion, growth or share-count screen not passed.');}
 else if(c==='cyclical'){const m=v.cyclicalMetrics;if(!m?.shareSafe||!finite(m.netDebtToNormalizedEbitda)||m.netDebtToNormalizedEbitda>3||!positive(m.trailingFreeCashFlowPerShare)||!positive(m.medianMargin))reasons.push('Mid-cycle leverage, cash flow or share-count screen not passed.');}
 else reasons.push('Sector valuation is not supported for allocation research.');return reasons;
}

export type Assessment={business:'POSITIVE'|'MIXED'|'RISK_REVIEW'|'EVIDENCE_NEEDED';fresh:'RESEARCH_CANDIDATE'|'WATCH_ENTRY'|'WAIT_PRICE'|'WATCH_PEERS'|'RISK_REVIEW'|'VALUE_REVIEW'|'VALUATION_NEEDED'|'QUOTE_NEEDED'|'EVIDENCE_NEEDED';existing:'CONTINUE_MONITORING'|'REVIEW_VALUATION'|'REASSESS_RISK'|'EVIDENCE_NEEDED';reasons:string[]};
export function financialEvidence(r:DiscoveryReport,now:number){const s=r.secondaryScreen;return r.researchVersion===9&&fresh(r.asOf,now,7*DAY)&&['SECONDARY_DATA_AVAILABLE','PARTIALLY_VERIFIED'].includes(r.researchStatus??'')&&!!s?.sector&&!s.stale&&!s.conflict&&fresh(s.periodEnd,now,200*DAY)&&r.secondary?.status==='retrieved'&&fresh(r.secondary.successAt,now,7*DAY)&&!!r.isin&&/^INE[A-Z0-9]{9}$/.test(r.isin);}
export function assessResearch(r:DiscoveryReport,now=Date.now()):Assessment{
 const result:Assessment={business:'EVIDENCE_NEEDED',fresh:'EVIDENCE_NEEDED',existing:'EVIDENCE_NEEDED',reasons:[]};
 if(!financialEvidence(r,now)){result.reasons.push('Current consistent financial evidence and instrument identity required.');return result;}
 const s=r.secondaryScreen!,v=s.sector!,c=v.classification;
 const risks:string[]=[];const positives:string[]=[];
 if(finite(s.quarterProfitGrowth)){if(s.quarterProfitGrowth< -20)risks.push('Reported quarterly profit declined materially year on year.');else if(s.quarterProfitGrowth>0)positives.push('Reported quarterly profit grew year on year.');}
 if(finite(s.roe)&&s.roe>=10)positives.push('Reported trailing ROE is at least 10%.');
 if(finite(s.quarterRevenueGrowth)&&s.quarterRevenueGrowth>20)positives.push('Reported quarterly revenue grew more than 20% year on year.');
 if(finite(s.eps)&&s.eps<0)risks.push('Trailing normalized earnings per share are negative.');
 if(c==='turnaround')risks.push('Recent loss/recovery history requires a sustainable cash-flow review.');
 if(!['bank','financial'].includes(c??'')){
  if(finite(v.ttmCashConversion)&&v.ttmCashConversion<70)risks.push('Trailing cash conversion below 70%.');
  if(finite(v.shareGrowth)&&Math.abs(v.shareGrowth)>10)risks.push('Material share-count change requires reconciliation.');
  if(finite(v.debtChange)&&v.debtChange>50)risks.push('Reported debt increased more than 50% year on year.');
  if(finite(v.operatingMargin)&&v.operatingMargin<0)risks.push('Reported operating margin is negative.');
 }
 if(finite(v.cyclicalMetrics?.netDebtToNormalizedEbitda)&&v.cyclicalMetrics!.netDebtToNormalizedEbitda!>3)risks.push('Mid-cycle net debt/EBITDA exceeds 3x.');
 result.business=risks.length?'RISK_REVIEW':positives.length>=2?'POSITIVE':'MIXED';
 result.existing=risks.length?'REASSESS_RISK':'CONTINUE_MONITORING';result.reasons.push(...risks,...positives);
 const gates=riskGates(r);const price=brokerPrice(r,now),valuation=r.intrinsic;
 if(risks.length){result.fresh='RISK_REVIEW';return result;}
 if(price===null){result.fresh='QUOTE_NEEDED';result.reasons.push('Fresh broker quote needed; any provider price is reference only.');return result;}
 if(!positive(valuation?.base)||!positive(valuation?.entry)||valuation.entry>=valuation.base||valuation.metric?.periodEnd!==s.periodEnd){result.fresh='VALUATION_NEEDED';if(c==='financial'&&positive(s.eps)&&price/s.eps<10&&positive(s.priceToBook)&&s.priceToBook<1&&finite(s.roe)&&s.roe>=10){result.fresh='VALUE_REVIEW';result.reasons.push('Low reported earnings and tangible-book multiples with positive ROE warrant financial-company valuation research. Asset quality, funding and regulatory capital remain unverified.');}result.reasons.push('Supported current-period valuation unavailable; fundamentals remain usable.');return result;}
 if(price>valuation.base){result.fresh='WAIT_PRICE';result.existing='REVIEW_VALUATION';result.reasons.push('Broker price exceeds the provisional base scenario.');return result;}
 if(price>valuation.entry){result.fresh='WATCH_ENTRY';result.reasons.push('Below base scenario, but above the required entry discount.');return result;}
 if(gates.length){result.fresh='WATCH_ENTRY';result.reasons.push(...gates);return result;}
 result.fresh='RESEARCH_CANDIDATE';result.reasons.push('Price passes the illustrative entry ceiling and preliminary sector quality gates; independent evidence and valuation calibration remain pending.');return result;
}

/** Same preliminary quality gates as the live screen, independent of the entry discount. */
export function validationQuality(r:DiscoveryReport,now=Date.now()){
 return financialEvidence(r,now)&&assessResearch(r,now).business!=='RISK_REVIEW'&&riskGates(r).length===0;
}

export function discoveryScreen(reports:DiscoveryReport[],universe:string[],portfolio:AllocationPortfolio|null,now=Date.now()){
 const eligible=new Set([...universe,...(portfolio?.holdings??[]).map(h=>h.symbol)]),held=new Set(portfolio?.holdings.map(h=>h.symbol)??[]);
 const latest=new Map<string,DiscoveryReport>();for(const r of reports){if(!eligible.has(r.symbol))continue;const old=latest.get(r.symbol);if(!old||Date.parse(r.asOf)>Date.parse(old.asOf))latest.set(r.symbol,r);}
 const rows:DiscoveryRow[]=[];
 for(const r of latest.values()){
  const s=r.secondaryScreen,classification=s?.sector?.classification??r.classification??'unknown',industry=industryKey(r.industry),price=brokerPrice(r,now),reasons:string[]=[];
  if(r.researchVersion!==9||!fresh(r.asOf,now,7*DAY))reasons.push('Current financial review required.');
  if(!['SECONDARY_DATA_AVAILABLE','PARTIALLY_VERIFIED'].includes(r.researchStatus??'')||s?.stale||s?.conflict||!s?.sector||!fresh(s.periodEnd,now,200*DAY)||r.secondary?.status!=='retrieved'||!fresh(r.secondary.successAt,now,7*DAY))reasons.push('Fresh, consistent secondary financial statements required.');
  if(!r.isin||!/^INE[A-Z0-9]{9}$/.test(r.isin))reasons.push('Refresh to establish report instrument identity.');
  if(held.has(r.symbol)&&!portfolio?.holdings.some(h=>h.symbol===r.symbol&&h.isin===r.isin))reasons.push('Holding identity mismatch.');
  if(!industry)reasons.push('Industry not established.');
  const valuation=r.intrinsic,base=positive(valuation?.base)?valuation.base:null,entry=positive(valuation?.entry)&&base!==null&&valuation.entry<base?valuation.entry:null;
  if(base===null||entry===null||valuation?.metric?.periodEnd!==s?.periodEnd)reasons.push('Supported current-period valuation scenario unavailable.');
  if(price===null)reasons.push('Fresh broker price required.');
  if(s?.sector)reasons.push(...riskGates(r));
  const metrics=quality(r);if(metrics.length!==3)reasons.push('Comparable quality metrics incomplete.');
  const decision=held.has(r.symbol)&&!portfolio?.holdings.some(h=>h.symbol===r.symbol&&h.isin===r.isin)?{business:'EVIDENCE_NEEDED',fresh:'EVIDENCE_NEEDED',existing:'EVIDENCE_NEEDED',reasons:['Holding identity mismatch.']} as Assessment:assessResearch(r,now);const referencePrice=positive(s?.providerPrice)?s.providerPrice:null;
  const ref=r.referenceScenario;const referenceBase=price===null&&financialEvidence(r,now)&&ref?.metric?.periodEnd===s?.periodEnd&&positive(ref?.base)?ref.base:null;
  rows.push({decision,allocationEligible:false,referencePrice,referenceBase,referenceEntry:referenceBase!==null&&positive(ref?.entry)&&ref.entry<referenceBase?ref.entry:null,pe:positive(s?.eps)&&positive(price??referencePrice)?(price??referencePrice)!/s.eps:null,referencePriceDate:s?.providerPriceDate??null,symbol:r.symbol,isin:r.isin??null,companyName:r.companyName??r.symbol,industry:r.industry??'Unknown',classification,asOf:r.asOf,held:held.has(r.symbol),price,priceRetrievedAt:brokerQuoteTimestamp(r,now),base,entry,margin:price!==null&&base!==null?(1-price/base)*100:null,qualityScore:null,peerCount:0,providerPeers:financialEvidence(r,now)&&s?.intelligence?.peer?{count:s.intelligence.peer.count,medianPe:s.intelligence.peer.medianPe,medianPb:s.intelligence.peer.medianPb,medianRoe:s.intelligence.peer.medianRoe,peDiscount:s.intelligence.peer.peDiscount,roePercentile:s.intelligence.peer.roePercentile}:undefined,metrics,status:reasons.length?'BLOCKED':'WATCH',reasons});
 }
 // Compare within the same reported industry and model only. Include fresh quality data even if price screen fails.
 const peerRows=rows.filter(r=>{const p=latest.get(r.symbol)!;return p.researchVersion===9&&r.metrics.length===3&&!!industryKey(p.industry)&&!!p.isin&&/^INE[A-Z0-9]{9}$/.test(p.isin)&&['SECONDARY_DATA_AVAILABLE','PARTIALLY_VERIFIED'].includes(p.researchStatus??'')&&fresh(p.asOf,now,7*DAY)&&fresh(p.secondaryScreen?.periodEnd,now,200*DAY)&&p.secondary?.status==='retrieved'&&fresh(p.secondary.successAt,now,7*DAY)&&!p.secondaryScreen?.conflict&&!p.secondaryScreen?.stale;});
 for(const r of rows){const group=peerRows.filter(p=>p.classification===r.classification&&industryKey(p.industry)===industryKey(r.industry));r.peerCount=group.length;if(group.length>=3&&group.includes(r)){r.qualityScore=Math.round(r.metrics.reduce((sum,m,i)=>{const others=group.filter(p=>p!==r);return sum+100*others.reduce((n,p)=>n+(p.metrics[i].value<m.value?1:p.metrics[i].value===m.value?0.5:0),0)/others.length;},0)/r.metrics.length);}
  if(r.status==='BLOCKED')continue;
  if(r.qualityScore===null)r.reasons.push('Peer ranking pending (at least three comparable companies); allocation remains locked.');else if(r.qualityScore<50){r.reasons.push('Below midpoint of researched industry quality cohort.');if(r.decision.fresh==='RESEARCH_CANDIDATE'){r.decision.fresh='WATCH_PEERS';r.decision.reasons.push('Below midpoint of researched industry quality cohort.');}}
  if(r.price!==null&&r.entry!==null&&r.price>r.entry)r.reasons.push('Price exceeds illustrative accumulation ceiling.');
  if(r.decision.fresh==='RESEARCH_CANDIDATE'&&(r.qualityScore===null||r.qualityScore>=50))r.status='SHORTLIST';
  r.allocationEligible=r.status==='SHORTLIST'&&r.qualityScore!==null&&r.qualityScore>=50;
 }
 rows.sort((a,b)=>({SHORTLIST:0,WATCH:1,BLOCKED:2}[a.status]-{SHORTLIST:0,WATCH:1,BLOCKED:2}[b.status])||(b.qualityScore??-1)-(a.qualityScore??-1)||(b.providerPeers?.roePercentile??-1)-(a.providerPeers?.roePercentile??-1)||(b.margin??-Infinity)-(a.margin??-Infinity)||a.symbol.localeCompare(b.symbol));
 const nonheld=universe.filter(s=>!held.has(s));const reviewed=nonheld.filter(s=>latest.has(s)).length;const recent=nonheld.filter(s=>{const r=latest.get(s);return r?.researchVersion===9&&fresh(r.asOf,now,7*DAY);}).length;
 return {rows,coverage:{universe:nonheld.length,reviewed,recent,priced:rows.filter(r=>!r.held&&r.price!==null).length,ranked:rows.filter(r=>!r.held&&r.qualityScore!==null).length,shortlisted:rows.filter(r=>!r.held&&r.status==='SHORTLIST').length},method:'Research candidates use absolute sector and entry-price gates. Provider peer multiples are preliminary context only. Researched relative percentile requires three comparable companies and remains required for allocation. No primary-source or governance approval implied.'};
}
export function allocationScenario(rows:DiscoveryRow[],portfolio:AllocationPortfolio|null,budget:number,now=Date.now()){
 const result:{budget:number;allocated:number;unallocated:number;lines:{symbol:string;held:boolean;shares:number;price:number;amount:number;postWeight:number;industry:string}[];reasons:string[];policy:string}={budget,allocated:0,unallocated:budget,lines:[],reasons:[],policy:'Hypothetical research scenario only. Up to five shortlisted companies, equal initial slices, 10% stock / 30% reported-industry cap against portfolio plus planned capital; unknown industry exposure reserved against every industry. Unallocated cash retained. No purchase approval or orders.'};
 if(!portfolio||!fresh(portfolio.asOf,now,DAY)||!finite(portfolio.totals.value)||portfolio.totals.value<0||new Set(portfolio.holdings.map(h=>h.symbol)).size!==portfolio.holdings.length||portfolio.holdings.some(h=>!finite(h.value)||h.value<0||!/^INE[A-Z0-9]{9}$/.test(h.isin))||Math.abs(portfolio.holdings.reduce((s,h)=>s+(h.value??0),0)-portfolio.totals.value)>.02){result.reasons.push('Sync a complete, current broker portfolio before simulating new capital.');return result;}
 const total=portfolio.totals.value+budget,byIndustry=new Map<string,number>();let unknown=0;
 for(const h of portfolio.holdings){const r=rows.find(r=>r.symbol===h.symbol&&r.isin===h.isin&&fresh(r.asOf,now,7*DAY));const industry=r&&industryKey(r.industry)!=='unknown'?industryKey(r.industry):'';if(industry)byIndustry.set(industry,(byIndustry.get(industry)??0)+h.value!);else unknown+=h.value!;}
 const candidates=rows.filter(r=>r.status==='SHORTLIST'&&r.allocationEligible&&positive(r.price)&&positive(r.entry)&&r.price<=r.entry&&fresh(r.asOf,now,DAY)&&!!r.isin&&!!industryKey(r.industry)&&industryKey(r.industry)!=='unknown').slice(0,5);
 if(!candidates.length){result.reasons.push('No company passes both the research shortlist and allocation peer-quality gates. Keep the scenario unallocated.');return result;}
 const slice=budget/candidates.length;
 for(const r of candidates){const p=r.price!,h=portfolio.holdings.find(h=>h.symbol===r.symbol),value=h?.value??0,industry=industryKey(r.industry);if(h&&h.isin!==r.isin)continue;const industryValue=byIndustry.get(industry)??0;
  const cap=Math.min(slice,budget-result.allocated,total*.10-value,total*.30-industryValue-unknown);const shares=Math.floor(Math.max(0,cap)/p);if(shares<1){result.reasons.push(`${r.symbol}: allocation cap or whole-share budget prevents a hypothetical purchase.`);continue;}const amount=shares*p;if(amount>cap+1e-8)continue;result.allocated+=amount;byIndustry.set(industry,industryValue+amount);result.lines.push({symbol:r.symbol,held:!!h,shares,price:p,amount,postWeight:(value+amount)/total*100,industry:r.industry});
 }
 result.allocated=Math.round(result.allocated*100)/100;result.unallocated=Math.round((budget-result.allocated)*100)/100;if(unknown>0)result.reasons.push('Unclassified existing exposure reserves industry headroom. Research those holdings to improve coverage.');return result;
}
export function monitoring(reports:DiscoveryReport[],portfolio:AllocationPortfolio|null,now=Date.now()){
 const out:{symbol:string;reason:string}[]=[];for(const h of portfolio?.holdings??[]){const r=reports.find(x=>x.symbol===h.symbol&&x.isin===h.isin&&x.researchVersion===9&&fresh(x.asOf,now,7*DAY));const w=portfolio&&fresh(portfolio.asOf,now,DAY)&&positive(portfolio.totals.value)&&finite(h.value)?h.value/portfolio!.totals.value!*100:null;if(w!==null&&w>10)out.push({symbol:h.symbol,reason:`${w.toFixed(1)}% concentration; review new-capital exposure.`});if(!r||!['SECONDARY_DATA_AVAILABLE','PARTIALLY_VERIFIED'].includes(r.researchStatus??'')||r.secondaryScreen?.stale||r.secondaryScreen?.conflict||!fresh(r.secondaryScreen?.periodEnd,now,200*DAY)||r.secondary?.status!=='retrieved'||!fresh(r.secondary.successAt,now,7*DAY)){out.push({symbol:h.symbol,reason:'Current consistent financial review needed; no deterioration inferred.'});continue;}const s=r.secondaryScreen; if(finite(s?.quarterProfitGrowth)&&s.quarterProfitGrowth< -20)out.push({symbol:h.symbol,reason:`Quarterly reported profit declined ${Math.abs(s.quarterProfitGrowth).toFixed(1)}% YoY; investigate drivers.`});if(finite(s?.sector?.ttmCashConversion)&&!['bank','financial'].includes(s?.sector?.classification??'')&&s!.sector!.ttmCashConversion!<70)out.push({symbol:h.symbol,reason:'Trailing operating cash conversion below 70%; investigate cash quality.'});if(finite(s?.sector?.shareGrowth)&&s!.sector!.shareGrowth!>10)out.push({symbol:h.symbol,reason:'Reported share count increased over 10% YoY; reconcile dilution or corporate actions.'});if(finite(s?.sector?.cyclicalMetrics?.netDebtToNormalizedEbitda)&&s!.sector!.cyclicalMetrics!.netDebtToNormalizedEbitda!>3)out.push({symbol:h.symbol,reason:'Net debt above 3x normalized EBITDA; investigate refinancing.'});}
 return out;
}
