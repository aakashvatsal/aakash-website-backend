import { MediaStudioService } from './media-studio.service';
import { studioBuildSlots, StudioSlot } from './media-studio-policy';
import { WEIGHTS, reviewDigest } from './media-brand-intelligence';
const date='2026-11-04';
const active=Array.from({length:5},(_,i)=>({key:`series_${i}`,name:`Series ${i}`,channels:['instagram','youtube','linkedin','x','whatsapp']}));
const slots=studioBuildSlots(date,active);
const subjects=['Sundial shadows','Paper bridge','Lunar orbit','Chess endgame','Coffee filter'];
const review={dimensions:Object.fromEntries(Object.keys(WEIGHTS).map(k=>[k,9.2])),issues:[],hardBlocks:[],explanation:'A specific audience payoff.'};
function idea(s:StudioSlot){const n=slots.findIndex(x=>x.id===s.id);const subject=s.seriesKey==='calendar-travel-diary'?['Travel packing','Airport layover','Hotel scenery','Travel food market','Train ride'][n]??'Travel scenery':subjects[n]||'Wind direction';return {title:subject,hook:`How does ${subject} change what we notice?`,alternateHook:`Compare the two versions of ${subject}`,premise:`A comparison of ${subject} using real objects and an explicit method`,mechanism:'demonstration',payoff:`A visible comparison using ${subject}`,visual:`Film ${subject}`,audienceReason:`Understand ${subject}`,sourceMode:'proposal',evidenceId:''};}
function setup(){let stored:any={};let current:StudioSlot;const ledger:any[]=[];let failureId='';let finalFail=false;const days:any={db:{collection:()=>({createIndex:async()=> 'unique_media_hook_keys',find:()=>({toArray:async()=>ledger}),insertOne:async(doc:any)=>{if(ledger.some(old=>old.keys.some((key:string)=>doc.keys.includes(key))))throw Object.assign(Error('duplicate'),{code:11000});ledger.push(doc);}})},find:()=>({select:()=>({lean:async()=>stored.date?[stored]:[]})}),findOne:()=>({lean:async()=>stored.date?stored:null}),updateOne:async(_:any,u:any)=>{if(u.$set)stored={...stored,...u.$set,date};if(u.$push?.creativeMemory)stored.creativeMemory=[...(stored.creativeMemory??[]),...u.$push.creativeMemory.$each];if(u.$push?.supersededDrafts)stored.supersededDrafts=[...(stored.supersededDrafts??[]),...u.$push.supersededDrafts.$each];}};
const ai=jest.fn(async(p:any)=>{const input=JSON.parse(p.input);if(input.slot)current=input.slot;const c=input.concept??idea(current);const local=input.editorialCalendar?.travelLocations?.[0];if(local&&p.name==='brand_native_episode_v2'){const subject=local.city+' '+c.title;c.title=subject;c.hook='Discover '+subject+' on a future trip';c.alternateHook='Explore the local character of '+subject;c.visual='Show a public location';}let data:any;
 if(p.name==='brand_native_episode_v2'){if(current.id===failureId)throw new Error('max_output_tokens outputTokens=4000 reasoningTokens=4000');data={posts:[{slotId:current.id,title:c.title,hook:c.hook,hookAlternatives:[c.alternateHook],premise:c.premise,payoff:c.payoff,sourceMode:c.sourceMode,researchSourceIds:local?['0']:[],copy:'Compare two approaches before deciding which is clearer.',script:Array.from({length:15},(_,i)=>`Example ${i} demonstrates the method.`).join(' '),shotLocation:'Desk',shotList:[1,2,3].map(i=>({time:String(i),shot:'Example',direction:'Film the comparison',spokenLine:''})),slides:[{headline:c.title,copy:'Compare two versions before choosing.',visual:c.visual}],cover:c.title,caption:'A proposed comparison.',hashtags:[],pinnedComment:'Which works?',evidenceId:'',storyArc:c.premise}]};}else if(p.name==='brand_final_editor_v1'){if(finalFail)throw new Error('editor unavailable');data=review;}
 return {data,usage:{inputTokens:50,outputTokens:100,reasoningTokens:10}};});
 const service=new MediaStudioService(days,{find:()=>({select:()=>({lean:async()=>[]})})} as any,{} as any,{} as any,{} as any,{generateStructuredResponse:ai} as any,{activePortfolio:async()=>active} as any,{} as any);
 jest.spyOn(service as any,'context').mockResolvedValue({evidence:[],hobbies:[],companies:[],voice:''});jest.spyOn(service as any,'recentCopy').mockResolvedValue([]);jest.spyOn(service as any,'ensureDate').mockImplementation(()=>{});
 return {service,ai,ledger,get stored(){return stored;},fail(id:string){failureId=id;},failEditor(){finalFail=true;}};}
