import { StudioSlot, studioAddDays } from './media-studio-policy';
// 193 UN member states plus the two UN observer states, using familiar English names.
// Territories and states with limited recognition are outside this editorial scope.
export const WORLD_COUNTRIES = `Afghanistan|Albania|Algeria|Andorra|Angola|Antigua and Barbuda|Argentina|Armenia|Australia|Austria|Azerbaijan|Bahamas|Bahrain|Bangladesh|Barbados|Belarus|Belgium|Belize|Benin|Bhutan|Bolivia|Bosnia and Herzegovina|Botswana|Brazil|Brunei|Bulgaria|Burkina Faso|Burundi|Cabo Verde|Cambodia|Cameroon|Canada|Central African Republic|Chad|Chile|China|Colombia|Comoros|Costa Rica|Côte d’Ivoire|Croatia|Cuba|Cyprus|Czechia|Democratic Republic of the Congo|Denmark|Djibouti|Dominica|Dominican Republic|Ecuador|Egypt|El Salvador|Equatorial Guinea|Eritrea|Estonia|Eswatini|Ethiopia|Fiji|Finland|France|Gabon|Gambia|Georgia|Germany|Ghana|Greece|Grenada|Guatemala|Guinea|Guinea-Bissau|Guyana|Haiti|Honduras|Hungary|Iceland|India|Indonesia|Iran|Iraq|Ireland|Israel|Italy|Jamaica|Japan|Jordan|Kazakhstan|Kenya|Kiribati|Kuwait|Kyrgyzstan|Laos|Latvia|Lebanon|Lesotho|Liberia|Libya|Liechtenstein|Lithuania|Luxembourg|Madagascar|Malawi|Malaysia|Maldives|Mali|Malta|Marshall Islands|Mauritania|Mauritius|Mexico|Micronesia|Moldova|Monaco|Mongolia|Montenegro|Morocco|Mozambique|Myanmar|Namibia|Nauru|Nepal|Netherlands|New Zealand|Nicaragua|Niger|Nigeria|North Korea|North Macedonia|Norway|Oman|Pakistan|Palau|Palestine|Panama|Papua New Guinea|Paraguay|Peru|Philippines|Poland|Portugal|Qatar|Republic of the Congo|Romania|Russia|Rwanda|Saint Kitts and Nevis|Saint Lucia|Saint Vincent and the Grenadines|Samoa|San Marino|São Tomé and Príncipe|Saudi Arabia|Senegal|Serbia|Seychelles|Sierra Leone|Singapore|Slovakia|Slovenia|Solomon Islands|Somalia|South Africa|South Korea|South Sudan|Spain|Sri Lanka|Sudan|Suriname|Sweden|Switzerland|Syria|Tajikistan|Tanzania|Thailand|Timor-Leste|Togo|Tonga|Trinidad and Tobago|Tunisia|Türkiye|Turkmenistan|Tuvalu|Uganda|Ukraine|United Arab Emirates|United Kingdom|United States|Uruguay|Uzbekistan|Vanuatu|Vatican City|Venezuela|Vietnam|Yemen|Zambia|Zimbabwe`.split('|').sort((a,b)=>a.localeCompare(b,'en'));
export const isWorldSeries=(s:{key?:string;name?:string;seriesKey?:string;seriesName?:string})=>
  /^(world-a-to-z|world-a-z)$/.test(s.key||s.seriesKey||'') || /^world a to z$/i.test(s.name||s.seriesName||'');
