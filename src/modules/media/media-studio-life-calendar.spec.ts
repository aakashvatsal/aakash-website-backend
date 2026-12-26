import { automaticOccasions, calendarContext, calendarBriefForSlot, calendarContextKey, isLifeDate, type LifeEvent } from './media-studio-life-calendar';
import { studioBuildSlots } from './media-studio-policy';
import { MediaStudioLifeCalendarService } from './media-studio-life-calendar.service';

const travel:LifeEvent={id:'trip',title:'Private trip with partner',kind:'travel',startDate:'2026-12-29',endDate:'2027-01-03',category:'romantic',destination:'Secret location',notes:'Secret itinerary',publicTheme:'Mountain scenery',contentMode:'theme',source:'personal'};
const publicDates=automaticOccasions('2026-12-24','2027-01-03');

describe('Media Studio life-calendar planning context',()=>{
  it('recurs fixed dates across years and uses verified movable dates, not the same date every year',()=>{
    expect(publicDates.map(e=>e.id)).toContain('builtin:christmas:2026-12-25');
    expect(publicDates.map(e=>e.id)).toContain('builtin:new-year:2027-01-01');
    expect(automaticOccasions('2027-10-01','2027-10-31').find(e=>e.id.includes(':diwali:'))?.startDate).toBe('2027-10-29');
    expect(automaticOccasions('2026-11-01','2026-11-30').find(e=>e.id.includes(':diwali:'))?.startDate).toBe('2026-11-08');
    expect(automaticOccasions('2028-10-01','2028-10-31').some(e=>e.id.includes(':diwali:'))).toBe(false);
    expect(automaticOccasions('2027-03-10','2027-03-10')[0].tentative).toBe(true);
  });
  it('provides exact-date and lead-day context, including across December and January',()=>{
    const before=calendarContext('2026-12-30',publicDates);
    expect(before.occasions).toEqual([expect.objectContaining({title:'New Year’s Eve',phase:'upcoming'})]);
    const on=calendarContext('2026-12-31',publicDates);
    expect(on.occasions.map(e=>e.phase)).toEqual(['on_day','upcoming']);
    expect(calendarContext('2027-01-02',publicDates).occasions).toEqual([]);
  });
  it('includes a trip on both inclusive dates, excludes it outside, never leaks private fields',()=>{
    for(const date of ['2026-12-29','2027-01-03']){
      const ctx=calendarContext(date,[travel]);
      expect(ctx).toMatchObject({travelThemes:['romantic'],timeAway:true,publicThemes:['Mountain scenery']});
      expect(JSON.stringify(ctx)).not.toMatch(/Private trip|Secret location|Secret itinerary|2026-12-29|2027-01-03/);
    }
    expect(calendarContext('2027-01-04',[travel]).timeAway).toBe(false);
    const privateCtx=calendarContext('2026-12-31',[{...travel,contentMode:'private'}]);
    expect(privateCtx).toMatchObject({timeAway:true,travelThemes:[],publicThemes:[]});
    expect(JSON.stringify(privateCtx)).not.toMatch(/romantic|Mountain scenery/);
  });
  it('supports holidays without disclosing the name or purpose',()=>{
    expect(calendarContext('2026-12-31',[{...travel,kind:'holiday',contentMode:'theme'}])).toMatchObject({holidayTheme:true,timeAway:true,travelThemes:[]});
    expect(calendarContext('2026-12-31',[{...travel,kind:'occasion',contentMode:'private'}]).occasions).toEqual([]);
  });
  it('chooses exactly one primary compatible native slot without disrupting documentary series',()=>{
    const active=[{key:'founder',name:'Founder',channels:['instagram','linkedin','x','whatsapp','youtube']}];
    const slots=studioBuildSlots('2026-12-31',active);
    slots.push({...slots[0],id:'country',seriesKey:'world-a-z',seriesName:'World A to Z',countryEpisode:{number:1,country:'Afghanistan'}});
    const ctx=calendarContext('2026-12-31',[...publicDates,travel]);
    const briefs=slots.map(s=>calendarBriefForSlot(ctx,s,slots));
    expect(briefs.filter(b=>b.role==='primary')).toHaveLength(1);
    expect(briefs[0].role).toBe('primary');
    expect(briefs.at(-1)).toMatchObject({role:'availability',occasions:[],travelThemes:[],publicThemes:[]});
  });
  it('tracks relevant changes without hashing private notes or destinations',()=>{
    const base=calendarContext('2026-12-31',[travel]);
    expect(calendarContextKey(base)).toEqual(calendarContextKey(calendarContext('2026-12-31',[{...travel,notes:'different',destination:'new private location'}])));
    expect(calendarContextKey(base)).not.toEqual(calendarContextKey(calendarContext('2026-12-31',[{...travel,category:'business'}])));
    expect(calendarContextKey(calendarContext('2027-02-01',[]))).toBe('none');
  });
  it('validates real calendar dates',()=>{
    expect(isLifeDate('2027-02-29')).toBe(false);
    expect(isLifeDate('2028-02-29')).toBe(true);
    expect(isLifeDate('bad')).toBe(false);
  });
});

describe('Life calendar persistence contract',()=>{
  const create=jest.fn(async(data)=>({...data,_id:'507f1f77bcf86cd799439011'}));
  const model={create,find:jest.fn(),findById:jest.fn(),updateOne:jest.fn(),deleteOne:jest.fn()};
  const svc=new MediaStudioLifeCalendarService(model as never);
  beforeEach(()=>jest.clearAllMocks());
  it('validates and persists a travel plan',async()=>{
    await expect(svc.create(travel)).resolves.toEqual({id:'507f1f77bcf86cd799439011'});
    expect(create).toHaveBeenCalledWith(expect.objectContaining({kind:'travel',category:'romantic',destination:'Secret location',publicTheme:'Mountain scenery'}));
    await expect(svc.create({...travel,category:'unknown'})).rejects.toThrow('travel category');
    await expect(svc.create({...travel,startDate:'2027-02-30'})).rejects.toThrow('valid start and end');
    await expect(svc.create({...travel,endDate:'2026-01-01'})).rejects.toThrow('valid start and end');
    await expect(svc.list('bad')).rejects.toThrow('valid start date');
  });
  it('suppresses the original automatic date when an owner override is saved elsewhere',async()=>{
    const replaces='builtin:diwali:2027-10-29';
    const override={_id:'507f1f77bcf86cd799439011',title:'Diwali',kind:'occasion',startDate:'2027-10-28',endDate:'2027-10-28',contentMode:'theme',replaces};
    model.find.mockReturnValue({lean:async()=>[override]});
    const result=await svc.list('2027-10-29','2027-10-29');
    expect(result.events.some(e=>e.id===replaces)).toBe(false);
    expect(result.events).toHaveLength(0);
    await expect(svc.create({...override,replaces:'builtin:invented:2027-10-29'})).rejects.toThrow('Invalid automatic occasion');
  });
});