describe('Brand Studio history-aware native generation recovery',()=>{
 it('checkpoints completed native writing and records token failure without asking for personal info',async()=>{const f=setup();f.fail(slots[1].id);await f.service.generateDate(date);expect(f.stored.posts[0].slides[0].copy).toContain('Compare');expect(f.stored.posts[0].script).toBe('');expect(f.stored.posts[1].status).toBe('writing_failed');expect(f.stored.generationUsage.reasoningTokens).toBeGreaterThanOrEqual(4000);expect(f.stored.creativeMemory.length).toBeGreaterThan(0);});
 it('preserves completed writing when the final editor is unavailable',async()=>{const f=setup();f.failEditor();await f.service.generateDate(date);expect(f.stored.posts[0].slides.length).toBe(1);expect(f.stored.posts[0].status).toBe('needs_review');expect(f.stored.posts[0].editorial.pass).toBe(false);expect(f.stored.posts[0].reason).toContain('editor unavailable');});
 it('does not regenerate complete writing on fill',async()=>{const f=setup();await f.service.generateDate(date);const before=f.ai.mock.calls.length;await f.service.generateDate(date);expect(f.ai.mock.calls.length).toBe(before);});
 it('preserves ready writing on explicit rewrite',async()=>{const f=setup();await f.service.generateDate(date);const first=f.stored.posts[0];first.status='ready';first.ownerApprovedDigest=reviewDigest(first);const title=first.title;await f.service.generateDate(date,true);expect(f.stored.posts[0].title).toBe(title);expect(f.stored.posts[0].status).toBe('ready');});
 it('legacy ready without owner confirmation is eligible for regeneration and not counted approved',async()=>{const f=setup();await f.service.generateDate(date);const first=f.stored.posts[0];first.status='ready';delete first.ownerApprovedDigest;delete first.concept;delete first.brandReview;const before=f.ai.mock.calls.length;const result=await f.service.generateDate(date,true);expect(f.ai.mock.calls.length).toBeGreaterThan(before);expect(result.ready).toBe(0);expect(f.stored.posts[0].status).toBe('writing_failed');expect(f.stored.posts[0].title).toBe('');expect(f.stored.supersededDrafts.some((x:any)=>x.post.title===first.title)).toBe(true);});
 it('surfaces a safe new below-target draft and archives the original without approving it',async()=>{const f=setup();await f.service.generateDate(date);const first=f.stored.posts[0];const oldTitle=first.title;const freshHook='Can a folded paper fan change how a desk looks?';const fresh={...first,title:'A fresh visual question',hook:freshHook,hookAlternatives:['A paper fan reveals an unexpected pattern of folds.'],slides:[{headline:freshHook,copy:'Compare the folds from two angles.',visual:'Paper fan on desk'}],concept:{...first.concept,title:'A fresh visual question',hook:freshHook,alternateHook:'A paper fan reveals an unexpected pattern of folds.',premise:'A paper fan comparison.',payoff:'Show the pattern from two angles.',hookPlanId:'episode:direct:fresh-paper-fan'},status:'needs_review',editorial:{...first.editorial,pass:false,score:8.5,issues:['Payoff needs sharper wording']},brandReview:{...first.brandReview,hardBlocks:[]}};jest.spyOn(f.service as any,'createBrandPackage').mockImplementation(async(slot:StudioSlot)=>{if(slot.id===first.id)return fresh;throw Error('no candidate');});await f.service.generateDate(date,true);expect(f.stored.posts[0].title).toBe(fresh.title);expect(f.stored.posts[0].editorial.pass).toBe(false);expect(f.stored.supersededDrafts[0].post.title).toBe(oldTitle);});
 it('enforces call budget across writing and review',async()=>{const previous=process.env.HSAKAA_MEDIA_STUDIO_MAX_CALLS_PER_DAY;process.env.HSAKAA_MEDIA_STUDIO_MAX_CALLS_PER_DAY='1';try{const f=setup();await f.service.generateDate(date);expect(f.ai).toHaveBeenCalledTimes(0);expect(f.stored.posts.every((p:any)=>p.status==='writing_failed')).toBe(true);}finally{if(previous===undefined)delete process.env.HSAKAA_MEDIA_STUDIO_MAX_CALLS_PER_DAY;else process.env.HSAKAA_MEDIA_STUDIO_MAX_CALLS_PER_DAY=previous;}});
 it('targeted generation preserves every other slot and reports only the actual new draft',async()=>{
   const f=setup();await f.service.generateDate(date);const first=f.stored.posts[0];const untouched=JSON.stringify(f.stored.posts.slice(1));
   const hook='What changes when a paper lantern is lit from below?';const replacement={...first,title:'A new targeted visual puzzle',hook,hookAlternatives:['The light below a paper lantern reveals a different pattern.'],slides:[{headline:hook,copy:'Compare the pattern with light from above.',visual:'Paper lantern on desk'}],concept:{...first.concept,title:'A new targeted visual puzzle',hook,alternateHook:'The light below a paper lantern reveals a different pattern.',premise:'A lighting comparison.',payoff:'Compare two directions of light.',hookPlanId:'episode:direct:fresh-light'},status:'needs_review',editorial:{...first.editorial,pass:false,score:8.5,issues:['Sharpen payoff']},brandReview:{...first.brandReview,hardBlocks:[]}};
   const create=jest.spyOn(f.service as any,'createBrandPackage').mockResolvedValue(replacement);
   const result=await f.service.generateDate(date,true,{id:first.id,brief:'A concrete design comparison'});
   expect(create).toHaveBeenCalledTimes(1);expect(create.mock.calls[0][8]).toBe('A concrete design comparison');
   expect(f.stored.posts[0].title).toBe(replacement.title);expect(JSON.stringify(f.stored.posts.slice(1))).toBe(untouched);expect(result.newDrafts).toBe(1);
 });
 it('targeted regeneration refuses to replace owner-approved content before AI calls',async()=>{
   const f=setup();await f.service.generateDate(date);const first=f.stored.posts[0];first.status='ready';first.ownerApprovedDigest=reviewDigest(first);const before=f.ai.mock.calls.length;
   await expect(f.service.generateDate(date,true,{id:first.id,brief:''})).rejects.toThrow('protected');expect(f.ai.mock.calls.length).toBe(before);
 });
});