export const WORLD_PARTS = 4;
export const WORLD_LANES = [
  'Orientation and surprising discovery: place, people, languages, natural wonders or a distinctive feature that introduces the country',
  'Everyday life: food, customs, language, craft, family or ordinary routines; a feasible proposed Mumbai demonstration if useful',
  'History, ingenuity or change: a specific historical event, invention, architecture, economy or technology with a human angle',
  'Living culture and connections: sport, music, cinema, art, contemporary life, misconceptions or a meaningful India comparison',
] as const;
export type WorldEpisode = NonNullable<StudioSlot['countryEpisode']>;
type WorldPublication = {metadata?:Record<string,any>;publishedAt?:Date;manualPublishCompletedAt?:Date;deliveryStatus?:string};
export const worldPart = (ep?:WorldEpisode) => ep?.part ?? 1;
export const sameWorldPart = (a?:WorldEpisode,b?:WorldEpisode) => !!a&&!!b&&a.number===b.number&&a.country===b.country&&worldPart(a)===worldPart(b);
export function validWorldEpisode(ep?:WorldEpisode):ep is WorldEpisode {
  return !!ep&&Number.isInteger(ep.number)&&WORLD_COUNTRIES[ep.number-1]===ep.country&&Number.isInteger(worldPart(ep))&&worldPart(ep)>=1&&worldPart(ep)<=WORLD_PARTS;
}
const publicationDate=(p:WorldPublication)=>{const when=p.publishedAt||p.manualPublishCompletedAt;const time=when?new Date(when).getTime():NaN;return Number.isFinite(time)?new Date(time+330*60000).toISOString().slice(0,10):'';};
/** Legacy country metadata represents part 1 only, never all four. */
export function worldProgress(published:WorldPublication[],today:string){
  let earliest='';
  for(const [index,country] of WORLD_COUNTRIES.entries()){
    const number=index+1;
    const matches=published.filter(p=>validWorldEpisode(p.metadata?.countryEpisode)&&p.metadata?.countryEpisode.number===number&&publicationDate(p));
    const dates=matches.map(publicationDate).sort();
    const completed=[...new Set(matches.map(p=>worldPart(p.metadata?.countryEpisode)))].sort((a,b)=>a-b);
    if(completed.length<WORLD_PARTS)return {number,country,completed,earliest:earliest||''};
    const next=studioAddDays(dates[0],7), afterLast=studioAddDays(dates.at(-1)!,1);
    earliest=[earliest,next,afterLast].sort().at(-1)!;
  }
  return undefined;
}
export function nextWorldEpisode(published:WorldPublication[],today:string){
  const current=worldProgress(published,today);if(!current)return undefined;
  return {number:current.number,country:current.country,part:[1,2,3,4].find(p=>!current.completed.includes(p))!,dueDate:current.earliest>today?current.earliest:today};
}
type Active={key:string;name:string;channels:string[]};
type DaySlots={date:string;slots:StudioSlot[];existing:StudioSlot[];lockedIds:ReadonlySet<string>};
const substantive=(s:StudioSlot)=>['reel','short','long_video','carousel'].includes(s.format);
/** Allocate up to four missing parts across existing native slots. No added posts, no story-only episodes.
 * Retain existing assignments where possible, and never reserve the same part twice. */
export function planWorldSlots(days:DaySlots[],active:Active[],publications:WorldPublication[],today:string){
  const world=active.find(isWorldSeries);const progress=worldProgress(publications.filter(p=>p.deliveryStatus==='published'),today);
  const reserved=new Set(progress?.completed??[]);const assigned=new Map<string,WorldEpisode>();const occupied=new Set<string>();
  const current=(ep?:WorldEpisode)=>validWorldEpisode(ep)&&ep.number===progress?.number;
  if(world&&progress){
    for(const p of publications){const ep=p.metadata?.countryEpisode;if(current(ep)&&p.deliveryStatus!=='cancelled')reserved.add(worldPart(ep));}
    for(const d of days)for(const old of d.existing){if(d.lockedIds.has(old.id)&&current(old.countryEpisode)){reserved.add(worldPart(old.countryEpisode));occupied.add(d.date);}}
    // Preserve valid unapproved assignments when the calendar rolls or is regenerated.
    for(const d of days){if(d.date<progress.earliest||occupied.has(d.date))continue;
      const old=d.existing.find(p=>current(p.countryEpisode)&&!reserved.has(worldPart(p.countryEpisode))&&d.slots.some(s=>s.id===p.id&&substantive(s)&&world.channels.includes(s.platform)&&!d.lockedIds.has(s.id)));
      if(old){const part=worldPart(old.countryEpisode);reserved.add(part);occupied.add(d.date);assigned.set(old.id,{number:progress.number,country:progress.country,part});}
    }
    for(const d of days){if(d.date<progress.earliest||occupied.has(d.date))continue;
      const part=[1,2,3,4].find(p=>!reserved.has(p));if(!part)break;
      const candidates=d.slots.filter(s=>substantive(s)&&world.channels.includes(s.platform)&&!d.lockedIds.has(s.id));
      // Prefer varied formats when available, but the saved channel schedule is authoritative.
      const preference=part===2?'reel':part===3?'carousel':part===4?'short':'reel';
      const chosen=candidates.find(s=>s.format===preference)||candidates[0];if(!chosen)continue;
      reserved.add(part);occupied.add(d.date);assigned.set(chosen.id,{number:progress.number,country:progress.country,part});
    }
  }
  return new Map(days.map(d=>[d.date,d.slots.flatMap((slot,i)=>{
    const old=d.existing.find(p=>p.id===slot.id);if(d.lockedIds.has(slot.id))return [old??slot];
    const episode=assigned.get(slot.id);if(world&&episode)return [{...slot,seriesKey:world.key,seriesName:world.name,countryEpisode:episode}];
    if(!isWorldSeries(slot))return [slot];
    const other=active.filter(s=>!isWorldSeries(s)&&s.channels.includes(slot.platform));
    return other.length?[{...slot,seriesKey:other[i%other.length].key,seriesName:other[i%other.length].name}]:[];
  })]));
}
