import { addDays, istDay, portfolioPoint, normalizeCandles, priceOutcomes, historyQueue, allocationDiagnostics, type DailyPoint, type Observation, type PriceBar, type PriceOutcome } from './wealth-final';
import { BadGatewayException, BadRequestException, Injectable, ServiceUnavailableException, ConflictException, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { businessQuality, normalizeThesis, applyQualityAllocationGate, QualityIdentity, QualityCache, FilingCache, ThesisRecord } from './wealth-quality';
import { automationSlots, dueSlot, planResearch, AutomationRun, AutomationSlot, ResearchItem } from './wealth-automation';
import { Cron } from '@nestjs/schedule';
import { parseReplay, evaluateReplay, ReplayDataset } from './wealth-validation';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import axios from 'axios';
import { IndexSnapshot, parseIndiaApiIndex, parseDalalOsIndex, validateIndexMembers } from './wealth-index';
import { parseIndexConstituents } from './wealth-quantitative';
import { archiveUrl, fetchArchive, fetchNseLinks, incidentLinks, uniqueQuarters, quarterScreen, trailingScreen, Filing } from './wealth-filings';
import { normalizeIndian, indianScreen, IndianFinancials } from './wealth-indian';
import { allocationScenario, discoveryScreen, monitoring, assessResearch, financialEvidence, validationQuality, brokerQuoteTimestamp, DiscoveryReport, AllocationPortfolio } from './wealth-discovery';
import { AiService } from '../ai/ai.service';

type RecordRow = { key: string; data: unknown };
type Holding = { symbol: string; isin: string; quantity: number; averagePrice: number; lastPrice: number | null; priceExchange: string | null; cost: number; value: number | null };
type Review = { profitabilityTrend?: string; financialQuality?: string; governanceRisk?: string; exitConditions?: string[]; verdict: 'RESEARCH_CANDIDATE' | 'WAIT' | 'AVOID' | 'INSUFFICIENT_DATA'; summary: string; strengths: string[]; risks: string[]; missingEvidence: string[]; explanation: string; exitReview: boolean };
// Explicit starter research universe, not a current index constituent list or recommendation.
const DISCOVERY_UNIVERSE = ['RELIANCE','TCS','INFY','HDFCBANK','ICICIBANK','BHARTIARTL','ITC','LT','SUNPHARMA','TITAN','ASIANPAINT','NESTLEIND','MARUTI','BAJFINANCE','HINDUNILVR','POWERGRID','NTPC','ULTRACEMCO','DRREDDY','COALINDIA'];
type Instrument = {symbol:string; isin:string; name:string};
export function parseNseInstruments(csv:string): Instrument[] {
  const rows=csv.replace(/^\uFEFF/,'').split(/\r?\n/);
  const split=(line:string)=> (line.match(/(?:^|,)(?:"(?:[^"]|"")*"|[^,]*)/g)??[]).map((v,i)=> (i?v.slice(1):v).replace(/^"|"$/g,'').replace(/""/g,'"').trim());
  const header=split(rows.shift()??'');
  const indexes=['exchange','segment','series','trading_symbol','isin','name'].map(k=>header.indexOf(k));
  if(indexes.some(i=>i<0)) throw new Error('Unexpected instrument master columns');
  return rows.flatMap(line=>{const cells=split(line);const [exchange,segment,series,symbol,isin,name]=indexes.map(i=>cells[i]);return exchange==='NSE'&&segment==='CASH'&&series==='EQ'&&/^INE[A-Z0-9]{9}$/.test(isin??'')&&symbol&&name?[{symbol,isin,name}]:[];});
}
export function wealthSymbol(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Z0-9][A-Z0-9&.-]{0,29}$/.test(value.trim().toUpperCase())) throw new BadRequestException('Enter a valid NSE trading symbol.');
  return value.trim().toUpperCase();
}
export function finiteNumber(value: unknown): number | null { return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null; }
export function portfolioTotals(holdings: Holding[]) {
  const cost = holdings.reduce((sum, h) => sum + h.cost, 0);
  const complete = holdings.every(h => h.value !== null);
  const value = complete ? holdings.reduce((sum, h) => sum + (h.value ?? 0), 0) : null;
  return { cost, value, gain: value === null ? null : value - cost, returnPercent: value === null || cost <= 0 ? null : (value - cost) / cost * 100, unpriced: holdings.filter(h => h.value === null).length, concentration: value && value > 0 ? holdings.filter(h => (h.value ?? 0) / value > 0.1).map(h => ({ symbol: h.symbol, percent: (h.value ?? 0) / value * 100 })) : [] };
}