describe('Explicit regeneration never restores an old unapproved draft',()=>{
 it('archives the original and exposes a failed replacement, leaving other slots untouched',async()=>{
 const f=setup();await f.service.generateDate(date);const first=f.stored.posts[0];const untouched=JSON.stringify(f.stored.posts.slice(1));
 jest.spyOn(f.service as any,'createBrandPackage').mockRejectedValue(Error('No distinct draft passed opening validation'));
 const result=await f.service.generateDate(date,true,{id:first.id,brief:''});
 expect(f.stored.posts[0]).toMatchObject({title:'',hook:'',status:'writing_failed'});
 expect(f.stored.posts[0].reason).toContain('No distinct draft');expect(result.archived).toBe(1);
 expect(f.stored.supersededDrafts[0].post.hook).toBe(first.hook);expect(JSON.stringify(f.stored.posts.slice(1))).toBe(untouched);
 });
 it('archives unsupported replacement rather than displaying original as successful writing',async()=>{
 const f=setup();await f.service.generateDate(date);const first=f.stored.posts[0];
 const replacement={...first,title:'Unsupported replacement',reason:'Unsupported specific training details in the copy',editorial:{...first.editorial,pass:false,issues:['Unsupported specific training details in the copy']},brandReview:{...first.brandReview,hardBlocks:['Unsupported specific training details in the copy']}};
 jest.spyOn(f.service as any,'createBrandPackage').mockResolvedValue(replacement);
 const result=await f.service.generateDate(date,true,{id:first.id,brief:''});
 expect(result.newDrafts).toBe(0);expect(result.archived).toBe(1);expect(f.stored.posts[0].status).toBe('writing_failed');expect(f.stored.posts[0].title).toBe('');
 expect(f.stored.supersededDrafts).toHaveLength(2);expect(f.stored.supersededDrafts[1].attemptOnly).toBe(true);
 });
});

