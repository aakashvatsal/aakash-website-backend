import { preflightHook, type HookMemory, type HookPlan } from './media-hook-planner';
import { streamHistory } from './media-brand-intelligence';
import { studioFingerprint, type StudioSlot } from './media-studio-policy';

const textFields=['title','hook','alternateHook','premise','mechanism','payoff','visual','audienceReason','evidenceId'];
export const NEXT_EPISODE_SCHEMA={type:'object',additionalProperties:false,required:['concepts'],properties:{concepts:{type:'array',items:{type:'object',additionalProperties:false,required:[...textFields,'sourceMode','researchSourceIds'],properties:{...Object.fromEntries(textFields.map(k=>[k,{type:'string'}])),sourceMode:{type:'string',enum:['experience','proposal','opinion','education','entertainment']},researchSourceIds:{type:'array',items:{type:'string'}}}}}}};
const openingList=(h:HookMemory)=>[h.hook,h.concept?.hook,h.concept?.alternateHook,...(h.hookAlternatives??[])].filter((s):s is string=>typeof s==='string'&&!!s.trim());
const short=(v:unknown,n:number)=>typeof v==='string'?v.trim().slice(0,n):'';
const unique=(values:string[])=>[...new Map(values.filter(Boolean).map(v=>[studioFingerprint(v),v])).values()];

/** Compact chronological series coverage, distinct from failed attempts. Never treat an unpublished draft as an experienced event. */
export function seriesMemoryBrief(slot:StudioSlot,memory:readonly HookMemory[],maxChars=22000){
  const same=streamHistory(slot,memory);
  const hooks=unique(same.flatMap(openingList));
  const seen=new Set<string>();
  const episodes=same.filter(h=>!h.attemptOnly&&(h.title||h.hook)).sort((a,b)=>(a.date??'').localeCompare(b.date??'')).filter(h=>{
    const key=studioFingerprint(h.hook||h.title||'');if(!key||seen.has(key))return false;seen.add(key);return true;
  }).map(h=>({date:h.date||'unknown',title:short(h.title,150),opening:short(h.hook,180),premise:short(h.concept?.premise||h.copy,180),payoff:short(h.concept?.payoff,120),status:h.date&&h.date<slot.date?'previous planned/published installment':'current or future draft; exclude, do not advance from it'}));
  const ordered=unique([...same].sort((a,b)=>(b.date??'').localeCompare(a.date??'')).flatMap(openingList));
  const excludedHooks:string[]=[];let used=0;
  // Full known hooks when small enough; recent-first if a long-running series exceeds the prompt cap.
  for(const hook of ordered){const h=short(hook,240);const size=JSON.stringify(h).length+1;if(used+size>maxChars)break;excludedHooks.push(h);used+=size;}
  const coveredTopics:string[]=[];let topicChars=0;
  for(const topic of unique([...episodes].reverse().map(e=>[e.title,e.premise].filter(Boolean).join(' | ')))){const n=JSON.stringify(topic).length+1;if(topicChars+n>10000)break;coveredTopics.push(topic);topicChars+=n;}
  return {seriesHistory:{seriesKey:slot.seriesKey,platform:slot.platform,coveredTopics,priorInstallments:[...episodes.filter(e=>e.date!=='unknown'&&e.date<slot.date).slice(-18),...episodes.filter(e=>e.date==='unknown'||e.date>=slot.date).slice(0,6)],excludedHooks,knownHookCount:hooks.length,includedHookCount:excludedHooks.length,olderHooksStillCheckedLocally:excludedHooks.length<hooks.length}};
}

export function episodeNoveltyIssues(plan:HookPlan,slot:StudioSlot,memory:readonly HookMemory[]){
  // Compare only the same series on the same platform. Ordinary question forms are not duplicates.
  const scoped=streamHistory(slot,memory).map(h=>({...h,date:'',...(plan.hookPlanId.startsWith('episode:direct:')&&!slot.countryEpisode?{attemptOnly:true}:{})}));
  return [...new Set(preflightHook(plan,slot,scoped))];
}