@Injectable()
export class WealthService implements OnApplicationBootstrap, OnModuleDestroy {
  private token: string | undefined;
  private connectedAt=0;
  private instruments: {at:number; rows:Instrument[]} | undefined;
  private async instrumentMaster() {
    if(this.instruments && Date.now()-this.instruments.at<86400000) return this.instruments.rows;
    const {data}=await axios.get<string>('https://growwapi-assets.groww.in/instruments/instrument.csv',{responseType:'text',timeout:20000,maxContentLength:80_000_000,maxRedirects:0});
    const rows=parseNseInstruments(data);
    if(!rows.length) throw new Error('Instrument master empty');
    this.instruments={at:Date.now(),rows};return rows;
  }
  private universeFailedAt=0;
  private universeError:string|null=null;
  private universeCache: IndexSnapshot | undefined;
  private universePending:Promise<{symbols:string[];source:string;diagnostic:string|null;metadata?:IndexSnapshot}>|undefined;
  private async discoveryUniverse(force=false) {
    if(this.universePending)return this.universePending;
    this.universePending=this.refreshUniverse(force);
    try{return await this.universePending;}finally{this.universePending=undefined;}
  }
  @Cron('0 15 8 * * *',{timeZone:'Asia/Kolkata'})
  async refreshIndexDaily(){try{await this.discoveryUniverse(true); }catch{console.warn('[Wealth] Scheduled index refresh unavailable');}}
  private async refreshUniverse(force=false) {
    const now=Date.now();
    if(!this.universeCache){
      const saved=await this.read<IndexSnapshot>('universe:nifty500:v1');
      if(saved&&Number.isFinite(saved.at)&&saved.at<=now&&Array.isArray(saved.symbols)&&saved.symbols.length>=450&&saved.symbols.length<=501&&new Set(saved.symbols).size===saved.symbols.length&&saved.symbols.every(s=>typeof s==='string'&&/^[A-Z0-9&.-]+$/.test(s)))this.universeCache=saved;
    }
    const result=(snapshot:IndexSnapshot,stale=false)=>({symbols:snapshot.symbols,source:stale?'Cached Nifty 500 list · refresh unavailable':snapshot.local?'Imported/configured Nifty 500 CSV · identity matched; membership date not independently verified':`Nifty 500 · ${snapshot.provider??'official CSV'} · identity matched`,diagnostic:stale?this.universeError:null,metadata:snapshot});
    const fallback=()=>this.universeCache&&now-this.universeCache.at<30*86400000?result(this.universeCache,true):{symbols:DISCOVERY_UNIVERSE,source:'20-stock fallback · index list unavailable',diagnostic:this.universeError,metadata:undefined};
    if(!force&&this.universeCache&&now-this.universeCache.at<86400000&&(!this.universeCache.sourceAt||now-Date.parse(this.universeCache.sourceAt)<=14*86400000))return result(this.universeCache);
    if(now-this.universeFailedAt<3600000)return fallback();
    try{
      const master=await this.instrumentMaster();const ids=new Map(master.map(m=>[m.symbol,m.isin]));
      const local=this.config.get<string>('WEALTH_NIFTY500_CSV_PATH');const failures:string[]=[];
      const dalalKey=this.config.get<string>('WEALTH_DALALOS_API_KEY')?.trim().replace(/^Bearer\s+/i,'');
      const dalalUrl='https://mcp.dalalos.in/v1/indices/NIFTY%20500/constituents?limit=500';
      const sources=[...(this.config.get<string>('WEALTH_INDEX_JSON_ENABLED')==='false'?[]:['https://api.dharun.dev/v1/indices/nifty-500']), 'https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv','https://www.niftyindices.com/IndexConstituent/ind_nifty500list.csv','https://archives.nseindia.com/content/indices/ind_nifty500list.csv',...(local?[local]:[]),...(dalalKey?[dalalUrl]:[])];
      for(const url of sources){try{
        const india=url==='https://api.dharun.dev/v1/indices/nifty-500',dalal=url===dalalUrl,json=india||dalal,isLocal=!!local&&url===local;
        if(dalal){
          if(this.universeCache&&now-this.universeCache.at<7*86400000&&(!this.universeCache.sourceAt||now-Date.parse(this.universeCache.sourceAt)<=14*86400000)){failures.push('DalalOS: recent validated list retained to conserve credits');continue;}
          if(!await this.reserveDalalIndex()){failures.push('DalalOS: daily or monthly index request limit reached');continue;}
        }
        const body=isLocal?await readFile(url,'utf8'):(await axios.get(url,{responseType:json?'json':'text',timeout:8000,maxContentLength:2_000_000,maxRedirects:0,headers:{Accept:json?'application/json':'text/csv, text/plain, */*',...(dalal?{Authorization:`Bearer ${dalalKey}`}:{})}})).data;
        const parsed=india?parseIndiaApiIndex(body,now):dalal?parseDalalOsIndex(body,now):{rows:typeof body==='string'&&body.length<=2_000_000?parseIndexConstituents(body):[],sourceAt:null};
        const checked=validateIndexMembers(parsed.rows,ids);
        const saved:IndexSnapshot={at:now,...checked,local:isLocal,provider:india?'India API (NSE Indices source)':dalal?'DalalOS (NSE Indices source)':isLocal?'configured CSV':url.includes('archives.nseindia.com')?'NSE archive CSV':'NSE Indices CSV',sourceAt:parsed.sourceAt};
        await this.write('universe:nifty500:v1',saved);this.universeCache=saved;this.universeError=null;return result(saved);
      }catch(e){failures.push((url.startsWith('https:')?new URL(url).hostname:'configured CSV')+': '+(axios.isAxiosError(e)?`HTTP ${e.response?.status??e.code??'transport'}`:e instanceof Error?e.message.slice(0,120):'unavailable'));}}
      throw new Error('Index sources failed: '+failures.join(' / '));
    }catch(error){this.universeFailedAt=now;this.universeError=error instanceof Error&&error.message.startsWith('Index sources failed:')?error.message:'Index sources or instrument master unavailable.';return fallback();}
  }
  private async reserveDalalIndex(){
    const configured=this.config.get<string>('WEALTH_DALALOS_MONTHLY_LIMIT');
    const n=configured===undefined||configured===''?2:Number(configured);
    const limit=Number.isInteger(n)&&n>=0&&n<=31?n:0;
    if(!limit)return false;
    const reserve=async(key:string,cap:number)=>{
      try{await this.records.updateOne({key},{$setOnInsert:{data:{count:0}}},{upsert:true});}catch(error){if((error as {code?:number})?.code!==11000)throw error;}
      return (await this.records.updateOne({key,'data.count':{$lt:cap}},{$inc:{'data.count':1}})).modifiedCount===1;
    };
    const day=this.budgetDay();
    // Count attempts, including errors; a daily cap also survives restarts.
    return await reserve(`budget:dalal-index:day:${day}`,1)&&await reserve(`budget:dalal-index:month:${day.slice(0,7)}`,limit);
  }
  async importUniverse(input:unknown) {
    if(typeof input!=='string'||input.length>150000||input.length<100)throw new BadRequestException('Upload the official Nifty 500 constituent CSV (maximum 150 KB).');
    let constituents:ReturnType<typeof parseIndexConstituents>;
    try{constituents=parseIndexConstituents(input);}catch{throw new BadRequestException('Invalid constituent CSV: expected Symbol and ISIN Code columns.');}
    const master=await this.instrumentMaster(),ids=new Map(master.map(m=>[m.symbol,m.isin]));
    let checked:ReturnType<typeof validateIndexMembers>;try{checked=validateIndexMembers(constituents,ids);}catch(e){throw new BadRequestException(e instanceof Error?e.message:'Invalid constituent list');}
    const saved:IndexSnapshot={at:Date.now(),...checked,local:true,provider:'manual CSV',sourceAt:null};await this.write('universe:nifty500:v1',saved);this.universeCache=saved;this.universeError=null;this.universeFailedAt=0;
    return {matched:checked.matchedCount,unmatched:checked.memberCount-checked.matchedCount,note:'User-supplied index list; symbol/ISIN validated, index membership date not independently verified.'};
  }
  private busy = false;
  private syncing = false;
  constructor(private readonly config: ConfigService, private readonly ai: AiService, @InjectModel('WealthRecord') private readonly records: Model<RecordRow>) {}
  private async read<T>(key: string): Promise<T | null> { const row = await this.records.findOne({ key }).lean().exec(); return row ? row.data as T : null; }
  private async write(key: string, data: unknown) { await this.records.updateOne({ key }, { $set: { data } }, { upsert: true }); }
  private async provider(url: string, params: Record<string, string>, headers: Record<string, string>, label: string) {
    try {
      // IndianAPI rejects GET requests containing a body. Isolate this client
      // from global Axios interceptors and discard any inherited request data.
      const client = label === 'IndianAPI'
        ? axios.create({ transformRequest: [() => undefined] })
        : axios;
      const response = await client.get(url, {
        params, headers, timeout: 15000, maxContentLength: 5_000_000, maxRedirects: 0,
        ...(label === 'IndianAPI' ? { data: undefined } : {}),
      });
      return response.data;
    }
    catch (error) { if (axios.isAxiosError(error)) { if(label==='Groww'&&[401,403].includes(error.response?.status??0)&&headers.Authorization===`Bearer ${this.token}`){this.token=undefined;this.connectedAt=0;} console.warn('[Wealth provider]', { label, status: error.response?.status, code: error.code }); } throw new BadGatewayException(`${label} request failed. Check subscription, credentials or rate limits.`); }
  }
  private async groww(path: string, params: Record<string, string> = {}, token = this.token) {
    if (!token) throw new ServiceUnavailableException('Connect Groww before syncing. Daily approval may be required.');
    const data = await this.provider(`https://api.groww.in/v1/${path}`, params, { Authorization: `Bearer ${token}`, Accept: 'application/json', 'X-API-VERSION': '1.0' }, 'Groww');
    if (data?.status !== 'SUCCESS' || !data.payload) throw new BadGatewayException('Groww did not return a successful response. Reconnect and retry.');
    return data.payload;
  }
  async connect(accessToken?: string) {
    let token = accessToken;
    if (token !== undefined && (typeof token !== 'string' || token.length < 20 || token.length > 10000 || /\s/.test(token))) throw new BadRequestException('Invalid access token.');
    if (!token) {
      const key = this.config.get<string>('GROWW_API_KEY'); const secret = this.config.get<string>('GROWW_API_SECRET');
      if (!key || !secret) throw new ServiceUnavailableException('Configure Groww API key and secret or enter a daily access token.');
      const timestamp = String(Math.floor(Date.now()/1000));
      try { const { data } = await axios.post('https://api.groww.in/v1/token/api/access', { key_type: 'approval', timestamp, checksum: createHash('sha256').update(secret + timestamp).digest('hex') }, { headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, timeout: 15000, maxRedirects: 0 }); const auth = data?.payload ?? data; token = data?.status !== 'FAILURE' && ![false, 'false'].includes(auth?.isActive) && ![false, 'false'].includes(data?.isActive) && typeof auth?.token === 'string' && auth.token.length >= 20 && !/\s/.test(auth.token) ? auth.token : undefined; } catch { throw new BadGatewayException('Groww authentication failed. Approve the API key in Groww and retry.'); }
    }
    if (!token) throw new BadGatewayException('Groww did not issue an active token.');
    await this.groww('holdings/user', {}, token);
    this.token = token;
    this.connectedAt=Date.now();
    return { connected: true };
  }
  async sync(preserveComplete=false) {
    if (this.syncing) throw new ConflictException('Portfolio sync already running.');
    this.syncing = true;
    try {
      const raw = await this.groww('holdings/user');
      if (!Array.isArray(raw.holdings)) throw new BadGatewayException('Unexpected holdings response. Previous snapshot retained.');
      const holdings: Holding[] = raw.holdings.map((h: Record<string, unknown>) => {
        const quantity = finiteNumber(h.quantity); const averagePrice = finiteNumber(h.average_price);
        if (quantity === null || averagePrice === null || typeof h.isin !== 'string') throw new BadGatewayException('Incomplete Groww holding. Previous snapshot retained.');
        return { symbol: wealthSymbol(h.trading_symbol), isin: h.isin, quantity, averagePrice, cost: quantity * averagePrice, lastPrice: null, priceExchange: null, value: null };
      });
      let master: Instrument[] = [];
      try { master=await this.instrumentMaster(); } catch { console.warn('[Wealth] Instrument master unavailable; prices withheld'); }
      const verified=holdings.filter(h=>master.some(m=>m.symbol===h.symbol&&m.isin===h.isin));
      for (let i=0; i<verified.length; i+=50) {
        const batch = verified.slice(i,i+50);
        try {
          const quotes = await this.groww('live-data/ltp', { segment: 'CASH', exchange_symbols: batch.map(h=>`NSE_${h.symbol}`).join(',') });
          for (const h of batch) { const price = finiteNumber(quotes[`NSE_${h.symbol}`]); if (price !== null && price > 0) { h.lastPrice = price; h.priceExchange = 'NSE'; h.value = h.quantity * price; } }
        } catch (error) { console.warn('[Wealth price sync]', error instanceof Error ? error.message : 'Unknown error'); }
      }
      const snapshot = { asOf: new Date().toISOString(), holdings, totals: portfolioTotals(holdings), note: 'Groww NSE LTP prices only for holdings matched by symbol and ISIN in the broker instrument master. Snapshot time is retrieval time, not exchange trade time. Missing prices are not treated as zero.' };
      if(preserveComplete&&snapshot.totals.unpriced>0){const previous=await this.read<AllocationPortfolio>('portfolio');if(previous?.totals.value!=null)throw new BadGatewayException('Automatic sync returned incomplete prices; previous complete snapshot retained.');}
      await this.write('portfolio', snapshot);
      const point=portfolioPoint(snapshot);if(point)try{await this.records.updateOne({key:`portfolio:daily:${point.day}`},{$set:{data:point}},{upsert:true});}catch{console.warn('[Wealth] Portfolio history snapshot unavailable');}
      return snapshot;
    } finally { this.syncing = false; }
  }
  async overview() {
    const [portfolio, watchlist, reports, universe] = await Promise.all([this.read('portfolio'), this.read<string[]>('watchlist'), this.records.find({ key: /^research:/ }).sort({ updatedAt: -1 }).limit(600).lean().exec(), this.discoveryUniverse()]);
    const budget=await this.read<{count:number;inputTokens?:number;outputTokens?:number;failed?:number}>(`budget:search:${this.budgetDay()}`);
    const discoveryBudget=await this.read<{count:number}>(`budget:discovery:${this.budgetDay()}`);
    const rawReports=reports.map(r=>r.data as DiscoveryReport);const discovery=discoveryScreen(rawReports,universe.symbols,portfolio as AllocationPortfolio|null);
    const alerts=monitoring(rawReports,portfolio as AllocationPortfolio|null);
    const validationRecord=await this.read<{result:ReturnType<typeof evaluateReplay>;dataset:ReplayDataset}>('validation:replay:latest');const validation=validationRecord?.result??null;
    const recovery={total:rawReports.length,current:rawReports.filter(r=>r.researchVersion===9&&r.decisionRevision===5).length,peerMissing:rawReports.filter(r=>r.peerSnapshotStatus==='missing').length,peerAvailable:rawReports.filter(r=>r.peerSnapshotStatus==='available').length,peerEmpty:rawReports.filter(r=>r.peerSnapshotStatus==='empty').length,peerRetry:rawReports.filter(r=>r.peerSnapshotStatus==='retry_later').length};
    const quality=await this.qualityOverview(rawReports,portfolio as AllocationPortfolio|null);
    applyQualityAllocationGate(discovery.rows,quality);
    const automation=await this.automationOverview();
    const performance=await this.performanceOverview();
    return { wealthStudioVersion:"17.0.1", performance, automation, quality, validation, recovery, discovery, alerts, discoveryBudget:{used:discoveryBudget?.count??0,limit:this.discoveryLimit(),day:this.budgetDay()}, researchBudget:{used:budget?.count??0,limit:this.dailyLimit(),day:this.budgetDay(),inputTokens:budget?.inputTokens??0,outputTokens:budget?.outputTokens??0,failed:budget?.failed??0}, portfolio, discoveryUniverse: universe.symbols, discoverySource:universe.source,discoveryDiagnostic:universe.diagnostic,indexMetadata:universe.metadata, watchlist: watchlist ?? [], reports: reports.map(r=>r.data), providers: { growwSessionPresent: Boolean(this.token), growwKeyConfigured: Boolean(this.config.get('GROWW_API_KEY') && this.config.get('GROWW_API_SECRET')), fundamentalsConfigured: Boolean(this.config.get('INDIAN_API_KEY')), newsConfigured: Boolean(this.config.get('NEWSDATA_API_KEY')) }, mode: 'BUY_AND_HOLD_RESEARCH_ONLY' };
  }