it('archives all eligible old drafts before the first regeneration request',async()=>{const f=setup();await f.service.generateDate(date);const previous=f.stored.posts.map((p:any)=>p.hook);let inspected=false;const original=f.ai.getMockImplementation()!;f.ai.mockImplementation(async(p:any)=>{if(!inspected){inspected=true;expect(f.stored.status).toBe('generating');expect(f.stored.posts.every((p:any)=>p.title===''&&p.reason.includes('Queued'))).toBe(true);expect(f.stored.supersededDrafts.map((p:any)=>p.post.hook)).toEqual(previous);}return original(p);});await f.service.generateDate(date,true);expect(inspected).toBe(true);});

it('retry of a missing pack receives its saved rejection and preserves all three completed siblings',async()=>{
  const f=setup();await f.service.generateDate(date);
  const target=f.stored.posts.find((p:any)=>p.format==='short');
  const reason='Unsupported specific personal details: named dogs and personalities without evidence';
  const fresh={...target};
  Object.assign(target,{title:'',hook:'',hookAlternatives:[],script:'',concept:undefined,brandReview:undefined,status:'writing_failed',reason});
  const siblings=JSON.stringify(f.stored.posts.filter((p:any)=>p.id!==target.id));
  const create=jest.spyOn(f.service as any,'createBrandPackage').mockResolvedValue(fresh);
  await f.service.generateDate(date);
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0][10]).toEqual([reason]);
  expect(JSON.stringify(f.stored.posts.filter((p:any)=>p.id!==target.id))).toBe(siblings);
  expect(f.stored.posts.find((p:any)=>p.id===target.id).title).toBe(fresh.title);
});

it('allows a below-target editorial recovery even when multiple slots remain, if all minimum budgets fit',async()=>{
  const f=setup();
  const previous=process.env.HSAKAA_MEDIA_STUDIO_MAX_CALLS_PER_DAY;
  const previousBudget=process.env.HSAKAA_MEDIA_STUDIO_OUTPUT_TOKEN_BUDGET;
  process.env.HSAKAA_MEDIA_STUDIO_MAX_CALLS_PER_DAY='18';
  process.env.HSAKAA_MEDIA_STUDIO_OUTPUT_TOKEN_BUDGET='150000';
  try{
    const original=(f.service as any).createBrandPackage.bind(f.service);
    let checked=false;
    jest.spyOn(f.service as any,'createBrandPackage').mockImplementation(async(...args:any[])=>{
      if(!checked){checked=true;expect(args[9](2,9500,false)).toBe(true);}
      return original(...args);
    });
    await f.service.generateDate(date);
    expect(checked).toBe(true);
  }finally{
    if(previous===undefined)delete process.env.HSAKAA_MEDIA_STUDIO_MAX_CALLS_PER_DAY;else process.env.HSAKAA_MEDIA_STUDIO_MAX_CALLS_PER_DAY=previous;
    if(previousBudget===undefined)delete process.env.HSAKAA_MEDIA_STUDIO_OUTPUT_TOKEN_BUDGET;else process.env.HSAKAA_MEDIA_STUDIO_OUTPUT_TOKEN_BUDGET=previousBudget;
  }
});

