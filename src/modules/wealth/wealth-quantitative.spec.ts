import {calculateValuation,resolveVerdict,parseIndexConstituents} from './wealth-quantitative';
const url='https://example.com/filing';
const date='2026-12-07T10:00:00Z';
const metric=(value:number)=>({value,periodEnd:'2026-09-30',sourceUrl:url});
const evidence={ttmEps:metric(100),roe:metric(20),epsGrowth:metric(15)};
describe('Wealth quantitative screening',()=>{
 it('computes earnings yield and explicit scenario values',()=>{const v=calculateValuation(evidence,1000,date,[url]);expect(v).toMatchObject({pe:10,earningsYield:10,conservative:1250,score:100,passes:true});expect(v?.entry).toBeCloseTo(1333.33,1);});
 it('never ranks missing or ungrounded earnings',()=>{expect(calculateValuation({...evidence,ttmEps:null},1000,date,[url])).toBeNull();expect(calculateValuation(evidence,1000,date,[])).toBeNull();expect(calculateValuation(evidence,null,date,[url])).toBeNull();});
 it('rejects future and stale financials',()=>{expect(calculateValuation({...evidence,ttmEps:{...metric(100),periodEnd:'2027-01-01'}},1000,date,[url])).toBeNull();expect(calculateValuation({...evidence,ttmEps:{...metric(100),periodEnd:'2024-01-01'}},1000,date,[url])).toBeNull();});
 it('requires quality metrics for rank and prevents expensive entry',()=>{expect(calculateValuation({...evidence,roe:null},1000,date,[url])?.score).toBeNull();expect(calculateValuation(evidence,5000,date,[url])?.passes).toBe(false);});
 it('separates provider failure from business evidence and prevents unsupported buys',()=>{expect(resolveVerdict(false,'WAIT','WAIT',null)).toBe('RESEARCH_UNAVAILABLE');expect(resolveVerdict(true,'RESEARCH_CANDIDATE','RESEARCH_CANDIDATE',null)).toBe('WAIT');expect(resolveVerdict(true,'RESEARCH_CANDIDATE','AVOID',null)).toBe('AVOID');expect(resolveVerdict(true,'RESEARCH_CANDIDATE','RESEARCH_CANDIDATE',calculateValuation(evidence,1000,date,[url]))).toBe('RESEARCH_CANDIDATE');});
 it('reads verified index identity columns and rejects malformed data',()=>{expect(parseIndexConstituents('Company Name,Industry,Symbol,Series,ISIN Code\n"Example, Ltd",IT,INFY,EQ,INE009A01021')).toEqual([{symbol:'INFY',isin:'INE009A01021'}]);expect(()=>parseIndexConstituents('wrong,header')).toThrow();});
});

import { intrinsicScenario } from './wealth-quantitative';
describe('Intrinsic scenario safeguards',()=>{
 const url='https://example.com/filing';
 const metric={value:10,periodEnd:'2026-03-31',sourceUrl:url};
 const inputs={ttmEps:metric,roe:{...metric,value:15},epsGrowth:metric,fcfePerShare:metric,bookPerShare:{...metric,value:100},classification:'operating'};
 it('calculates an equity cash flow scenario',()=>expect(intrinsicScenario(inputs,80,'2026-12-07',[url])?.base).toBeCloseTo(103));
 it('withholds unsupported or turnaround valuations',()=>{expect(intrinsicScenario(inputs,80,'2026-12-07',[])).toBeNull();expect(intrinsicScenario({...inputs,classification:'turnaround'},80,'2026-12-07',[url])).toBeNull();});
 it('uses a book value model for financial firms',()=>expect(intrinsicScenario({...inputs,classification:'financial'},80,'2026-12-07',[url])?.base).toBeCloseTo(120));
});
