import { WORLD_COUNTRIES, nextWorldEpisode, planWorldSlots, worldProgress, WORLD_LANES } from './media-world-series';
import { studioAddDays, studioBuildSlots } from './media-studio-policy';

describe('World A to Z four-part publication-driven itinerary',()=>{
  const today='2026-12-10';
  const active=[{key:'world-a-to-z',name:'World A to Z',channels:['instagram','youtube']},{key:'other',name:'Other',channels:['instagram','youtube','x','linkedin','whatsapp']}];
  const week=()=>Array.from({length:7},(_,i)=>{const date=studioAddDays(today,i);return {date,slots:studioBuildSlots(date,active),existing:[] as ReturnType<typeof studioBuildSlots>,lockedIds:new Set<string>()};});
  const publication=(part:number,day=0,country='Afghanistan',number=1,deliveryStatus='published')=>({metadata:{countryEpisode:{number,country,part}},publishedAt:new Date(`${studioAddDays(today,day)}T10:00:00Z`),deliveryStatus});
  it('covers all 195 countries and four editorial lanes',()=>{
    expect(WORLD_COUNTRIES).toHaveLength(195);expect(new Set(WORLD_COUNTRIES).size).toBe(195);
    expect(WORLD_COUNTRIES).toEqual([...WORLD_COUNTRIES].sort((a,b)=>a.localeCompare(b,'en')));
    expect(WORLD_COUNTRIES.slice(0,4)).toEqual(['Afghanistan','Albania','Algeria','Andorra']);expect(WORLD_COUNTRIES.at(-1)).toBe('Zimbabwe');expect(WORLD_LANES).toHaveLength(4);
  });
  it('assigns four unique substantive posts without adding any slots',()=>{
    const days=week(),plan=planWorldSlots(days,active,[],today);
    const posts=[...plan.values()].flat().filter(p=>p.countryEpisode);
    expect(posts.map(p=>p.countryEpisode?.part)).toEqual([1,2,3,4]);expect(new Set(posts.map(p=>p.date)).size).toBe(4);
    expect(posts.every(p=>p.countryEpisode?.country==='Afghanistan'&&p.format!=='story')).toBe(true);
    for(const day of days)expect(plan.get(day.date)?.map(p=>p.id)).toEqual(day.slots.map(p=>p.id));
  });
  it('retains assignments after refreshing and respects protected slots',()=>{
    const days=week(),first=planWorldSlots(days,active,[],today);for(const day of days)day.existing=first.get(day.date)!;
    expect(planWorldSlots(days,active,[],today)).toEqual(first);
    const locked=days[0].existing.find(p=>p.countryEpisode)!;days[0].lockedIds.add(locked.id);
    expect(planWorldSlots(days,active,[],today).get(today)?.find(p=>p.id===locked.id)).toEqual(locked);
  });
  it('requires all four distinct, dated, confirmed publications and seven days before the next country',()=>{
    expect(nextWorldEpisode([],today)).toEqual({number:1,country:'Afghanistan',part:1,dueDate:today});
    expect(nextWorldEpisode([publication(1),publication(1),publication(3)],today)?.part).toBe(2);
    expect(nextWorldEpisode([publication(1),publication(2),publication(3),publication(4,4)],today)).toEqual({number:2,country:'Albania',part:1,dueDate:'2026-12-17'});
    expect(nextWorldEpisode([publication(1),publication(2),publication(3),publication(4,9)],today)?.dueDate).toBe('2026-12-20');
    expect(nextWorldEpisode([publication(1),publication(2),publication(3),{metadata:publication(4).metadata}],today)?.part).toBe(4);
  });
  it('counts legacy confirmed publication as part one, not the entire country',()=>{
    const old={metadata:{countryEpisode:{number:1,country:'Afghanistan'}},publishedAt:new Date(`${today}T10:00:00Z`)};
    expect(worldProgress([old],today)?.completed).toEqual([1]);
    expect(nextWorldEpisode([old],today)?.part).toBe(2);
  });
  it('does not allocate a part already handed to production and does not advance from pending or cancelled publications',()=>{
    const plan=planWorldSlots(week(),active,[publication(1,0,'Afghanistan',1,'scheduled'),publication(2,0,'Afghanistan',1,'cancelled')],today);
    expect([...plan.values()].flat().flatMap(p=>p.countryEpisode?[p.countryEpisode.part]:[])).toEqual([2,3,4]);
    const all=planWorldSlots(week(),active,[1,2,3,4].map(p=>publication(p,0,'Afghanistan',1,'scheduled')),today);
    expect([...all.values()].flat().some(p=>p.countryEpisode)).toBe(false);
  });
  it('does not skip missing countries or parts and stops only at 780 dated publications',()=>{
    expect(nextWorldEpisode([publication(1,0,'Albania',2)],today)?.country).toBe('Afghanistan');
    expect(nextWorldEpisode(WORLD_COUNTRIES.flatMap((country,i)=>[1,2,3,4].map(part=>publication(part,0,country,i+1))),today)).toBeUndefined();
  });
});
