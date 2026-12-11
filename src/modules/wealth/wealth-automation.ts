// IST calendar slots; each slot is claimed once in MongoDB, not per browser session.
export const automationSlots=['research','morning','midday','close','briefing'] as const;
export type AutomationSlot=typeof automationSlots[number];
export function dueSlot(now:Date):AutomationSlot|null {
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short'}).formatToParts(now);
 const get=(k:string)=>parts.find(p=>p.type===k)?.value??'';const minutes=Number(get('hour'))*60+Number(get('minute'));const weekend=['Sat','Sun'].includes(get('weekday'));
 if(minutes>=1020)return 'briefing';
 if(weekend)return minutes>=540&&minutes<1020?'research':null;
 if(minutes>=945)return 'close';if(minutes>=750)return 'midday';if(minutes>=570)return 'morning';if(minutes>=540)return 'research';return null;
}
export type ResearchItem={symbol:string;held:boolean;inUniverse:boolean;reviewed:boolean;at?:string;successAt?:string;status?:string;peerMissing?:boolean;priority?:boolean};
export function planResearch(items:ResearchItem[],remaining:number,now:number){
 const cap=Math.max(0,Math.min(10,Math.floor(remaining)));const age=(s?:string)=>s&&Number.isFinite(Date.parse(s))?now-Date.parse(s):Infinity;
 const ready=items.filter(x=>age(x.at)>=6*3600000);const oldest=(a:ResearchItem,b:ResearchItem)=>(Date.parse(a.at??'')||0)-(Date.parse(b.at??'')||0)||a.symbol.localeCompare(b.symbol);
 const newItems=ready.filter(x=>!x.held&&x.inUniverse&&!x.reviewed).sort(oldest);
 const refresh=ready.filter(x=>(x.held||x.inUniverse&&x.reviewed)&&(x.status!=='retrieved'||age(x.successAt)>=7*86400000)).sort((a,b)=>Number(b.held)-Number(a.held)||oldest(a,b));
 const peers=ready.filter(x=>x.peerMissing&&x.status==='retrieved'&&age(x.successAt)<7*86400000).sort((a,b)=>Number(b.priority)-Number(a.priority)||Number(b.held)-Number(a.held)||oldest(a,b));
 const seen=new Set<string>();const result:{symbol:string;kind:'new'|'refresh'|'peer'}[]=[];
 const take=(rows:ResearchItem[],n:number,kind:'new'|'refresh'|'peer')=>{for(const x of rows){if(n<=0||result.length>=cap)break;if(seen.has(x.symbol))continue;seen.add(x.symbol);result.push({symbol:x.symbol,kind});n--;}};
 take(newItems,5,'new');take(refresh,3,'refresh');take(peers,2,'peer');take(newItems,cap,'new');take(refresh,cap,'refresh');take(peers,cap,'peer');return result;
}
export type AutomationRun={slot:AutomationSlot;day:string;startedAt:string;finishedAt?:string;status:'running'|'completed'|'partial'|'failed';notes:string[];reviewed?:number;requests?:number};
