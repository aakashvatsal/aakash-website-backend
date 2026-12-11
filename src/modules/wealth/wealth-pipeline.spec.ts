import { WealthService } from './wealth.service';
import * as filings from './wealth-filings';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const instrument={symbol:'TATASTEEL',isin:'INE081A01020',name:'Tata Steel Limited'};
const source='https://nsearchives.nseindia.com/corporate/ixbrl/test.html';
const sample:filings.Filing={sourceUrl:source,symbol:instrument.symbol,isin:instrument.isin,periodStart:'2026-07-01',periodEnd:'2026-09-30',approvedOn:'2026-11-07',retrievedAt:'2026-12-07T00:00:00Z',audited:false,unit:'INR',revenue:654362400000,profit:36995900000,ownerProfit:null,financeCost:null,depreciation:null,eps:2.94,debtEquity:null,interestCoverage:null,faceValue:1,auditRemark:null,paidUpCapital:12474300000,profitBeforeExceptionalTax:null,cash:null,currentDebt:null,longDebt:null,ownerEquity:null,operatingCashFlow:null,ppeCapex:null,cashFlowPeriodStart:null,cashFlowPeriodEnd:null};
function setup(initial:Record<string,unknown>={},selected=instrument,settings:Record<string,string>={}){
 const values=new Map(Object.entries(initial));
 const updateOne=jest.fn(async(filter:{key:string},change:{$set?:{data:unknown}})=>{if(change.$set)values.set(filter.key,change.$set.data);return {modifiedCount:1};});
 const model={findOne:(filter:{key:string})=>({lean:()=>({exec:async()=>values.has(filter.key)?{data:values.get(filter.key)}:null})}),updateOne};
 const ai={searchWealthEvidence:jest.fn()};const config={get:jest.fn((k:string)=>settings[k])};
 const svc=new WealthService(config as never,ai as never,model as never);
 jest.spyOn(svc as unknown as {instrumentMaster:()=>Promise<typeof instrument[]>},'instrumentMaster').mockResolvedValue([selected]);
 return {svc,values,ai,updateOne};
}
describe('Wealth data-first research pipeline',()=>{
 beforeEach(()=>{jest.useFakeTimers().setSystemTime(new Date('2026-12-07T06:00:00Z'));});
 afterEach(()=>{jest.restoreAllMocks();jest.useRealTimers();});
 it('uses primary filing data without any OpenAI call',async()=>{
   jest.spyOn(filings,'fetchNseLinks').mockResolvedValue([source]);jest.spyOn(filings,'incidentLinks').mockReturnValue([]);jest.spyOn(filings,'fetchArchive').mockResolvedValue(sample);
   const {svc,ai,values}=setup();const r=await svc.research('TATASTEEL');
   expect(r).toMatchObject({researchStatus:'PARTIALLY_VERIFIED',investmentSignal:'NOT_ASSESSED',screen:{revenue:654362400000,eps:2.94}});expect(ai.searchWealthEvidence).not.toHaveBeenCalled();expect(values.has('filings:'+instrument.isin)).toBe(true);
 });
 it('keeps cached facts after a failed refresh and does not present failure as a sale',async()=>{
   jest.spyOn(filings,'fetchNseLinks').mockRejectedValue(Error('blocked'));jest.spyOn(filings,'incidentLinks').mockReturnValue([]);
   const {svc,ai}=setup({['filings:'+instrument.isin]:{at:'2026-11-20T00:00:00Z',filings:[sample],errors:[],status:'PARTIALLY_VERIFIED'}});
   const r=await svc.research('TATASTEEL');expect(r).toMatchObject({researchStatus:'STALE',investmentSignal:'NOT_ASSESSED',screen:{profit:36995900000}});expect(ai.searchWealthEvidence).not.toHaveBeenCalled();
 });
 it('caches unsuccessful acquisition for six hours and makes no paid fallback by default',async()=>{
   const listing=jest.spyOn(filings,'fetchNseLinks').mockRejectedValue(Error('blocked'));jest.spyOn(filings,'incidentLinks').mockReturnValue([]);
   const {svc,ai}=setup();const first=await svc.research('TATASTEEL');const second=await svc.research('TATASTEEL');
   expect(first).toMatchObject({researchStatus:'PROVIDER_FAILURE',investmentSignal:'NOT_ASSESSED'});expect(second).toMatchObject({researchStatus:'PROVIDER_FAILURE'});expect(listing).toHaveBeenCalledTimes(1);expect(ai.searchWealthEvidence).not.toHaveBeenCalled();
 });
 it('uses actual IDBI response when NSE fails; caches financials and never calls AI',async()=>{
   jest.spyOn(filings,'fetchNseLinks').mockRejectedValue(Error('blocked'));jest.spyOn(filings,'incidentLinks').mockReturnValue([]);
   const idbi={symbol:'IDBI',isin:'INE008A01015',name:'IDBI Bank Limited'};
   const raw=JSON.parse(readFileSync(join(__dirname,'fixtures','idbi-indianapi.json'),'utf8'));
   const {svc,ai,values}=setup({portfolio:{asOf:'2026-12-07T05:55:00Z',holdings:[{...idbi,lastPrice:76.02,value:7602}],totals:{value:100000}}},idbi,{INDIAN_API_KEY:'test',WEALTH_AI_DAILY_LIMIT:'3'});
   const provider=jest.spyOn(svc as unknown as {provider:()=>Promise<unknown>},'provider').mockResolvedValue(raw);
   const first=await svc.research('IDBI');const second=await svc.research('IDBI');
   expect(first).toMatchObject({researchVersion:9,researchStatus:'SECONDARY_DATA_AVAILABLE',investmentSignal:'WAIT',secondaryScreen:{eps:7.73,book:67.42}});
   expect(first.intrinsic).toMatchObject({method:expect.stringContaining('bank residual-income')});
   expect(second).toMatchObject({researchStatus:'SECONDARY_DATA_AVAILABLE'});expect(provider).toHaveBeenCalledTimes(1);expect(ai.searchWealthEvidence).not.toHaveBeenCalled();expect(values.has('secondary-v7:'+idbi.isin)).toBe(true);
 });

 it.each([['infy','INFY','operating',1221.90],['pcjeweller','PCJEWELLER','turnaround',15.63],['tatasteel','TATASTEEL','cyclical',162.50]] as const)('uses %s actual secondary response without AI even when NSE fails',async(name,symbol,classification,price)=>{
   jest.spyOn(filings,'fetchNseLinks').mockRejectedValue(Error('blocked'));jest.spyOn(filings,'incidentLinks').mockReturnValue([]);
   const raw=JSON.parse(readFileSync(join(__dirname,'fixtures',`${name}-indianapi.json`),'utf8'));
   const inst={symbol,isin:raw.companyProfile.isInId,name:raw.companyName};
   const {svc,ai}=setup({portfolio:{asOf:'2026-12-07T05:55:00Z',holdings:[{...inst,lastPrice:price,value:price*10}],totals:{value:100000}}},inst,{INDIAN_API_KEY:'test',WEALTH_AI_DAILY_LIMIT:'3'});
   const provider=jest.spyOn(svc as unknown as {provider:()=>Promise<unknown>},'provider').mockResolvedValue(raw);
   const first=await svc.research(symbol);await svc.research(symbol);
   expect(first).toMatchObject({researchVersion:9,researchStatus:'SECONDARY_DATA_AVAILABLE',classification,investmentSignal:'WAIT'});
   if(classification==='operating')expect(first.intrinsic).toMatchObject({method:expect.stringContaining('cash-flow proxy DCF')});else if(classification==='cyclical')expect(first.intrinsic).toMatchObject({method:expect.stringContaining('mid-cycle EV/EBITDA')});else expect(first.intrinsic).toBeNull();
   expect(provider).toHaveBeenCalledTimes(1);expect(ai.searchWealthEvidence).not.toHaveBeenCalled();
 });

});