  private automationRunning=false;
  private automationEnabled(){return this.config.get<string>('WEALTH_AUTOMATION_ENABLED')!=='false';}
  private async automationOverview(){
    const day=this.budgetDay();const runs=await Promise.all(automationSlots.map(slot=>this.read<AutomationRun>(`automation:run:${day}:${slot}`)));
    return {enabled:this.automationEnabled(),day,heartbeat:await this.read('automation:heartbeat'),runs:runs.filter((r):r is AutomationRun=>!!r).map(r=>r.status==='running'&&!this.automationRunning&&Date.now()-Date.parse(r.startedAt)>3600000?{...r,status:'partial',notes:[...r.notes,'Interrupted or no longer active; remaining stages can proceed. No automatic paid replay.']}:r),briefing:await this.read('automation:briefing:latest'),note:'Scheduled on the backend, not the browser. Groww approval remains required; Provisional historical price comparisons run after the daily briefing.'};
  }
  // Lifecycle-owned timer: independent of cron discovery, and starts immediately.
  // MongoDB daily claims and the shared API budget still guard paid work.
  private automationTimer: ReturnType<typeof setInterval> | undefined;
  private automationHeartbeatPending=false;
  onApplicationBootstrap(){
    if(!this.automationEnabled()||this.automationTimer)return;
    console.log('[Wealth] Automation timer started (60-second checks, IST stages)');
    const tick=()=>{void this.automationTick().catch(()=>console.warn('[Wealth] Automation tick failed before completion'));};
    this.automationTimer=setInterval(tick,60000);
    this.automationTimer.unref?.();
    tick();
  }
  onModuleDestroy(){if(this.automationTimer){clearInterval(this.automationTimer);this.automationTimer=undefined;}}
  async automationTick(){
    if(!this.automationEnabled())return;
    const now=new Date(),slot=dueSlot(now),day=this.budgetDay();
    const occupied=this.automationRunning||this.busy||this.syncing;
    // Acquire local guard before any await. A busy worker still reports liveness.
    if(!occupied)this.automationRunning=true;
    try{
      if(!this.automationHeartbeatPending){
        this.automationHeartbeatPending=true;
        try{await this.write('automation:heartbeat',{at:now.toISOString(),day,state:occupied?'busy':'checking',slot});}
        catch{console.warn('[Wealth] Automation heartbeat unavailable (database write failed)');return;}
        finally{this.automationHeartbeatPending=false;}
      }
      if(occupied||!slot)return;
      // Catch up financial research once per IST day even without Groww.
      if(slot!=='research'&&!await this.read(`automation:run:${day}:research`))await this.runAutomationSlot('research');
      if(!this.busy&&!this.syncing&&dueSlot(new Date())===slot&&this.budgetDay()===day)await this.runAutomationSlot(slot);
    }catch{console.warn('[Wealth] Automation slot could not be persisted or completed');}
    finally{if(!occupied)this.automationRunning=false;}
  }
  private async runAutomationSlot(slot:AutomationSlot){
    const day=this.budgetDay(),key=`automation:run:${day}:${slot}`;
    const run:AutomationRun={day,slot,startedAt:new Date().toISOString(),status:'running',notes:[]};
    try{const claim=await this.records.updateOne({key},{$setOnInsert:{data:run}},{upsert:true});if(claim.upsertedCount!==1)return;console.log(`[Wealth] Automation ${day} ${slot} started`);}catch(e){if((e as {code?:number})?.code===11000)return;throw e;}
    try{
      if(slot==='research')await this.automaticResearch(run);
      else if(slot==='briefing'){await this.automaticBriefing(run);try{await this.automaticHistory(run);}catch{run.status='partial';run.notes.push('Historical price acquisition unavailable; saved briefing retained.');}try{await this.automaticPrimaryEvidence(run);}catch{run.status='partial';run.notes.push('Scheduled primary filing review unavailable.');}}
      else {
        // Approval is not bypassed. A key-based attempt is limited to once per price slot.
        if(!this.token&&this.config.get('GROWW_API_KEY')&&this.config.get('GROWW_API_SECRET'))try{await this.connect();}catch{run.notes.push('Groww approval needed; saved snapshot retained.');}
        if(this.token){try{const snapshot=await this.sync(true);run.notes.push(`Portfolio retrieved: ${snapshot.holdings.length} holdings, ${snapshot.totals.unpriced} missing quotes.`);if(snapshot.totals.unpriced)run.status='partial';}
          catch{run.status='partial';run.notes.push('Portfolio synchronization unavailable; check Groww approval or provider status.');}
          if(run.status!=='partial')await this.automaticQuotes(run);
        }else{run.status='partial';run.notes.push('Groww disconnected; price-dependent refresh skipped.');}
        if(slot==='close'){const result=await this.recordValidationSignals();run.notes.push(`${result.captured} new dated signals saved (eligible only).`);}
      }
      if(run.status==='running')run.status='completed';
    }catch{run.status='failed';run.notes.push('Stage failed; existing saved research retained. Check provider and database health.');}
    finally{run.finishedAt=new Date().toISOString();await this.write(key,run);console.log(`[Wealth] Automation ${day} ${slot}: ${run.status}`);}
  }
  private async automaticResearch(run:AutomationRun){
    if(!this.config.get('INDIAN_API_KEY')){run.status='partial';run.notes.push('IndianAPI not configured.');return;}
    if(this.busy){run.status='partial';run.notes.push('Manual research already running.');return;}
    this.busy=true;
    try{
      const [universe,portfolio,master,records]=await Promise.all([this.discoveryUniverse(),this.read<AllocationPortfolio>('portfolio'),this.instrumentMaster(),this.records.find({key:/^research:/}).lean().exec()]);
      const reports=new Map(records.map(r=>{const v=r.data as DiscoveryReport;return [v.symbol,v];}));
      const held=new Map((portfolio?.holdings??[]).map(h=>[h.symbol,h.isin]));
      // Never treat the starter fallback as a full market universe.
      const members=new Set(universe.metadata?universe.symbols:[]);
      const ids=master.filter(m=>(members.has(m.symbol)||held.has(m.symbol))&&(!held.has(m.symbol)||held.get(m.symbol)===m.isin));
      const caches=await this.records.find({key:{$in:ids.map(m=>`secondary-v7:${m.isin}`)}},{key:1,'data.at':1,'data.successAt':1,'data.status':1,'data.financials.symbol':1}).lean().exec();
      const byKey=new Map(caches.map(r=>[r.key,r.data as {at?:string;successAt?:string;status?:string;financials?:{symbol?:string}}]));
      const now=Date.now();const items:ResearchItem[]=ids.map(m=>{const c=byKey.get(`secondary-v7:${m.isin}`),r=reports.get(m.symbol);const match=r?.isin===m.isin;return {symbol:m.symbol,held:held.has(m.symbol),inUniverse:members.has(m.symbol),reviewed:!!c?.financials,at:c?.at,successAt:c?.successAt,status:c?.financials?.symbol===m.symbol?c.status:undefined,peerMissing:!!match&&(r?.peerSnapshotStatus==='missing'||r?.peerSnapshotStatus==='retry_later'&&!!r.peerRetryAt&&Date.parse(r.peerRetryAt)<=now),priority:!!match&&!!r?.intrinsic&&assessResearch(r,now).fresh==='RESEARCH_CANDIDATE'};});
      const used=await this.read<{count:number}>(`budget:discovery:${run.day}`);const plan=planResearch(items,this.discoveryLimit()-(used?.count??0),now);
      if(!universe.metadata){run.status='partial';run.notes.push('Nifty 500 unavailable; new market discovery skipped.');}
      if(!this.token)run.notes.push('Financial research continues without Groww; new broker-dependent signals require a fresh quote.');
      let reviewed=0,failed=0;for(const item of plan){
        if(this.budgetDay()!==run.day){run.status='partial';run.notes.push('IST day changed; remaining work deferred to the next daily stage.');break;}
        try{const report=await this.runResearch(item.symbol,{discovery:true,cachedOnly:false,peerRefresh:item.kind==='peer',skipQuote:true});reviewed++;if(!['SECONDARY_DATA_AVAILABLE','PARTIALLY_VERIFIED'].includes(String(report.researchStatus)))failed++;}catch{failed++;}
      }
      const after=await this.read<{count:number}>(`budget:discovery:${run.day}`);run.reviewed=reviewed;run.requests=Math.max(0,(after?.count??0)-(used?.count??0));run.notes.push(`${reviewed}/${plan.length} reviews saved; ${failed} failed or lacked usable evidence. Shared daily budget: ${after?.count??0}/${this.discoveryLimit()}.`);if(failed)run.status='partial';
    }finally{this.busy=false;}
  }
  private async automaticQuotes(run:AutomationRun){
    if(this.busy){run.status='partial';run.notes.push('Research busy; quote refresh skipped.');return;}
    this.busy=true;
    try{
      const [portfolio,master,rows]=await Promise.all([this.read<AllocationPortfolio>('portfolio'),this.instrumentMaster(),this.records.find({key:/^research:/}).lean().exec()]);
      const ids=new Map(master.map(m=>[m.symbol,m.isin]));const held=new Map((portfolio?.holdings??[]).map(h=>[h.symbol,h]));
      const now=Date.now();const reports=rows.map(r=>r.data as DiscoveryReport).filter(r=>ids.get(r.symbol)===r.isin&&financialEvidence(r,now)&&(!held.has(r.symbol)||held.get(r.symbol)?.isin===r.isin)).sort((a,b)=>Number(held.has(b.symbol))-Number(held.has(a.symbol))||Date.parse(a.asOf)-Date.parse(b.asOf)).slice(0,100);
      let done=0,failed=0;const nonheld=reports.filter(r=>!held.has(r.symbol));
      for(const r of reports.filter(r=>held.has(r.symbol))){const h=held.get(r.symbol)!;if(typeof h.lastPrice!=='number'||h.lastPrice<=0||!portfolio?.asOf){failed++;continue;}try{await this.runResearch(r.symbol,{discovery:true,cachedOnly:true,quote:h.lastPrice,quoteAt:portfolio.asOf,skipQuote:true});done++;}catch{failed++;}}
      for(let i=0;i<nonheld.length;i+=50){const batch=nonheld.slice(i,i+50);try{const q=await this.groww('live-data/ltp',{segment:'CASH',exchange_symbols:batch.map(r=>`NSE_${r.symbol}`).join(',')});const at=new Date().toISOString();for(const r of batch){const price=finiteNumber(q[`NSE_${r.symbol}`]);if(!price){failed++;continue;}try{await this.runResearch(r.symbol,{discovery:true,cachedOnly:true,quote:price,quoteAt:at,skipQuote:true});done++;}catch{failed++;}}}catch{failed+=batch.length;}}
      run.notes.push(`${done} cached research prices refreshed, ${failed} unavailable; no IndianAPI or AI requests.`);if(failed)run.status='partial';
    }finally{this.busy=false;}
  }
  private async automaticBriefing(run:AutomationRun){
    const [portfolio,universe,rows,budget]=await Promise.all([this.read<AllocationPortfolio>('portfolio'),this.discoveryUniverse(),this.records.find({key:/^research:/}).lean().exec(),this.read<{count:number}>(`budget:discovery:${run.day}`)]);
    const reports=rows.map(r=>r.data as DiscoveryReport);const screen=discoveryScreen(reports,universe.symbols,portfolio);const quality=await this.qualityOverview(reports,portfolio);applyQualityAllocationGate(screen.rows,quality);
    const candidates=screen.rows.filter(r=>r.status==='SHORTLIST').slice(0,10).map(r=>({symbol:r.symbol,held:r.held,price:r.price,base:r.base,entry:r.entry,allocationEligible:r.allocationEligible}));
    const alerts=monitoring(reports,portfolio).slice(0,20);const material=quality.filter(q=>q.held&&['MATERIAL','CRITICAL'].includes(q.severity)).map(q=>({symbol:q.symbol,severity:q.severity}));
    const cutoff=addDays(run.day,-7);const events=quality.filter(q=>q.held&&q.companyEvidence).flatMap(q=>{const e=q.companyEvidence!;return [...e.news.filter(n=>n.day>=cutoff&&n.day<=run.day).map(n=>({symbol:q.symbol,day:n.day,kind:'Provider headline',text:n.headline,url:n.url,retrievedAt:e.retrievedAt})),...e.actions.filter(a=>(a.announcementDay??a.day)>=cutoff&&(a.announcementDay??a.day)<=run.day).map(a=>({symbol:q.symbol,day:a.announcementDay??a.day,kind:a.kind,text:`${a.description} · event ${a.day}`,url:null,retrievedAt:e.retrievedAt}))];}).sort((a,b)=>b.day.localeCompare(a.day)).slice(0,12);
    await this.write('automation:briefing:latest',{day:run.day,generatedAt:new Date().toISOString(),portfolioAt:portfolio?.asOf??null,portfolioValue:portfolio?.totals.value??null,coverage:screen.coverage,candidates,alerts,material,events,requests:budget?.count??0,limit:this.discoveryLimit(),note:'Deterministic research briefing; not investment approval or historical performance.'});run.notes.push('Daily briefing saved without AI requests.');
  }

