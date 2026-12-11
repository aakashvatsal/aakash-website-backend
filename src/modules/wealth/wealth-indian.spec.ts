import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeIndian, indianScreen } from './wealth-indian';
const fixture=()=>JSON.parse(readFileSync(join(__dirname,'fixtures','idbi-indianapi.json'),'utf8'));
const instrument={symbol:'IDBI',isin:'INE008A01015'}, asOf='2026-12-07T10:00:00Z', source='https://stock.indianapi.in/stock?name=IDBI';
describe('IndianAPI real response adapter',()=>{
 it('deduplicates two identical financial arrays and recognizes dates and per-share inputs',()=>{
 const d=normalizeIndian(fixture(),instrument,asOf,source);const s=indianScreen(d,76.02,asOf);
 expect(d.periods.length).toBe(18);expect(s.annualCount).toBe(7);expect(s.quarterCount).toBe(11);expect(s.eps).toBeCloseTo(7.73);expect(s.pe).toBeCloseTo(9.8344);expect(s.roe).toBeCloseTo(11.88056);expect(s.book).toBe(67.42);expect(s.priceToBook).toBeCloseTo(1.12756);expect(s.annualProfitGrowth).toBeCloseTo(20.6966,1);expect(s.quarterProfitGrowth).toBeCloseTo(-31.4322,1);expect(s.quarterNiiGrowth).toBeCloseTo(28.704,1);expect(s.scenario?.base).toBeCloseTo(59.0335,1);expect(d.warnings.some(w=>w.includes('StatementDate'))).toBe(true);
 });
 it('rejects the wrong security',()=>{expect(()=>normalizeIndian(fixture(),{...instrument,isin:'INE123456789'},asOf,source)).toThrow('mismatch');});
 it('withholds scenario when repeated sections disagree',()=>{const raw=fixture();raw.stockFinancialData[7].stockFinancialMap.INC.find((r:{key:string})=>r.key==='IncomeAvailabletoComInclExtraOrd').value='1';const d=normalizeIndian(raw,instrument,asOf,source);expect(d.conflict).toBe(true);expect(indianScreen(d,76.02,asOf).scenario).toBeNull();});
 it('does not calculate a valuation without a valid broker quote',()=>{const d=normalizeIndian(fixture(),instrument,asOf,source);expect(indianScreen(d,null,asOf).scenario).toBeNull();});
 it('rejects future periods and does not value incomplete quarter sequences',()=>{const raw=fixture();raw.financials=raw.financials.filter((p:{EndDate:string;Type:string})=>!(p.EndDate==='2026-06-30'&&p.Type==='Interim'));raw.stockFinancialData=raw.financials;const d=normalizeIndian(raw,instrument,asOf,source);expect(indianScreen(d,76.02,asOf).scenario).toBeNull();});
});

