import { createHash } from 'crypto';
import { studioAddDays, studioBody, type StudioPost, type StudioSlot } from './media-studio-policy';

import type { TravelCompanion, TravelStay, PublicTravelLocation, PublicTravelCompanion } from './media-studio-travel';

export const LIFE_EVENT_KINDS = ['occasion','holiday','travel'] as const;
export const TRAVEL_CATEGORIES = ['business','leisure','romantic','family','adventure','other'] as const;
export type LifeEventKind = typeof LIFE_EVENT_KINDS[number];
export type TravelCategory = typeof TRAVEL_CATEGORIES[number];
export type LifeEvent = {
  id:string; title:string; kind:LifeEventKind; startDate:string; endDate:string;
  category?:TravelCategory; destination?:string; notes?:string; publicTheme?:string;
  contentMode:'theme'|'private'; source:'automatic'|'personal'; sourceUrl?:string;
  tentative?:boolean; replaces?:string; companions?:TravelCompanion[]; stays?:TravelStay[]; totalPeople?:number;
};
export const MOVABLE_CALENDAR_YEAR = 2027;
const MAHARASHTRA_2026 = 'https://maharashtra.gov.in/site/Upload/pdf/Public-Holiday-2026.pdf';
const MAHARASHTRA = 'https://maharashtra.gov.in/site/Upload/pdf/Public-Holidays-2027.pdf';
const RESTRICTED = 'https://tnincometax.gov.in/upload/flash_news/flash_news-2725866906951.pdf';
const CENTRAL = 'https://www.niphtr.mohfw.gov.in/sites/default/files/Holiday_Circular_2027.pdf';
// Fixed editorial dates recur every year. Not all are statutory public holidays.
const FIXED: readonly [string,string,string][] = [
  ['01-01','new-year','New Year’s Day'],['01-26','republic','Republic Day'],
  ['02-14','valentines','Valentine’s Day'],['02-19','shivaji','Shivaji Maharaj Jayanti'],
  ['03-08','women','International Women’s Day'],['04-14','ambedkar','Ambedkar Jayanti'],
  ['05-01','maharashtra','Maharashtra Day'],['06-21','yoga','International Yoga Day'],
  ['08-15','independence','Independence Day'],['10-02','gandhi','Gandhi Jayanti'],
  ['12-24','christmas-eve','Christmas Eve'],['12-25','christmas','Christmas'],
  ['12-31','new-years-eve','New Year’s Eve'],
];
// Maharashtra Gazette's dates for 2027; moon-sighting observances may change.
// Janmashtami is from the central-office calendar for Maharashtra.
const MOVABLE: readonly [string,string,string,boolean?,string?][] = [
  ['2026-02-15','shivratri','Maha Shivratri'],['2026-03-03','holi','Holi'],
  ['2026-03-19','gudi-padwa','Gudi Padwa'],['2026-03-21','eid-fitr','Eid al-Fitr',true],
  ['2026-03-26','ram-navami','Ram Navami'],['2026-03-31','mahavir','Mahavir Jayanti'],
  ['2026-04-03','good-friday','Good Friday'],['2026-05-01','buddha','Buddha Purnima'],
  ['2026-05-28','eid-adha','Eid al-Adha',true],['2026-06-26','muharram','Muharram',true],
  ['2026-08-15','parsi','Parsi New Year'],['2026-08-26','milad','Eid-e-Milad',true],
  ['2026-09-14','ganesh','Ganesh Chaturthi'],['2026-10-20','dussehra','Dussehra'],
  ['2026-11-08','diwali','Diwali (Lakshmi Pujan)'],['2026-11-10','balipratipada','Diwali (Balipratipada)'],
  ['2026-11-24','guru-nanak','Guru Nanak Jayanti'],
  ['2027-01-14','sankranti','Makar Sankranti',false,RESTRICTED],['2027-01-15','pongal','Pongal',false,RESTRICTED],
  ['2027-02-11','basant','Basant Panchami',false,RESTRICTED],['2027-04-14','vaisakhi','Vaisakhi / Vishu',false,RESTRICTED],
  ['2027-08-17','rakhi','Raksha Bandhan',false,RESTRICTED],['2027-09-12','onam','Onam',false,RESTRICTED],
  ['2027-03-06','shivratri','Maha Shivratri'],['2027-03-10','eid-fitr','Eid al-Fitr',true],
  ['2027-03-22','holi','Holi'],['2027-03-26','good-friday','Good Friday'],
  ['2027-03-28','easter','Easter Sunday',false,RESTRICTED],['2027-04-07','gudi-padwa','Gudi Padwa'],
  ['2027-04-15','ram-navami','Ram Navami'],['2027-04-19','mahavir','Mahavir Jayanti'],
  ['2027-05-17','eid-adha','Eid al-Adha',true],['2027-05-20','buddha','Buddha Purnima'],
  ['2027-06-16','muharram','Muharram',true],['2027-08-15','parsi','Parsi New Year'],
  ['2027-08-15','milad','Eid-e-Milad',true],['2027-08-25','janmashtami','Janmashtami',false,CENTRAL],
  ['2027-09-04','ganesh','Ganesh Chaturthi'],['2027-10-09','dussehra','Dussehra'],
  ['2027-10-29','diwali','Diwali (Lakshmi Pujan)'],['2027-10-30','balipratipada','Diwali (Balipratipada)'],
  ['2027-11-14','guru-nanak','Guru Nanak Jayanti'],
];
export function isLifeDate(value:unknown): value is string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const time=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value;
}
export const overlaps=(e:Pick<LifeEvent,'startDate'|'endDate'>,from:string,to:string)=>e.startDate<=to&&e.endDate>=from;
export function automaticOccasions(from:string,to:string):LifeEvent[] {
  const results:LifeEvent[]=[];
  const add=(date:string,key:string,title:string,tentative=false,sourceUrl?:string)=>{
    if(date<from||date>to)return;
    results.push({id:`builtin:${key}:${date}`,title,kind:'occasion',startDate:date,endDate:date,
      contentMode:'theme',source:'automatic',...(tentative?{tentative}:{}),...(sourceUrl?{sourceUrl}:{})});
  };
  for(let year=Number(from.slice(0,4));year<=Number(to.slice(0,4));year++){
    for(const [day,key,title] of FIXED)add(`${year}-${day}`,key,title);
  }
  for(const [date,key,title,tentative,url] of MOVABLE)add(date,key,title,tentative,url??(date.startsWith('2026')?MAHARASHTRA_2026:MAHARASHTRA));
  return results.sort((a,b)=>a.startDate.localeCompare(b.startDate)||a.title.localeCompare(b.title));
}
export type StudioCalendarContext = {
  occasions:Array<{title:string;date:string;phase:'on_day'|'upcoming';tentative:boolean}>;
  travelThemes:TravelCategory[];
  publicThemes:string[];
  timeAway:boolean;
  travelActive?:boolean;
  travelLocations?:PublicTravelLocation[];
  travelCompanions?:PublicTravelCompanion[];
  holidayTheme:boolean;
};
export type StudioCalendarBrief = StudioCalendarContext & {role:'primary'|'support'|'availability'|'none';travelFocus?:boolean};
export function calendarContext(date:string,events:LifeEvent[]):StudioCalendarContext {
  const next=studioAddDays(date,1);
  const occasions=events.filter(e=>e.kind==='occasion'&&e.contentMode==='theme'&&overlaps(e,date,next))
    .map(e=>({title:e.title,date:e.startDate,phase:e.startDate>date?'upcoming' as const:'on_day' as const,tentative:!!e.tentative}))
    .sort((a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title));
  const away=events.filter(e=>e.kind!=='occasion'&&overlaps(e,date,date));
  const trips=away.filter(e=>e.kind==='travel');
  const privateTrip=trips.some(e=>e.contentMode==='private');
  const themed=privateTrip?[]:trips.filter(e=>e.contentMode==='theme');
  const travelThemes=[...new Set(themed.flatMap(e=>e.category?[e.category]:[]))].sort();
  const publicThemes=[...new Set(away.filter(e=>e.contentMode==='theme'&&(!privateTrip||e.kind!=='travel')&&e.publicTheme).map(e=>e.publicTheme!))].sort();
  // Only opted-in public geography for this date, never lodging, booking data, dates or notes.
  const travelLocations=[...new Map(themed.flatMap(e=>(e.stays??[]).filter(stay=>stay.researchAllowed&&overlaps(stay,date,date)).map(({city,region,country,publicPlace})=>({city,region,country,publicPlace}))).map(location=>[JSON.stringify(location),location])).values()];
  // In overlapping trips, only groups explicitly allowed on every trip are eligible; use the most restrictive permission.
  const travelCompanions:PublicTravelCompanion[]=themed.length?(themed[0].companions??[]).flatMap(group=>{
    if(group.media==='private')return [];
    const matches=themed.map(trip=>trip.companions?.find(c=>c.kind===group.kind&&c.media!=='private'));
    if(matches.some(c=>!c))return [];
    return [{kind:group.kind,count:Math.min(...matches.map(c=>c!.count)),media:matches.some(c=>c!.media==='anonymous')?'anonymous':'consented'}];
  }):[];
  return {occasions,travelThemes,publicThemes,timeAway:away.length>0,...(trips.length?{travelActive:true}:{}),...(travelLocations.length?{travelLocations}:{}),...(travelCompanions.length?{travelCompanions}:{}),holidayTheme:away.some(e=>e.kind==='holiday'&&e.contentMode==='theme')};
}
export const TRAVEL_SERIES_KEY='calendar-travel-diary';
export const PORTABLE_SERIES_KEY='calendar-portable-life';
export const isTravelling=(ctx:StudioCalendarContext)=>ctx.travelActive??ctx.travelThemes.length>0;
export const petsMayAppear=(ctx:StudioCalendarContext)=>!!ctx.travelCompanions?.some(c=>c.kind==='pets'&&c.media==='consented');
export const isPetTopic=(text:string)=>/\b(?:dogs?|pupp(?:y|ies)|pets?|beagles?|labradors?|golden retrievers?|canines?|doggo|doggy|paws?)\b/i.test(text.replace(/\bhot dogs?\b|\bpet (?:peeve|project)s?\b/gi,''))||/\b(?:Pixel|Cosmo)\b|\bHappy (?:barked|wagged|jumped|ran|ate|interrupted)\b/.test(text);
const worldSlot=(s:StudioSlot)=>!!s.countryEpisode||/^(world-a-to-z|world-a-z)$/i.test(s.seriesKey)||/^world a to z$/i.test(s.seriesName);
const petSlot=(s:Pick<StudioSlot,'seriesKey'|'seriesName'>)=>isPetTopic(`${s.seriesKey.replace(/[-_]/g,' ')} ${s.seriesName}`);
export const calendarContextKey=(ctx:StudioCalendarContext)=>ctx.occasions.length||ctx.travelThemes.length||ctx.timeAway
  ?createHash('sha256').update(JSON.stringify({...ctx,...(isTravelling(ctx)?{travelPolicyVersion:3}:{})})).digest('hex'):'none';