  private async performanceOverview(){
    const [daily,outcomes,status]=await Promise.all([this.records.find({key:/^portfolio:daily:/}).sort({key:-1}).limit(180).lean().exec(),this.records.find({key:/^performance:outcome:/}).sort({key:-1}).limit(60).lean().exec(),this.read<{at:string;status:string;requests:number;note:string;benchmark?:PriceBar[]}>('performance:status')]);
    return {daily:daily.map(r=>r.data as DailyPoint).reverse(),outcomes:outcomes.map(r=>r.data as PriceOutcome),status,note:'Saved holdings market values are not cash-flow-adjusted returns. Historical comparisons use provider closing prices only, without verified dividend or corporate-action adjustments; never used for calibration or live allocation.'};
  }
  private async automaticHistory(run:AutomationRun){
    if(this.config.get<string>('WEALTH_HISTORY_ENABLED')==='false'){run.notes.push('Historical price acquisition disabled.');return;}
    if(!this.token){run.notes.push('Historical price acquisition requires Groww approval.');return;}
    const today=run.day,from=addDays(today,-179),to=addDays(today,-1); // exclude today's potentially incomplete candle
    const observations=(await this.records.find({key:/^validation:observation:/}).sort({key:-1}).limit(15000).lean().exec()).map(r=>r.data as Observation);
    const master=await this.instrumentMaster(),identity=new Map(master.map(m=>[m.symbol,m.isin]));
    const last=await this.read<Record<string,string>>('performance:attempts')??{};
    const limitValue=Number(this.config.get<string>('WEALTH_HISTORY_DAILY_LIMIT')??'10');const limit=Number.isFinite(limitValue)?Math.max(0,Math.min(10,Math.floor(limitValue))):0;
    if(!limit){run.notes.push('Historical request budget set to zero.');return;}
    let requests=0,failed=0;const fetchBars=async(symbol:string)=>{requests++;const raw=await this.groww('historical/candles',{exchange:'NSE',segment:'CASH',groww_symbol:symbol,start_time:`${from} 00:00:00`,end_time:`${to} 23:59:59`,candle_interval:'1day'});return normalizeCandles(raw,from,to);};
    let benchmark:PriceBar[]=[];try{benchmark=await fetchBars('NSE-NIFTY');}catch{await this.write('performance:status',{at:new Date().toISOString(),status:'partial',requests,note:'Nifty 50 daily candles unavailable; earlier observations retained.'});run.notes.push('Nifty 50 historical candles unavailable.');run.status='partial';return;}
    const observedKeys=(await this.records.find({key:/^performance:outcome:/},{key:1}).lean().exec()).map(r=>r.key);const completed=new Set(observedKeys);
    const queue=historyQueue(observations.filter(o=>identity.get(o.symbol)===o.isin&&[30,90].some(h=>o.day<=addDays(today,-h-1)&&!completed.has(`performance:outcome:${o.day}:${o.isin}:${o.revision}:${h}`))),last,today,limit-1);
    let saved=0;
    for(const o of queue){
      if(!this.token||this.budgetDay()!==today)break;
      last[o.isin]=new Date().toISOString();await this.write('performance:attempts',last);
      try{
        const stock=await fetchBars(`NSE-${o.symbol}`);
        const c=await this.read<QualityCache>(`secondary-v7:${o.isin}`);const f=c?.financials;const actions=f?.symbol===o.symbol&&f.isin===o.isin?f.companyEvidence?.actions??[]:[];
        for(const signal of observations.filter(x=>x.isin===o.isin&&x.symbol===o.symbol))for(const outcome of priceOutcomes(signal,stock,benchmark,actions)){
          const key=`performance:outcome:${outcome.signalDay}:${outcome.isin}:${signal.revision}:${outcome.horizon}`;
          try{const inserted=await this.records.updateOne({key},{$setOnInsert:{data:outcome}},{upsert:true});saved+=inserted.upsertedCount??0;}catch(e){if((e as {code?:number})?.code!==11000)throw e;}
        }
      }catch{failed++;}
    }
    const note=`${saved} new provisional price comparisons, ${failed} securities unavailable. Nifty 50 price index; no dividends or verified adjustments.`;
    await this.write('performance:status',{at:new Date().toISOString(),status:failed?'partial':'completed',requests,note,benchmark});run.notes.push(note);if(failed)run.status='partial';
  }

