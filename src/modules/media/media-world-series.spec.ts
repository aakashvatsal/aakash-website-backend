import { WORLD_COUNTRIES, nextWorldEpisode, assignWorldEpisode } from './media-world-series';
import { studioBuildSlots } from './media-studio-policy';

describe('World A to Z publication-driven itinerary',()=>{
  const today='2026-12-06';
  const active=[{key:'world-a-to-z',name:'World A to Z',channels:['instagram','youtube']},{key:'other',name:'Other',channels:['instagram','youtube','x','linkedin','whatsapp']}];
  it('includes all 195 scoped countries exactly once, in alphabetical order',()=>{
    expect(WORLD_COUNTRIES).toHaveLength(195);
    expect(new Set(WORLD_COUNTRIES).size).toBe(195);
    expect(WORLD_COUNTRIES).toEqual([...WORLD_COUNTRIES].sort((a,b)=>a.localeCompare(b,'en')));
    expect(WORLD_COUNTRIES.slice(0,4)).toEqual(['Afghanistan','Albania','Algeria','Andorra']);
    expect(WORLD_COUNTRIES.at(-1)).toBe('Zimbabwe');
  });
  it('starts at Day 1 and assigns exactly one eligible slot, not every future date',()=>{
    const episode=nextWorldEpisode([],today);
    expect(episode).toEqual({number:1,country:'Afghanistan',dueDate:today});
    const slots=assignWorldEpisode(studioBuildSlots(today,active),active,episode,today);
    expect(slots.filter(s=>s.countryEpisode)).toHaveLength(1);
    expect(slots.find(s=>s.countryEpisode)?.countryEpisode).toEqual({number:1,country:'Afghanistan'});
    expect(assignWorldEpisode(studioBuildSlots('2026-12-07',active),active,episode,'2026-12-07').some(s=>s.countryEpisode)).toBe(false);
  });
  it('advances only from contiguous confirmed publication metadata, preserving weekly cadence',()=>{
    const afghanistan={metadata:{countryEpisode:{number:1,country:'Afghanistan'}},publishedAt:new Date('2026-12-06T10:00:00Z')};
    const algeria={metadata:{countryEpisode:{number:3,country:'Algeria'}},publishedAt:new Date('2026-12-06T10:00:00Z')};
    expect(nextWorldEpisode([algeria],today)?.country).toBe('Afghanistan');
    expect(nextWorldEpisode([afghanistan,algeria],today)).toEqual({number:2,country:'Albania',dueDate:'2026-12-13'});
  });
  it('stops after every country is published',()=>{
    expect(nextWorldEpisode(WORLD_COUNTRIES.map((country,i)=>({metadata:{countryEpisode:{number:i+1,country}}})),today)).toBeUndefined();
  });
});