describe('Operating and turnaround fixtures from supplied provider responses',()=>{
 const load=(name:string)=>JSON.parse(readFileSync(join(__dirname,'fixtures',`${name}-indianapi.json`),'utf8'));
 const normalize=(raw:any)=>normalizeIndian(raw,{symbol:raw.companyProfile.exchangeCodeNse,isin:raw.companyProfile.isInId},asOf,source);
 it('computes Infosys trailing cash without summing cumulative quarters',()=>{
  const s=indianScreen(normalize(load('infy')),1221.90,asOf);
  expect(s.sector.classification).toBe('operating');expect(s.eps).toBeCloseTo(78.27);expect(s.sector.ttmFreePerShare).toBeCloseTo(79,1);expect(s.sector.ttmEquityPerShare).toBeCloseTo(68.9438,3);expect(s.scenario?.base).toBeCloseTo(798.37,1);expect(s.scenario?.entry).toBeCloseTo(598.78,1);
 });
 it('classifies PC Jeweller using losses and cash conversion rather than industry name',()=>{
  const s=indianScreen(normalize(load('pcjeweller')),15.63,asOf);
  expect(s.sector.classification).toBe('turnaround');expect(s.sector.shareGrowth).toBeCloseTo(33.8638,2);expect(s.sector.inventoryPct).toBeCloseTo(77.9334,2);expect(s.sector.cashConversion).toBeCloseTo(-10.84175,2);expect(s.sector.ttmCashConversion).toBeCloseTo(15.78466,2);expect(s.scenario).toBeNull();expect(s.eps).toBeNull();
 });
 it('withholds cash-flow valuation for mismatched YTD periods, missing prices and conflicts',()=>{
  const raw=load('infy');const p=raw.financials.find((x:any)=>x.EndDate==='2025-09-30');p.stockFinancialMap.CAS.find((x:any)=>x.key==='periodLength').value='3';raw.stockFinancialData=raw.financials;
  expect(indianScreen(normalize(raw),1221.9,asOf).scenario).toBeNull();
  expect(indianScreen(normalize(load('infy')),null,asOf).scenario).toBeNull();
  const conflict=load('infy');conflict.stockFinancialData[0].stockFinancialMap.CAS.find((x:any)=>x.key==='CapitalExpenditures').value='-999';expect(indianScreen(normalize(conflict),1221.9,asOf).scenario).toBeNull();
 });
 it('never treats a cyclical or non-bank financial company as a stable operating DCF',()=>{
  for(const industry of ['Iron & Steel','Consumer Finance']){const raw=load('infy');raw.industry=industry;expect(indianScreen(normalize(raw),1221.9,asOf).scenario).toBeNull();}
 });
});

 describe('Cyclical company model from actual Tata Steel response',()=>{
 const load=()=>JSON.parse(readFileSync(join(__dirname,'fixtures','tatasteel-indianapi.json'),'utf8'));
 const screen=(raw:any,price:number|null=162.5,when=asOf)=>indianScreen(normalizeIndian(raw,{symbol:'TATASTEEL',isin:'INE081A01020'},when,source),price,when);
 it('uses seven annual EBITDA margins and subtracts net debt plus minority claims',()=>{
 const s=screen(load());expect(s.sector.classification).toBe('cyclical');expect(s.annualCount).toBe(8);expect(s.quarterCount).toBe(12);expect(s.sector.cyclicalMetrics?.medianMargin).toBeCloseTo(13.990932,5);expect(s.sector.cyclicalMetrics?.netDebtToNormalizedEbitda).toBeCloseTo(2.60758,4);expect(s.scenario?.base).toBeCloseTo(119.79024,3);expect(s.scenario?.entry).toBeCloseTo(83.853166,3);expect(s.sector.cyclicalMetrics?.trailingFreeCashFlowPerShare).toBeCloseTo(12.62974,2);
 });
 it('withholds scenario if historical year is missing, debt or minority is absent, or current quote missing',()=>{
 const raw=load();raw.financials=raw.financials.filter((p:any)=>p.EndDate!=='2024-03-31'||p.Type!=='Annual');raw.stockFinancialData=raw.financials;expect(screen(raw).scenario).toBeNull();
 for(const key of ['TotalDebt','MinorityInterest']){const r=load();const q=r.financials.find((p:any)=>p.EndDate==='2026-09-30');q.stockFinancialMap.BAL=q.stockFinancialMap.BAL.filter((m:any)=>m.key!==key);r.stockFinancialData=r.financials;expect(screen(r).scenario).toBeNull();}
 expect(screen(load(),null).scenario).toBeNull();expect(screen(load(),162.5,'2027-06-01T00:00:00Z').scenario).toBeNull();
 });
 it('withholds valuation when current shares do not reconcile or source copies conflict',()=>{
 const raw=load();const q=raw.financials.find((p:any)=>p.EndDate==='2026-09-30');q.stockFinancialMap.BAL.find((m:any)=>m.key==='TotalCommonSharesOutstanding').value='2000';raw.stockFinancialData=raw.financials;expect(screen(raw).scenario).toBeNull();
 const conflict=load();conflict.stockFinancialData[0].stockFinancialMap.INC.find((m:any)=>m.key==='Depreciation/Amortization').value='1';expect(screen(conflict).scenario).toBeNull();
 });
 });