  private async automaticPrimaryEvidence(run:AutomationRun){
    if(this.config.get<string>('WEALTH_PRIMARY_AUTO_ENABLED')==='false'||this.busy||this.budgetDay()!==run.day)return;
    this.busy=true;
    try{
      const portfolio=await this.read<AllocationPortfolio>('portfolio');if(!portfolio?.holdings.length)return;
      const rows=await this.records.find({key:{$in:portfolio.holdings.map(h=>`filings:${h.isin}`)}},{key:1,'data.at':1}).lean().exec();
      const dates=new Map(rows.map(r=>[r.key,(r.data as {at?:string}).at]));
      const eligible=portfolio.holdings.filter(h=>/^INE[A-Z0-9]{9}$/.test(h.isin)).sort((a,b)=>(Date.parse(dates.get(`filings:${a.isin}`)??'')||0)-(Date.parse(dates.get(`filings:${b.isin}`)??'')||0));
      const next=eligible.find(h=>Date.now()-(Date.parse(dates.get(`filings:${h.isin}`)??'')||0)>7*86400000);
      if(!next)return;const master=await this.instrumentMaster();if(!master.some(m=>m.symbol===next.symbol&&m.isin===next.isin))return;
      // Reuse the bounded direct filing adapter; prohibit paid AI, NewsData and IndianAPI calls.
      await this.runResearch(next.symbol,{discovery:false,cachedOnly:true,skipQuote:true,automaticPrimary:true});
      const evidence=await this.read<{status:string;filings:unknown[]}>(`filings:${next.isin}`);
      run.notes.push(`${next.symbol}: scheduled direct filing check, ${evidence?.filings?.length??0} cached filing records; ${evidence?.status??'unavailable'}. No extra financial or AI requests.`);
      if(evidence?.status!=='PARTIALLY_VERIFIED')run.status='partial';
    }finally{this.busy=false;}
  }

