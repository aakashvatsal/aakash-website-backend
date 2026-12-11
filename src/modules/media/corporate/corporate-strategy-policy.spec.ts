import { periodWindow, goalInput, competitorInput, experimentInput, experimentResult } from './corporate-strategy-policy';
describe('corporate strategy',()=>{
 it('uses Monday and exclusive IST week boundaries',()=>expect(periodWindow('week','2026-12-09')).toMatchObject({start:'2026-12-07',endExclusive:'2026-12-14',from:'2026-12-06T18:30:00.000Z',until:'2026-12-13T18:30:00.000Z'}));
 it('handles quarter rollover',()=>expect(periodWindow('quarter','2026-12-31')).toMatchObject({start:'2026-10-01',endExclusive:'2027-01-01'}));
 it('handles leap month',()=>expect(periodWindow('month','2028-02-29').endExclusive).toBe('2028-03-01'));
 it('rejects invalid dates and periods',()=>{expect(()=>periodWindow('week','2026-02-30')).toThrow();expect(()=>periodWindow('year','2026-01-01')).toThrow();});
 it('preserves zero targets and rejects negative or empty targets',()=>{const goal={period:'month',anchor:'2026-12-09',objective:'Grow',targets:{leads:0}};expect(goalInput(goal).targets).toEqual({leads:0});expect(()=>goalInput({...goal,targets:{leads:-1}})).toThrow();expect(()=>goalInput({...goal,targets:{}})).toThrow();expect(()=>goalInput({...goal,period:'week'})).toThrow();});
 it('requires dated HTTPS evidence',()=>{const data={name:'Competitor',observation:'Observed',source:'https://example.com',observedOn:'2026-12-09',implication:'Test'};expect(competitorInput(data).source).toBe('https://example.com/');expect(()=>competitorInput({...data,source:'javascript:alert(1)'})).toThrow();});
 it('validates experiment dates',()=>{const v={name:'Test',hypothesis:'Hypothesis',channel:'email',variantA:'A',variantB:'B',metric:'click',start:'2026-12-09',end:'2026-12-10'};expect(experimentInput(v).metric).toBe('click');expect(()=>experimentInput({...v,end:'2026-12-08'})).toThrow();});
 it('reports descriptive rates and rejects invalid denominators',()=>{const v={a:0,b:3,na:10,nb:20,evidence:'Export',decision:'Inconclusive'};expect(experimentResult(v)).toMatchObject({rateA:0,rateB:.15});expect(()=>experimentResult({...v,na:0})).toThrow();expect(()=>experimentResult({...v,b:21})).toThrow();});
});