/** A calendar overlay, not a permanent series activation. Stable slot IDs keep handoffs safe. */
export function calendarAdaptSlots(ctx:StudioCalendarContext,slots:StudioSlot[],active:Array<{key:string;name:string;channels:string[]}>,protectedIds:ReadonlySet<string>=new Set()):StudioSlot[] {
  if(!isTravelling(ctx))return slots;
  const eligible=slots.filter(s=>!protectedIds.has(s.id)&&!worldSlot(s));
  const rank=(s:StudioSlot)=>s.platform==='instagram'&&s.format==='story'?0:s.format==='story'?1:s.format!=='text'?2:s.platform==='x'?3:4;
  const sorted=[...eligible].sort((a,b)=>rank(a)-rank(b));
  // About two thirds of mutable non-documentary slots; no disruption to approved work.
  const travelIds=new Set(ctx.travelThemes.length?sorted.slice(0,Math.ceil(eligible.length*2/3)).map(s=>s.id):[]);
  const travelSlot=(s:StudioSlot)=>({...s,seriesKey:TRAVEL_SERIES_KEY,seriesName:'Travel Diary'});
  return slots.map(s=>{
    if(protectedIds.has(s.id)||worldSlot(s))return s;
    if(travelIds.has(s.id)||(ctx.travelThemes.length>0&&petSlot(s)))return travelSlot(s);
    if(petSlot(s)&&!petsMayAppear(ctx)){
      const fallback=active.find(a=>a.channels.includes(s.platform)&&!isPetTopic(`${a.key.replace(/[-_]/g,' ')} ${a.name}`)&&!/world.a.to.z|world.a.z/i.test(`${a.key} ${a.name}`));
      return {...s,seriesKey:fallback?.key??PORTABLE_SERIES_KEY,seriesName:fallback?.name??'Portable Life'};
    }
    return s;
  });
}
export function calendarBriefForSlot(ctx:StudioCalendarContext,slot:StudioSlot,slots:StudioSlot[]):StudioCalendarBrief {
  const compatible=slots.filter(s=>!worldSlot(s));
  const primary=compatible.find(s=>s.platform==='instagram'&&s.format==='story')??compatible.find(s=>s.format==='story')??compatible[0];
  const relevant=ctx.occasions.length>0||ctx.travelThemes.length>0||ctx.holidayTheme;
  const role=relevant&&primary?.id===slot.id?'primary':relevant&&compatible.some(s=>s.id===slot.id)?'support':ctx.timeAway?'availability':'none';
  const travelFocus=slot.seriesKey===TRAVEL_SERIES_KEY&&ctx.travelThemes.length>0;
  const base:StudioCalendarBrief=role==='availability'||role==='none'?{occasions:[],travelThemes:[],publicThemes:[],holidayTheme:false,timeAway:ctx.timeAway,travelActive:isTravelling(ctx),role}:{...ctx,role};
  const {travelLocations,travelCompanions,...common}=base;
  const locationSlots=slots.filter(s=>s.seriesKey===TRAVEL_SERIES_KEY);
  const index=Math.max(0,locationSlots.findIndex(s=>s.id===slot.id));
  return {...common,travelFocus,...(travelFocus&&travelLocations?.length?{travelLocations:[travelLocations[index%travelLocations.length]]}:{}),
    ...(travelFocus&&travelCompanions?.length?{travelCompanions}:{})};
}
const travelWords=/\b(?:travel(?:ling|ing|ler|ers)?|trip|trips|luggage|packing|suitcase|airport|flight|train ride|railway|road trip|hotel|hostel|destination|sightseeing|scenery|itinerary|boarding|backpack|tourist|mountains?|local market|street food|commute|layover|passport|weekend getaway|remote work|on the road)\b/i;
/** Deterministic checks complement the independent editor. Never require the dog to be present. */
export function calendarDraftIssues(ctx:StudioCalendarContext,post:StudioPost):string[] {
  if(!isTravelling(ctx))return [];
  const nativeText=[post.title,post.hook,studioBody(post),post.caption,post.cover,post.shotLocation,...(post.slides??[]).map(s=>s.visual),...(post.shotList??[]).flatMap(s=>[s.shot,s.direction,s.spokenLine]),post.concept?.premise,post.concept?.visual,post.concept?.payoff].filter(Boolean).join(' ');
  const issues:string[]=[];
  const publicCopy=[post.title,post.hook,studioBody(post),post.caption,...(post.slides??[]).flatMap(s=>[s.headline,s.copy])].filter(Boolean).join(' ');
  const travelPost=post.seriesKey===TRAVEL_SERIES_KEY;
  const petPermission=travelPost?ctx.travelCompanions?.find(c=>c.kind==='pets')?.media:undefined;
  const visuals=[post.cover,post.shotLocation,...(post.slides??[]).map(s=>s.visual),...(post.shotList??[]).flatMap(s=>[s.shot,s.direction]),post.concept?.visual].filter(Boolean).join(' ');
  if((petSlot(post)||isPetTopic(nativeText))&&(!petPermission||petPermission==='anonymous'&&isPetTopic(visuals)))issues.push('Travel availability: pet content is paused unless travelling pets have the appropriate media permission. Regenerate a non-pet asset.');
  if(travelPost){
    // Catch explicit first-person companion references and companion-dependent filming. The independent editor reviews subtler cases.
    const groups=[['partner',/\b(?:partner|girlfriend|boyfriend|wife|husband|spouse)\b/i],['friends',/\bfriends?\b/i],['family',/\b(?:family|parents?|children|kids|siblings?|brothers?|sisters?)\b/i],['colleagues',/\b(?:colleagues?|coworkers?|co-workers?|teammates?)\b/i],['other',/\b(?:travel companions?|travel group)\b/i]] as const;
    for(const [kind,pattern] of groups){
      const permission=ctx.travelCompanions?.find(c=>c.kind===kind)?.media;
      const personal=new RegExp('\\b(?:my|our|with|me and)\\s+(?:[a-z]+\\s+){0,2}'+pattern.source.replace(/^\\b/,'').replace(/\\b$/,'')+'\\b','i');
      if(!permission&&(personal.test(publicCopy)||pattern.test(visuals)))issues.push('Travel companion permission: '+kind+' must remain private.');
      else if(permission==='anonymous'&&pattern.test(visuals))issues.push('Travel companion permission: '+kind+' may be mentioned anonymously but must not feature in filming.');
    }
  }
  if(travelPost){
    if(!ctx.travelThemes.length)issues.push('Private trip: Travel Diary cannot reveal travel.');
    const normalize=(text:string)=>text.toLocaleLowerCase().normalize('NFKC');
    const locations=ctx.travelLocations??[];
    const names=locations.flatMap(l=>[l.city,l.publicPlace].filter(Boolean));
    const local=names.some(name=>normalize(publicCopy).includes(normalize(name)));
    if(locations.length&&!local)issues.push('Travel Diary must name the approved city or public place in its actual content.');
    if(locations.length&&!post.concept?.researchSources?.length)issues.push('Local Travel Diary needs cited public location research.');
    if(!local&&!travelWords.test(publicCopy))issues.push('Travel Diary must deliver a concrete travel-related subject, not a normal routine or generic lesson.');
  }
  return issues;
}
export const CALENDAR_WRITER_POLICY = 'The editorialCalendar is planning context, NEVER evidence of a completed personal experience. TRAVEL PRIORITY OVERRIDES general Brand DNA and series preferences. While travelling, do not require home, office or gym access. Pets and real companions are unavailable for content unless the calendar explicitly permits their group for this Travel Diary slot. Never identify, name, tag or film a companion whose permission is absent. Anonymous groups may be mentioned only generically, never seen, heard, identified or used as characters; consented groups may optionally feature in proposed shots only after each individual confirms consent, with a solo alternative. No invented reactions, dialogue, relationships, individual traits or activities. If travelFocus, the actual public copy and filming must center on a concrete travel discovery, practical tip, potential experience, or playful travel story. If travelLocations is supplied, use the assigned approved city or public place by name in the actual content, base local factual claims strictly on supplied researchSources, and return selected researchSourceIds. Research is not proof of a visit. Suggest distinctive local sights, culture, food, nature or public activities, with conditional capture and delayed sharing after leaving. Do not reveal exact lodging, dates, real-time whereabouts, booking details or an empty home. No invented personal experience or location. Vary subject across the day; combine festivals naturally without displacing travel. Use travel category as a broad creative direction, not evidence of companion presence. Private trips are availability only: portable evergreen content without revealing the trip. World A to Z stays documentary with portable/pre-recorded visuals. Other slots remain appropriate to occasions and series. Respect privacy, format, originality and owner review.';
export const CALENDAR_EDITOR_POLICY = 'Travel priority is mandatory. Reject travel content that requires unavailable home, gym or office access, pet content without appropriate explicit travelling-pet permission, or any companion mention or appearance not permitted for this slot. Anonymous groups may be mentioned generically only; no identifiable visuals, voice, tag, dialogue or names. Consented groups only in conditional capture with a solo alternative and individual confirmation. No invented companion interactions or travel experiences. Travel Diary must be genuinely travel-specific. When approved location research is supplied, check the actual copy names the assigned city/place, factual claims are supported by provided citations, no invented visits, and distinct local subjects rather than routine filler. No lodging, itinerary dates, or real-time whereabouts. Private trips are availability only. Check conditional filming and delayed sharing, not a claim of actual presence. Other slots follow occasion and format rules.';