it('injects a day-specific calendar into the actual writer and editor without private trip details',async()=>{
  const f=setup();
  const calendar={occasions:[{title:'Custom public festival',date,phase:'on_day',tentative:false}],travelThemes:['business'],publicThemes:['Creative remote work'],timeAway:true,travelActive:true,holidayTheme:false};
  Object.assign(f.service,{lifeCalendar:{day:jest.fn().mockResolvedValue(calendar)}});
  await f.service.generateDate(date);
  const inputs=f.ai.mock.calls.map(([p])=>({name:p.name,input:JSON.parse(p.input)}));
  expect(inputs.find(i=>i.name==='brand_native_episode_v2')?.input.editorialCalendar).toEqual(expect.objectContaining({role:'primary',occasions:calendar.occasions,travelThemes:['business']}));
  expect(inputs.find(i=>i.name==='brand_final_editor_v1')?.input.editorialCalendar).toEqual(expect.objectContaining({role:'primary',publicThemes:['Creative remote work']}));
  expect(f.stored.posts[0].calendarContextKey).toMatch(/^[a-f0-9]{64}$/);
  expect(inputs.filter(i=>i.name==='brand_native_episode_v2'&&i.input.slot.seriesKey==='calendar-travel-diary').length).toBeGreaterThan(1);

});

it('Fill Missing refreshes completed stale drafts when a travel event is added and preserves owner-approved work',async()=>{
  const f=setup();await f.service.generateDate(date);
  const first=f.stored.posts[0];first.status='ready';first.ownerApprovedDigest=reviewDigest(first);
  const protectedDigest=reviewDigest(first);
  const calendar={occasions:[],travelThemes:['leisure'],publicThemes:[],timeAway:true,travelActive:true,holidayTheme:false};
  Object.assign(f.service,{lifeCalendar:{day:jest.fn().mockResolvedValue(calendar)}});
  await f.service.generateDate(date);
  expect(reviewDigest(f.stored.posts.find((p:any)=>p.id===first.id))).toBe(protectedDigest);
  expect(f.stored.supersededDrafts.length).toBeGreaterThan(0);
  expect(f.stored.posts.filter((p:any)=>p.seriesKey==='calendar-travel-diary').length).toBeGreaterThanOrEqual(2);
});


it('researches a public city once per day, passes citations to each local writer and stores selected sources',async()=>{
 const f=setup();
 const location={city:'Gangtok',region:'Sikkim',country:'India',publicPlace:'MG Marg'};
 const calendar={occasions:[],travelThemes:['leisure'],publicThemes:[],timeAway:true,travelActive:true,holidayTheme:false,travelLocations:[location]};
 Object.assign(f.service,{lifeCalendar:{day:jest.fn().mockResolvedValue(calendar)}});
 const facts='MG Marg in Gangtok is a pedestrian public street lined with local shops and cafes.';
 const research=jest.fn(async()=>({passages:[{text:facts,citations:[{start:0,end:facts.length,title:'Tourism',url:'https://example.org/tourism'}]}],usage:{input_tokens:100,output_tokens:200}}));
 Object.assign((f.service as any).ai,{searchCorporateResearch:research});
 await f.service.generateDate(date);
 expect(research).toHaveBeenCalledTimes(1);
 expect(research).toHaveBeenCalledWith(expect.stringContaining('Gangtok'),'travel');
 const calls=f.ai.mock.calls.map(([p])=>({name:p.name,input:JSON.parse(p.input)})).filter(i=>i.name==='brand_native_episode_v2'&&i.input.slot.seriesKey==='calendar-travel-diary');
 expect(calls.length).toBeGreaterThan(1);
 expect(calls.every(i=>i.input.researchSources[0]?.url==='https://example.org/tourism')).toBe(true);
 expect(f.stored.posts.some((p:any)=>p.concept?.researchSources?.[0]?.url==='https://example.org/tourism')).toBe(true);
});
