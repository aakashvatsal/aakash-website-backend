export type Metric = {value:number;periodEnd:string;sourceUrl:string}|null;
export type ValuationEvidence = {ttmEps:Metric;roe:Metric;epsGrowth:Metric;fcfePerShare?:Metric;bookPerShare?:Metric;classification?:string};
const metricSchema={anyOf:[{type:'null'},{type:'object',additionalProperties:false,properties:{value:{type:'number'},periodEnd:{type:'string'},sourceUrl:{type:'string'}},required:['value','periodEnd','sourceUrl']}]};
export const valuationEvidenceSchema={type:'object',additionalProperties:false,properties:{ttmEps:metricSchema,roe:metricSchema,epsGrowth:metricSchema,fcfePerShare:metricSchema,bookPerShare:metricSchema,classification:{type:'string',enum:['operating','financial','turnaround','unknown']}},required:['ttmEps','roe','epsGrowth','fcfePerShare','bookPerShare','classification']};
export function calculateValuation(e:ValuationEvidence,price:number|null,asOf:string,citations:string[]) {
  const now=Date.parse(asOf);
  const valid=(m:Metric,days:number)=>m&&Number.isFinite(m.value)&&/^\d{4}-\d{2}-\d{2}$/.test(m.periodEnd)&&Number.isFinite(Date.parse(m.periodEnd))&&Date.parse(m.periodEnd)<=now&&now-Date.parse(m.periodEnd)<=days*86400000&&citations.includes(m.sourceUrl)?m:null;
  const eps=valid(e.ttmEps,200),roe=valid(e.roe,550),growth=valid(e.epsGrowth,550);
  if(!eps||eps.value<=0||price===null||!Number.isFinite(price)||price<=0) return null;
  const yieldPct=eps.value/price*100;
  // Explicit conservative earnings-yield sensitivity, not intrinsic value. No extrapolated growth.
  const conservative=eps.value/.08,base=eps.value/.06,optimistic=eps.value/.04;
  const entry=base*.8;
  const clamp=(v:number)=>Math.max(0,Math.min(1,v));
  const score=roe&&growth?Math.round(40*clamp(yieldPct/8)+30*clamp(roe.value/20)+30*clamp(growth.value/15)):null;
  return {method:'Earnings-yield sensitivity (8% / 6% / 4%); 20% discount to base scenario',eps,roe,growth,price,pe:price/eps.value,earningsYield:yieldPct,conservative,base,optimistic,entry,score,passes:score!==null&&score>=65&&price<=entry&&roe!.value>0&&growth!.value>=0};
}
export function resolveVerdict(web:boolean,draft:string,audit:string,valuation:ReturnType<typeof calculateValuation>) {
  if(!web) return 'RESEARCH_UNAVAILABLE';
  if(draft==='INSUFFICIENT_DATA'||audit==='INSUFFICIENT_DATA')return 'INSUFFICIENT_DATA';
  if(draft==='AVOID'||audit==='AVOID')return 'AVOID';
  if(draft==='RESEARCH_CANDIDATE'&&audit==='RESEARCH_CANDIDATE'&&valuation?.passes)return 'RESEARCH_CANDIDATE';
  return 'WAIT';
}
export function parseIndexConstituents(csv:string) {
  const split=(line:string)=>(line.match(/(?:^|,)(?:"(?:[^"]|"")*"|[^,]*)/g)??[]).map((v,i)=>(i?v.slice(1):v).replace(/^"|"$/g,'').trim());
  const rows=csv.replace(/^\uFEFF/,'').split(/\r?\n/); const header=split(rows.shift()??'').map(x=>x.toLowerCase());
  const s=header.indexOf('symbol'),i=header.indexOf('isin code'); if(s<0||i<0)throw new Error('Unexpected index CSV');
  return rows.flatMap(row=>{const c=split(row);return /^[A-Z0-9&.-]+$/.test(c[s]??'')&&/^INE[A-Z0-9]{9}$/.test(c[i]??'')?[{symbol:c[s],isin:c[i]}]:[];});
}

// Explicit scenario assumptions, not observed forecasts. Financial firms use residual income;
// stable operating firms use equity cash flow. Turnarounds remain unvalued by these models.
export function intrinsicScenario(e:ValuationEvidence,price:number|null,asOf:string,citations:string[]) {
 const valid=(m:Metric|undefined)=>m&&Number.isFinite(m.value)&&m.value>0&&/^\d{4}-\d{2}-\d{2}$/.test(m.periodEnd)&&Date.parse(m.periodEnd)<=Date.parse(asOf)&&Date.parse(asOf)-Date.parse(m.periodEnd)<=550*86400000&&citations.includes(m.sourceUrl)?m:null;
 const metric=e.classification==='operating'?valid(e.fcfePerShare):e.classification==='financial'?valid(e.bookPerShare):null;
 const roe=valid(e.roe);
 if(!metric||price===null||!Number.isFinite(price)||price<=0||(e.classification==='financial'&&!roe))return null;
 const value=(discount:number,growth:number)=>e.classification==='financial'?metric.value*(roe!.value/100-growth)/(discount-growth):metric.value*(1+growth)/(discount-growth);
 const conservative=value(.15,.02),base=value(.13,.03),optimistic=value(.11,.04);
 if(![conservative,base,optimistic].every(x=>Number.isFinite(x)&&x>0))return null;
 return {method:e.classification==='financial'?'Constant-growth residual income sensitivity':'Constant-growth FCFE sensitivity',conservative,base,optimistic,marginOfSafety:(base-price)/base*100,entry:base*.75,metric,assumptions:'Required equity returns 15/13/11%; perpetual growth 2/3/4%; 25% discount to base. Not calibrated forecasts.'};
}