  private async qualityOverview(reports:DiscoveryReport[],portfolio:AllocationPortfolio|null){
    const identities=new Map<string,QualityIdentity>();
    for(const r of reports)if(typeof r.isin==='string'&&/^INE[A-Z0-9]{9}$/.test(r.isin))identities.set(r.isin,{symbol:r.symbol,isin:r.isin,classification:r.secondaryScreen?.sector?.classification??r.classification,held:false});
    for(const h of portfolio?.holdings??[])if(/^INE[A-Z0-9]{9}$/.test(h.isin)){const prior=identities.get(h.isin);identities.set(h.isin,{symbol:h.symbol,isin:h.isin,classification:prior?.symbol===h.symbol?prior.classification:undefined,held:true});}
    const keys=[...identities.keys()].flatMap(isin=>[`secondary-v7:${isin}`,`filings:${isin}`,`thesis:${isin}`]);
    const rows=keys.length?await this.records.find({key:{$in:keys}}).lean().exec():[];
    const map=new Map(rows.map(row=>[row.key,row.data]));const now=Date.now();
    return [...identities.values()].map(id=>{const cache=map.get(`secondary-v7:${id.isin}`) as QualityCache|undefined;const q=businessQuality(id,cache,map.get(`filings:${id.isin}`) as FilingCache|undefined,map.get(`thesis:${id.isin}`) as ThesisRecord|undefined,now);const f=cache?.financials;return {...q,companyEvidence:f?.isin===id.isin&&f.symbol===id.symbol?f.companyEvidence??null:null};});
  }
  async saveThesis(input:unknown){
    if(!input||typeof input!=='object'||Array.isArray(input))throw new BadRequestException('Provide a thesis object.');
    const x=input as Record<string,unknown>,symbol=wealthSymbol(x.symbol),isin=x.isin;
    if(typeof isin!=='string'||!/^INE[A-Z0-9]{9}$/.test(isin))throw new BadRequestException('Valid ISIN required.');
    const [portfolio,report]=await Promise.all([this.read<AllocationPortfolio>('portfolio'),this.read<DiscoveryReport>(`research:${symbol}`)]);
    const held=!!portfolio?.holdings.some(h=>h.symbol===symbol&&h.isin===isin);
    if(!held&&(report?.symbol!==symbol||report?.isin!==isin))throw new BadRequestException('Company identity not present in holdings or research.');
    let thesis;try{thesis=normalizeThesis(input,{symbol,isin,held});}catch(e){throw new BadRequestException(e instanceof Error?e.message:'Invalid thesis.');}
    // A single atomic update preserves bounded version history, including the new revision.
    const key=`thesis:${isin}`;const change={$set:{'data.current':thesis},$push:{'data.history':{$each:[thesis],$slice:-20}}};try{await this.records.updateOne({key},change,{upsert:true});}catch(e){if((e as {code?:number})?.code!==11000)throw e;await this.records.updateOne({key},change);}
    return {thesis,note:'Owner-entered thesis and evidence notes; not independently verified.'};
  }
  async saveWatchlist(input: unknown) {
    if (!Array.isArray(input) || input.length > 20) throw new BadRequestException('Provide up to 20 NSE symbols.');
    const symbols = [...new Set(input.map(wealthSymbol))]; await this.write('watchlist', symbols); return { symbols };
  }
  async research(input: unknown, refreshPeers=false) {
    if (this.busy) throw new ConflictException('Research already running.');
    this.busy = true; try { return await this.runResearch(wealthSymbol(input),refreshPeers?{discovery:true,cachedOnly:false,peerRefresh:true}:undefined); } finally { this.busy = false; }
  }
  async scan() {
    if (this.busy) throw new ConflictException('Research already running.');
    this.busy = true;
    try { const symbols = await this.read<string[]>('watchlist') ?? []; if (!symbols.length) throw new BadRequestException('Add symbols to your watchlist first.'); const results: unknown[] = []; for (const symbol of symbols.slice(0,5)) { try { results.push(await this.runResearch(symbol)); } catch { results.push({ symbol, error: 'Research failed; previous report retained.' }); } } return { results, scanned: Math.min(symbols.length,5), remaining: Math.max(0,symbols.length-5) }; } finally { this.busy=false; }
  }
  private discoveryLimit(){const n=Number(this.config.get<string>('WEALTH_DISCOVERY_DAILY_LIMIT')??'10');return Number.isFinite(n)?Math.max(0,Math.min(100,Math.floor(n))):0;}
  private async reserveDiscovery(){const limit=this.discoveryLimit();if(!limit)return false;const key=`budget:discovery:${this.budgetDay()}`;try{await this.records.updateOne({key},{$setOnInsert:{data:{count:0}}},{upsert:true});}catch(error){if((error as {code?:number})?.code!==11000)throw error;}const result=await this.records.updateOne({key,'data.count':{$lt:limit}},{$inc:{'data.count':1}});return result.modifiedCount===1;}
  async discover(cachedOnly=false){
    if(this.busy)throw new ConflictException('Research already running.');this.busy=true;
    try{
      const universe=await this.discoveryUniverse();const portfolio=await this.read<AllocationPortfolio>('portfolio');const held=new Set(portfolio?.holdings.map(h=>h.symbol)??[]);
      const all=await this.records.find({key:/^research:/}).lean().exec();const reports=new Map(all.map(r=>{const v=r.data as DiscoveryReport;return [v.symbol,v];}));
      const master=await this.instrumentMaster();const identities=new Map(master.map(m=>[m.symbol,m]));
      const symbols=cachedOnly?[...new Set([...held,...reports.keys(),...universe.symbols])]:universe.symbols.filter(s=>!held.has(s));
      const nameKey=(x:string)=>x.toLowerCase().replace(/\b(limited|ltd|corporation|corp)\b/g,'').replace(/[^a-z0-9]/g,'');
      const nameMap=new Map<string,string[]>();for(const m of master){const key=nameKey(m.name);nameMap.set(key,[...(nameMap.get(key)??[]),m.symbol]);}
      const peerPriority=new Set<string>();for(const r of reports.values()){if(!held.has(r.symbol)&&r.intrinsic==null)continue;for(const p of r.secondaryScreen?.intelligence?.peer.rows??[]){const matches=nameMap.get(nameKey(p.name));if(matches?.length===1)peerPriority.add(matches[0]);}}
      const queue=symbols.filter(s=>identities.has(s)).filter(s=>{const r=reports.get(s);const t=r?Date.now()-Date.parse(r.asOf):Infinity;const priceMissing=!r||!brokerQuoteTimestamp(r,Date.now());return !r||r.researchVersion!==9||r.decisionRevision!==5||r.peerSnapshotStatus==='retry_later'&&!!r.peerRetryAt&&Date.now()>=Date.parse(r.peerRetryAt)||r.isin!==identities.get(s)?.isin||!Number.isFinite(t)||t<0||t>=86400000||!!this.token&&priceMissing&&(Date.parse(r.asOf)<this.connectedAt||t>=600000);}).sort((a,b)=>(cachedOnly?Number(!held.has(b)&&reports.get(b)?.marketPrice==null)-Number(!held.has(a)&&reports.get(a)?.marketPrice==null):0)||Number(peerPriority.has(b))-Number(peerPriority.has(a))||(Date.parse(reports.get(a)?.asOf??'')||0)-(Date.parse(reports.get(b)?.asOf??'')||0)||a.localeCompare(b));
      if(!queue.length)return {status:'stopped',reason:'No eligible reports need rebuilding or refresh.',remaining:0};
      type Cached={status:string;at:string;successAt?:string;financials?:IndianFinancials};
      const cacheRows=await this.records.find({key:{$in:queue.map(s=>`secondary-v7:${identities.get(s)!.isin}`)}},{key:1,'data.status':1,'data.at':1,'data.successAt':1,'data.financials.schemaVersion':1,'data.financials.symbol':1}).lean().exec();
      const caches=new Map(cacheRows.map(r=>[r.key,r.data as Cached]));
      const used=await this.read<{count:number}>(`budget:discovery:${this.budgetDay()}`);
      const canFetch=!cachedOnly&&!!this.token&&!!this.config.get<string>('INDIAN_API_KEY')&&(used?.count??0)<this.discoveryLimit();
      const hasCache=(symbol:string)=>{const saved=caches.get(`secondary-v7:${identities.get(symbol)!.isin}`);const age=saved?Date.now()-Date.parse(saved.successAt??saved.at):Infinity;return saved?.financials?.symbol===symbol&&saved.status==='retrieved'&&age>=0&&age<7*86400000;};
      // Always recover usable cache first, with no IndianAPI, filing, news or AI requests.
      const cached=queue.find(hasCache);
      if(cached){const report=await this.runResearch(cached,{discovery:true,cachedOnly:true});return {status:'reviewed',symbol:cached,report,remaining:queue.length-1};}
      if(!canFetch)return {status:'stopped',reason:cachedOnly?'No more usable cached records need rebuilding. Remaining reports require a fresh provider response or identity check. No IndianAPI request sent.':!this.token?'Connect Groww before paid discovery. No new IndianAPI request sent.':'No eligible cached records or discovery budget remaining.',remaining:queue.length};
      // Validate price availability before consuming a paid fundamental request. Do not retry in a loop.
      let symbol='';let quote:number|null=null;
      for(const candidate of queue.slice(0,5)){try{const quotes=await this.groww('live-data/ltp',{segment:'CASH',exchange_symbols:`NSE_${candidate}`});const p=finiteNumber(quotes[`NSE_${candidate}`]);if(p!==null&&p>0){symbol=candidate;quote=p;break;}}catch{/* no paid request on transport/auth failure */}}
      if(!symbol||quote===null)return {status:'stopped',reason:`No usable Groww quote for the next ${Math.min(queue.length,5)} companies. Reconnect or check market-data permissions; no new IndianAPI request sent.`,remaining:queue.length};
      const report=await this.runResearch(symbol,{discovery:true,cachedOnly:false,quote});return {status:'reviewed',symbol,report,remaining:queue.length-1};
    }finally{this.busy=false;}
  }
  async allocation(input:unknown){if(typeof input!=='number'||!Number.isFinite(input)||input<1||input>10000000||Math.round(input*100)!==input*100&&Math.abs(Math.round(input*100)-input*100)>1e-7)throw new BadRequestException('Enter a capital amount from ₹1 to ₹1 crore, with up to two decimals.');
    const [portfolio,records,universe]=await Promise.all([this.read<AllocationPortfolio>('portfolio'),this.records.find({key:/^research:/}).lean().exec(),this.discoveryUniverse()]);const reports=records.map(r=>r.data as DiscoveryReport);const screen=discoveryScreen(reports,universe.symbols,portfolio);const quality=await this.qualityOverview(reports,portfolio);applyQualityAllocationGate(screen.rows,quality);const result=allocationScenario(screen.rows,portfolio,input);const blocked=screen.rows.filter(r=>r.status==='SHORTLIST'&&r.reasons.some(reason=>reason.startsWith('V13 multi-year')));if(blocked.length)result.reasons.push(`Multi-year material/critical risk review: ${blocked.map(r=>r.symbol).join(', ')}.`);return {...result,diagnostics:allocationDiagnostics(screen.rows,portfolio,input,result.lines)};
  }
  private budgetDay() { return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }
  private dailyLimit() { const n=Number(this.config.get<string>('WEALTH_AI_DAILY_LIMIT')??'0'); return Number.isFinite(n)?Math.max(0,Math.min(20,Math.floor(n))):0; }
  private async reserveSearch():Promise<boolean> {
    const limit=this.dailyLimit();if(!limit)return false;
    const key=`budget:search:${this.budgetDay()}`;
    try { await this.records.updateOne({key},{$setOnInsert:{data:{count:0}}},{upsert:true}); } catch(error) { if((error as {code?:number})?.code!==11000)throw error; }
    const result=await this.records.updateOne({key,'data.count':{$lt:limit}},{$inc:{'data.count':1}});
    return result.modifiedCount===1;
  }
  private async recordSearchUsage(day:string,usage:unknown,failed=false){
    const u=usage as {input_tokens?:unknown;output_tokens?:unknown}|null;
    const valid=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)&&n>=0?Math.floor(n):0;
    try{await this.records.updateOne({key:`budget:search:${day}`},{$inc:{'data.inputTokens':valid(u?.input_tokens),'data.outputTokens':valid(u?.output_tokens),'data.failed':failed?1:0}});}catch{console.warn('[Wealth] optional search usage record unavailable');}
  }
  private async runResearch(symbol: string, mode?:{discovery:boolean;cachedOnly:boolean;quote?:number;peerRefresh?:boolean;skipQuote?:boolean;quoteAt?:string;automaticPrimary?:boolean}): Promise<Record<string,unknown>> {
    const asOf=new Date().toISOString();
    let instrument:Instrument|undefined;
    try{instrument=(await this.instrumentMaster()).find(m=>m.symbol===symbol);}catch{throw new ServiceUnavailableException('Instrument master unavailable. Previous research retained.');}
    if(!instrument)throw new BadRequestException('Symbol is not present in the current NSE EQ instrument master.');
    type Secondary={at:string;successAt?:string;status:string;companyName?:string;industry?:string;financials?:IndianFinancials;error?:string;requestRevision?:number;schemaAttempt?:number;peerAttempt?:number};
    // New key invalidates V6's summary-only cache without losing its historical records.
    const secondaryKey=`secondary-v7:${instrument.isin}`;let secondary=await this.read<Secondary>(secondaryKey);
    const indianKey=this.config.get<string>('INDIAN_API_KEY');
    const peerUpgrade=mode?.peerRefresh===true&&!!secondary?.financials&&!Array.isArray(secondary.financials.peers)&&(secondary.peerAttempt!==1||Date.now()-Date.parse(secondary.at)>=6*3600000);
    if(mode?.peerRefresh&&!peerUpgrade)mode={...mode,cachedOnly:true};
    if(indianKey&&!mode?.cachedOnly&&(!secondary||peerUpgrade||(secondary.financials&&((secondary.financials.schemaVersion!==8&&secondary.financials.schemaVersion!==9&&!/\bbanks?\b/i.test(secondary.financials.industry))||(secondary.financials.schemaVersion!==9&&/steel|metal|mining|commodity|cement|oil|gas|coal/i.test(secondary.financials.industry)))&&secondary.schemaAttempt!==9)||(secondary.status!=='retrieved'&&secondary.requestRevision!==1)||(secondary.status==='retrieved'?Date.now()-Date.parse(secondary.successAt??secondary.at)>=7*86400000&&Date.now()-Date.parse(secondary.at)>=6*3600000:Date.now()-Date.parse(secondary.at)>=6*3600000))){
      if(!await this.reserveDiscovery())throw new ServiceUnavailableException('Daily shared IndianAPI request budget exhausted. No paid request sent.');
      try{const host=this.config.get<string>('INDIAN_API_BASE_URL')??'https://stock.indianapi.in';if(!['https://stock.indianapi.in','https://dev.indianapi.in','https://analyst.indianapi.in','https://pro.indianapi.in'].includes(host))throw Error('Unsupported provider host');const raw=await this.provider(`${host}/stock`,{name:symbol},{'X-API-Key':indianKey},'IndianAPI');const financials=normalizeIndian(raw,instrument,asOf,`${host}/stock?name=${encodeURIComponent(symbol)}`);secondary={at:asOf,successAt:asOf,status:'retrieved',requestRevision:1,schemaAttempt:9,peerAttempt:1,companyName:raw.companyName,industry:financials.industry,financials};await this.write(secondaryKey,secondary);}
      catch(error){secondary={...secondary,at:asOf,requestRevision:1,schemaAttempt:9,peerAttempt:1,status:secondary?.financials?(secondary.status==='retrieved'&&secondary.successAt&&Date.now()-Date.parse(secondary.successAt)<7*86400000?'retrieved':'stale'):'unavailable',error:error instanceof Error?error.message.slice(0,150):'Provider error'};await this.write(secondaryKey,secondary);}
    }
    const cacheKey=`filings:${instrument.isin}`;
    type Snapshot={at:string;filings:Filing[];errors:string[];status:string;search?:{responseId:string;status:string;usage:unknown;consultedCount:number;citationCount:number};};
    let snapshot=await this.read<Snapshot>(cacheKey);
    const recent=snapshot&&Date.now()-Date.parse(snapshot.at)<(snapshot.errors.length?6*3600000:7*86400000);
    if(!recent&&!mode?.discovery){
      const errors:string[]=[];const filings:Filing[]=[];let search:Snapshot['search'];
      let links=incidentLinks(symbol);
      try{links=[...new Set([...links,...await fetchNseLinks(symbol,instrument.name)])];if(!links.length)errors.push('NSE listing returned no supported iXBRL HTML links.');}
      catch(error){errors.push(`NSE listing unavailable${axios.isAxiosError(error)?` (HTTP ${error.response?.status??'transport'})`:''}.`);}
      const attempted=new Set<string>();
      const download=async (urls:string[],limit:number)=>{for(const link of urls.filter(x=>!attempted.has(x)).slice(0,limit)){attempted.add(link);try{filings.push(await fetchArchive(link,symbol,instrument.isin));}catch(error){errors.push(`Archive unavailable or unsupported: ${new URL(link).pathname.split('/').pop()?.slice(0,100)} (${axios.isAxiosError(error)?error.response?.status??'transport':error instanceof Error?error.message.slice(0,100):'unknown'}).`);}}};
      await download(links,mode?.automaticPrimary?2:5);
      // Discovery is optional, bounded, and only used when direct acquisition yields no usable facts.
      // Search results identify links; they do not substantiate numerical claims.
      if(!mode?.automaticPrimary&&!filings.length&&!(snapshot?.filings.length)&&!secondary?.financials){
        const searchDay=this.budgetDay();let reserved=false;
        try{if(await this.reserveSearch()){
          reserved=true;const result=await this.ai.searchWealthEvidence(JSON.stringify({symbol,company:instrument.name,isin:instrument.isin,asOf,task:'Find the direct NSE corporate/ixbrl archive URLs for latest consolidated quarterly statements.'}));
          search={responseId:result.responseId,status:result.status??'unknown',usage:result.usage,consultedCount:result.consultedUrls.length,citationCount:result.passages.reduce((n,p)=>n+p.citations.length,0)};
          await this.recordSearchUsage(searchDay,result.usage,result.status!=='completed');reserved=false;
          const fallback=[...new Set([...result.consultedUrls,...result.passages.flatMap(p=>p.citations.map(c=>c.url))].map(archiveUrl).filter((v):v is string=>v!==null))];
          if(!fallback.some(x=>!attempted.has(x)))errors.push('Optional AI discovery returned no new supported filing links.');
          await download(fallback,2);
        }else errors.push('Optional AI source discovery disabled or daily budget exhausted.');}
        catch(error){if(reserved)await this.recordSearchUsage(searchDay,null,true);const e=error as {status?:unknown;code?:unknown;name?:unknown};const status=typeof e?.status==='number'?` HTTP ${e.status}`:'';const code=typeof e?.code==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(e.code)?` ${e.code}`:'';errors.push(`Optional source discovery failed${status}${code} (${error instanceof Error?error.name:'unknown'}).`);}
      }
      const merged=uniqueQuarters([...(snapshot?.filings??[]),...filings]);
      if(merged.conflict)errors.push('Conflicting published quarterly values; reconcile revisions before valuation.');
      if(snapshot?.status==='CONFLICTING_DATA'&&!errors.some(x=>x.startsWith('Conflicting')))errors.push('Conflicting prior revisions remain unresolved.');
      snapshot={at:asOf,filings:merged.rows.slice(0,12),errors,status:errors.some(x=>x.startsWith('Conflicting'))?'CONFLICTING_DATA':filings.length?'PARTIALLY_VERIFIED':merged.rows.length?'STALE':errors.length?'PROVIDER_FAILURE':'INSUFFICIENT_DATA',search};
      await this.write(cacheKey,snapshot);
    }
    const current=snapshot??{at:asOf,filings:[],errors:['Discovery mode: direct filing refresh skipped; manual research can retrieve primary filings.'],status:'INSUFFICIENT_DATA',search:undefined};
    // Current broker price is independent of filing status. Fall back only to a recent portfolio snapshot, explicitly labelled.
    const portfolio=await this.read<{asOf:string;holdings:Holding[];totals:ReturnType<typeof portfolioTotals>}>('portfolio');
    const prior=await this.read<DiscoveryReport & Record<string,unknown>>(`research:${symbol}`);
    const holding=portfolio?.holdings.find(h=>h.symbol===symbol&&h.isin===instrument.isin);
    const total=portfolio?.totals.value;const weight=holding?.value!=null&&total&&total>0?holding.value/total*100:null;
    let marketPrice:number|null=mode?.quote??null;let priceSource=marketPrice!==null?(mode?.quoteAt?`Cached Groww quote ${mode.quoteAt}`:'Groww NSE LTP (retrieval time)'):'Unavailable';
    if(marketPrice===null&&this.token&&!mode?.skipQuote){try{const quotes=await this.groww('live-data/ltp',{segment:'CASH',exchange_symbols:`NSE_${symbol}`});const p=finiteNumber(quotes[`NSE_${symbol}`]);if(p!==null&&p>0){marketPrice=p;priceSource='Groww NSE LTP (retrieval time)';}}catch{/* independent provider */}}
    if(marketPrice===null&&holding?.lastPrice&&portfolio&&Date.now()-Date.parse(portfolio.asOf)>=0&&Date.now()-Date.parse(portfolio.asOf)<86400000){marketPrice=holding.lastPrice;priceSource=`Portfolio snapshot ${portfolio.asOf}`;}
    if((mode?.discovery||mode?.automaticPrimary)&&prior?.isin===instrument.isin){
      const at=brokerQuoteTimestamp(prior,Date.now());
      const snapshotAt=priceSource.startsWith('Portfolio snapshot ')?priceSource.slice('Portfolio snapshot '.length):null;
      if(at&&(marketPrice===null||snapshotAt&&Date.parse(at)>Date.parse(snapshotAt))){marketPrice=prior.marketPrice!;priceSource=`Cached Groww quote ${at}`;}
    }
    const screen=quarterScreen(current.filings,marketPrice);const latest=current.filings[0];
    const trailing=current.status==='CONFLICTING_DATA'?null:trailingScreen(current.filings,marketPrice);
    // Secondary data is cached separately and never promoted to primary-verified facts.
    const secondaryAge=secondary?.successAt?Date.now()-Date.parse(secondary.successAt):Infinity;
    const secondaryScreen=secondary?.financials?indianScreen(secondary.financials,marketPrice,asOf):null;
    const referenceScenario=marketPrice===null&&secondary?.financials&&secondary.financials.providerPrice!==null?indianScreen(secondary.financials,secondary.financials.providerPrice,asOf).scenario:null;
    const usableSecondary=!!secondaryScreen&&secondaryScreen.periodEnd!==null&&!secondaryScreen.conflict;
    type NewsSnapshot={at:string;status:string;items:{title:string;url:string;publishedAt:string|null}[]};
    const newsKey=`news:${instrument.isin}`;let news=await this.read<NewsSnapshot>(newsKey);
    if(!mode?.automaticPrimary&&!mode?.discovery&&this.config.get<string>('WEALTH_NEWS_ENABLED')==='true'&&this.config.get<string>('NEWSDATA_API_KEY')&&(!news||Date.now()-Date.parse(news.at)>(news.status==='retrieved'?48*3600000:6*3600000))){
      try{const payload=await this.provider('https://newsdata.io/api/2/market',{apikey:this.config.get<string>('NEWSDATA_API_KEY')!,q:instrument.name.slice(0,100),country:'in',language:'en'},{},'NewsData');if(payload?.status!=='success'||!Array.isArray(payload.results))throw Error('Unexpected NewsData response');const items=payload.results.slice(0,5).flatMap((x:Record<string,unknown>)=>typeof x.title==='string'&&typeof x.link==='string'&&/^https?:\/\//i.test(x.link)?[{title:x.title.slice(0,300),url:x.link.slice(0,1200),publishedAt:typeof x.pubDate==='string'?x.pubDate.slice(0,100):null}]:[]);news={at:asOf,status:'retrieved',items};await this.write(newsKey,news);}
      catch{news={at:asOf,status:news?.items.length?'stale':'unavailable',items:news?.items??[]};await this.write(newsKey,news);}
    }
    const industry=secondary?.industry??null;const sectorHint=secondaryScreen?.sector.classification??(industry&&/steel|metal|mining|commodity|cement/i.test(industry)?'cyclical':industry&&/bank|finance|lending|nbfc/i.test(industry)?'financial':industry?'unclassified operating sector':'unknown');
    const researchStatus=current.status==='CONFLICTING_DATA'||secondaryScreen?.conflict?'CONFLICTING_DATA':latest&&Date.now()-Date.parse(latest.periodEnd)>200*86400000?'STALE':!latest&&usableSecondary?(secondary?.status==='stale'||secondaryScreen!.stale||secondaryAge>7*86400000?'STALE':'SECONDARY_DATA_AVAILABLE'):current.status;
    const crore=(v:number|null)=>v===null?'not available':`₹${(v/10000000).toLocaleString('en-IN',{maximumFractionDigits:2})} crore`;
    const strengths:string[]=[],risks:string[]=[],missingEvidence:string[]=[];
    if(screen){if(screen.profit!==null&&screen.profit>0)strengths.push(`Reported consolidated quarterly profit: ${crore(screen.profit)}.`);if(screen.profit!==null&&screen.profit<0)risks.push(`Reported consolidated quarterly loss: ${crore(screen.profit)}.`);if(screen.revenue!==null)strengths.push(`Reported quarterly revenue: ${crore(screen.revenue)}.`);if(screen.revenueGrowth!==null){(screen.revenueGrowth>=0?strengths:risks).push(`Comparable quarterly revenue change: ${screen.revenueGrowth.toFixed(1)}%.`);}if(latest.interestCoverage!==null&&latest.interestCoverage<2)risks.push(`Reported interest coverage ${latest.interestCoverage}x; investigate debt servicing.`);if(latest.auditRemark?.toLowerCase().includes('impact of audit qualification'))risks.push('Filing references an audit qualification impact statement; inspect the actual qualification before drawing conclusions.');}
    if(screen?.operatingCashFlow!=null){(screen.operatingCashFlow>0?strengths:risks).push(`Reported period operating cash flow: ${crore(screen.operatingCashFlow)} (${screen.cashFlowPeriodStart??'start not established'} to ${screen.cashFlowPeriodEnd??'end not established'}).`);}
    if(weight!==null&&weight>10)risks.push(`Portfolio concentration ${weight.toFixed(1)}% exceeds the provisional 10% single-company limit. This is an allocation issue, not a sell signal.`);
    missingEvidence.push(sectorHint==='cyclical'?'Mid-cycle earnings/EBITDA, net debt including leases, capacity and commodity-cycle evidence.':(sectorHint==='financial'||sectorHint==='bank')?'Regulatory capital, asset quality, sustainable ROE and book value reconciliation.':'Comparable multi-year cash flows, debt and share-count reconciliation for valuation.');
    if(!screen)missingEvidence.push('Primary consolidated filing not retrieved; third-party records are not independently verified.');
    const ss=secondaryScreen;const showSecondary=usableSecondary&&ss!==null;
    const addTrend=(label:string,v:number|null)=>{if(v!==null)(v>=0?strengths:risks).push(`${label}: ${v.toFixed(1)}% (IndianAPI; not independently verified).`);};
    if(showSecondary){strengths.push(...ss.sector.strengths);risks.push(...ss.sector.risks);missingEvidence.push(...ss.sector.conditions);addTrend('Annual net income change',ss.annualProfitGrowth);addTrend('Quarterly net income YoY',ss.quarterProfitGrowth);addTrend('Quarterly net interest income YoY',ss.quarterNiiGrowth);if(ss.roe!==null)strengths.push(`Calculated trailing ROE: ${ss.roe.toFixed(2)}% (reported net income and average equity).`);}
    // Primary and secondary records are not mixed or declared reconciled. No automatic buy/sell on partial evidence.
    const intrinsic=researchStatus!=='CONFLICTING_DATA'&&secondary?.status==='retrieved'&&secondaryAge<=7*86400000?ss?.scenario??null:null;
    const actionableScreen=!!intrinsic&&researchStatus!=='STALE';
    const turnaroundRisk=showSecondary&&researchStatus==='SECONDARY_DATA_AVAILABLE'&&ss.sector.classification==='turnaround'&&ss.sector.risks.length>0;
    const assessed=actionableScreen||turnaroundRisk;
    const assessment=assessResearch({symbol,isin:instrument.isin,industry:secondary?.industry,asOf,researchVersion:9,researchStatus,marketPrice,priceSource,secondary,secondaryScreen: ss,intrinsic},Date.now());
    const investmentSignal=assessment.fresh==='RESEARCH_CANDIDATE'?'RESEARCH_CANDIDATE':assessment.fresh==='RISK_REVIEW'?'RISK_REVIEW':assessment.fresh==='WAIT_PRICE'||assessment.fresh==='WATCH_ENTRY'||assessment.fresh==='WATCH_PEERS'?'WAIT':'NOT_ASSESSED';
    const verdict=investmentSignal==='RESEARCH_CANDIDATE'?'RESEARCH_CANDIDATE':investmentSignal==='RISK_REVIEW'?'WAIT':investmentSignal;
    const summary=showSecondary?`IndianAPI provides ${ss.annualCount} annual and ${ss.quarterCount} interim income periods. ${ss.quarterProfitGrowth!==null?`Latest quarterly net income changed ${ss.quarterProfitGrowth.toFixed(1)}% YoY. `:''}${intrinsic?`Valuation scenario: ${intrinsic.method}. ${assessment.reasons.join(' ')} Independent evidence and model calibration remain pending.`:turnaroundRisk?'Turnaround risk screen: no new capital pending verification of cash conversion, share dilution and inventory quality. Existing exposure merits review; no sale instruction.':`Available financial trends retained. ${assessment.reasons.join(' ')}`}`:screen?`Reported quarter ended ${screen.periodEnd}: revenue ${crore(screen.revenue)}, profit ${crore(screen.profit)}. Valuation and investment action not yet established.`:'Financial filing retrieval is incomplete. No investment assessment has been made; available portfolio information is retained.';
    const draft:Review={verdict:investmentSignal==='RESEARCH_CANDIDATE'?'RESEARCH_CANDIDATE':assessed||investmentSignal==='RISK_REVIEW'?'WAIT':'INSUFFICIENT_DATA',summary,strengths,risks,missingEvidence,explanation:'Deterministic research; IndianAPI calculations are provisional and not independently verified. No AI reviewer called.',exitReview:false,profitabilityTrend:showSecondary&&ss.quarterProfitGrowth!==null?`Quarterly net income YoY ${ss.quarterProfitGrowth.toFixed(1)}% (secondary)`:screen?.revenueGrowth!=null?`Revenue YoY ${screen.revenueGrowth.toFixed(1)}%`:'Not established',financialQuality:showSecondary?'Structured secondary statements; primary reconciliation pending':screen?'Quarterly filing facts retrieved; cash-flow reconciliation pending':'Not established',governanceRisk:'Not assessed',exitConditions:showSecondary&&ss.bank?['Monitor material deterioration in asset quality, regulatory capital or sustainable profitability; independently verify before acting.']:showSecondary&&ss.sector.classification==='turnaround'?['Monitor sustained operating cash flow, inventory realization, share dilution and debt servicing; verify against primary filings.']:showSecondary&&ss.sector.classification==='cyclical'?['Monitor normalized EBITDA margin, net debt, interest coverage, cash generation and commodity-cycle deterioration; verify against primary filings.']:showSecondary&&ss.sector.classification==='operating'?['Monitor sustained decline in cash conversion, operating margins and revenue growth; verify against primary filings.']:[]};
    if(prior&&prior.researchVersion!==9){await this.write(`historical-research:${symbol}`,prior);}
    const previous=prior&&prior.researchVersion!==9?prior:await this.read<Record<string,unknown>>(`historical-research:${symbol}`);
    const report={symbol,isin:instrument.isin,companyName:instrument.name,industry,asOf,researchVersion:9,decisionRevision:5,peerRetryAt:secondary?.peerAttempt===1&&!Array.isArray(secondary.financials?.peers)&&Number.isFinite(Date.parse(secondary.at))?new Date(Date.parse(secondary.at)+6*3600000).toISOString():null,peerSnapshotStatus:!secondary?.financials?'unavailable':Array.isArray(secondary.financials.peers)?secondary.financials.peers.length?'available':'empty':secondary.peerAttempt===1&&Date.now()-Date.parse(secondary.at)<6*3600000?'retry_later':'missing',researchStatus,investmentSignal,assessment,referenceScenario,historicalReport:previous?{asOf:previous.asOf,verdict:previous.verdict,note:'Earlier research methodology, not revalidated. Historical only.'}:null,verdict,draft,audit:{...draft,summary:'No AI reviewer called.',strengths:[],risks:[],missingEvidence:[]},exitReview:false,marketPrice,priceSource,portfolioWeight:weight,newsStatus:news?.status??'not_requested',news:news?.items??[],classification:sectorHint,valuation:null,intrinsic,screen,trailing,secondary:secondary?{at:secondary.at,successAt:secondary.successAt,status:secondary.status,industry:secondary.industry,error:secondary.error}:null,secondaryScreen,filingDates:current.filings.map(f=>f.periodEnd),sources:[...new Set(['Groww instrument master',...(marketPrice!==null?[priceSource]:[]),...current.filings.map(f=>f.sourceUrl),...(secondary?.financials?[secondary.financials.source]:[])])],web:null,webStatus:'not_required',webError:null,providerDiagnostics:mode?.discovery?[...current.errors,'Market discovery / explicit peer refresh uses cached filings only; manual research can refresh primary evidence.']:current.errors,financialRetrievedAt:snapshot?.at??null,searchUsage:current.search??null,limitations:['Direct NSE rendered iXBRL table subset; not a full XBRL taxonomy parser.','Bank, operating-business and cyclical scenarios are illustrative and use secondary data; no buy or sell signal is issued without further verification.','Turnaround businesses receive a cash-flow/dilution risk screen; cyclical multiples are illustrative; non-bank lender sensitivities and growth-business market hurdles are research cross-checks, not allocation valuations.','AI source discovery, if enabled, finds links only. No financial facts inferred from AI output.','Previous V5 reports are archived, not treated as verified financial evidence.']};
    await this.write(`research:${symbol}`,report);
    // Capture an immutable first observed signal per ISIN/day/revision. No extra provider calls.
    try{await this.captureValidation(report);}catch{console.warn('[Wealth] Validation capture unavailable');}
    return report;
  }
  private async captureValidation(r:DiscoveryReport){
    const now=Date.now(),quoteAt=brokerQuoteTimestamp(r,now);
    if(!quoteAt||!financialEvidence(r,now)||!r.intrinsic||r.intrinsic.metric?.periodEnd!==r.secondaryScreen?.periodEnd||!r.isin||r.marketPrice==null||!Number.isFinite(r.intrinsic.base)||r.intrinsic.base<=0||r.decisionRevision!==5)return false;
    const observedAt=new Date(now).toISOString(),day=this.budgetDay(),assessment=assessResearch(r,now);
    const observation={symbol:r.symbol,isin:r.isin,observedAt,day,quoteAt,availableAt:r.secondary?.successAt,periodEnd:r.secondaryScreen?.periodEnd,model:r.intrinsic.method,sector:r.secondaryScreen?.sector?.classification,revision:r.decisionRevision,price:r.marketPrice,base:r.intrinsic.base,entry:r.intrinsic.entry,assessment:assessment.fresh,qualityPassed:validationQuality(r,now),evidence:r.researchStatus,indexSnapshot:this.universeCache?{provider:this.universeCache.provider??null,sourceAt:this.universeCache.sourceAt??null,fetchedAt:new Date(this.universeCache.at).toISOString(),matchedMember:this.universeCache.symbols.includes(r.symbol),local:!!this.universeCache.local}:null};
    const key=`validation:observation:${day}:${r.isin}:${r.decisionRevision??0}`;
    try{const result=await this.records.updateOne({key},{$setOnInsert:{data:observation}},{upsert:true});return result.upsertedCount===1;}catch(e){if((e as {code?:number})?.code!==11000)throw e;return false;}
  }
  async recordValidationSignals(){const rows=await this.records.find({key:/^research:/}).limit(600).lean().exec();let captured=0;for(const row of rows)if(await this.captureValidation(row.data as DiscoveryReport))captured++;return {captured,reviewed:rows.length,note:"Current observations only; no historical reconstruction or provider calls."};}
  async validationObservations(){const rows=await this.records.find({key:/^validation:observation:/}).sort({key:-1}).limit(500).lean().exec();return {observations:rows.map(r=>r.data),note:'Latest 500 first-observed daily research signals; no historical reconstruction, executions or realized returns.'};}
  async replayValidation(input:unknown){
    let dataset:ReturnType<typeof parseReplay>;try{dataset=parseReplay(input);}catch(e){throw new BadRequestException(e instanceof Error?e.message:'Invalid validation dataset');}
    const result={...evaluateReplay(dataset),evaluatedAt:new Date().toISOString(),datasetHash:createHash('sha256').update(JSON.stringify(dataset)).digest('hex')};await this.write('validation:replay:latest',{result,dataset});return result;
  }

}
