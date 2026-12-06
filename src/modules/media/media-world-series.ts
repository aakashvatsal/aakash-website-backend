import { StudioSlot, studioAddDays } from './media-studio-policy';
// 193 UN member states plus the two UN observer states, using familiar English names.
// Territories and states with limited recognition are outside this editorial scope.
export const WORLD_COUNTRIES = `Afghanistan|Albania|Algeria|Andorra|Angola|Antigua and Barbuda|Argentina|Armenia|Australia|Austria|Azerbaijan|Bahamas|Bahrain|Bangladesh|Barbados|Belarus|Belgium|Belize|Benin|Bhutan|Bolivia|Bosnia and Herzegovina|Botswana|Brazil|Brunei|Bulgaria|Burkina Faso|Burundi|Cabo Verde|Cambodia|Cameroon|Canada|Central African Republic|Chad|Chile|China|Colombia|Comoros|Costa Rica|Côte d’Ivoire|Croatia|Cuba|Cyprus|Czechia|Democratic Republic of the Congo|Denmark|Djibouti|Dominica|Dominican Republic|Ecuador|Egypt|El Salvador|Equatorial Guinea|Eritrea|Estonia|Eswatini|Ethiopia|Fiji|Finland|France|Gabon|Gambia|Georgia|Germany|Ghana|Greece|Grenada|Guatemala|Guinea|Guinea-Bissau|Guyana|Haiti|Honduras|Hungary|Iceland|India|Indonesia|Iran|Iraq|Ireland|Israel|Italy|Jamaica|Japan|Jordan|Kazakhstan|Kenya|Kiribati|Kuwait|Kyrgyzstan|Laos|Latvia|Lebanon|Lesotho|Liberia|Libya|Liechtenstein|Lithuania|Luxembourg|Madagascar|Malawi|Malaysia|Maldives|Mali|Malta|Marshall Islands|Mauritania|Mauritius|Mexico|Micronesia|Moldova|Monaco|Mongolia|Montenegro|Morocco|Mozambique|Myanmar|Namibia|Nauru|Nepal|Netherlands|New Zealand|Nicaragua|Niger|Nigeria|North Korea|North Macedonia|Norway|Oman|Pakistan|Palau|Palestine|Panama|Papua New Guinea|Paraguay|Peru|Philippines|Poland|Portugal|Qatar|Republic of the Congo|Romania|Russia|Rwanda|Saint Kitts and Nevis|Saint Lucia|Saint Vincent and the Grenadines|Samoa|San Marino|São Tomé and Príncipe|Saudi Arabia|Senegal|Serbia|Seychelles|Sierra Leone|Singapore|Slovakia|Slovenia|Solomon Islands|Somalia|South Africa|South Korea|South Sudan|Spain|Sri Lanka|Sudan|Suriname|Sweden|Switzerland|Syria|Tajikistan|Tanzania|Thailand|Timor-Leste|Togo|Tonga|Trinidad and Tobago|Tunisia|Türkiye|Turkmenistan|Tuvalu|Uganda|Ukraine|United Arab Emirates|United Kingdom|United States|Uruguay|Uzbekistan|Vanuatu|Vatican City|Venezuela|Vietnam|Yemen|Zambia|Zimbabwe`.split('|').sort((a,b)=>a.localeCompare(b,'en'));
export const isWorldSeries=(s:{key?:string;name?:string;seriesKey?:string;seriesName?:string})=>
  /^(world-a-to-z|world-a-z)$/.test(s.key||s.seriesKey||'') || /^world a to z$/i.test(s.name||s.seriesName||'');
export function nextWorldEpisode(published: Array<{metadata?:Record<string,any>;publishedAt?:Date;manualPublishCompletedAt?:Date}>, today:string) {
  let index=0, last='';
  for(const country of WORLD_COUNTRIES){
    const match=published.find(p=>p.metadata?.countryEpisode?.number===index+1 && p.metadata?.countryEpisode?.country===country);
    if(!match)break;
    const when=match.publishedAt||match.manualPublishCompletedAt;
    if(when)last=new Date(new Date(when).getTime()+330*60000).toISOString().slice(0,10);
    index++;
  }
  if(index>=WORLD_COUNTRIES.length)return undefined;
  const earliest=last?studioAddDays(last,7):today;
  return {number:index+1,country:WORLD_COUNTRIES[index],dueDate:earliest>today?earliest:today};
}
export function assignWorldEpisode(slots:StudioSlot[], active:Array<{key:string;name:string;channels:string[]}>, episode:ReturnType<typeof nextWorldEpisode>, date:string, lockedIds:ReadonlySet<string>=new Set()) {
  const world=active.find(isWorldSeries);
  if(!world)return slots;
  // Prefer a video slot; otherwise use the existing daily story if eligible.
  const eligible=slots.filter(s=>world.channels.includes(s.platform)&&!lockedIds.has(s.id));
  const chosen=episode?.dueDate===date?(eligible.find(s=>['reel','short','long_video'].includes(s.format))||eligible.find(s=>s.format==='carousel')||eligible[0]):undefined;
  const result=slots.flatMap((slot,i)=>{
    if(chosen?.id===slot.id && episode)return [{...slot,seriesKey:world.key,seriesName:world.name,countryEpisode:{number:episode.number,country:episode.country}}];
    if(!isWorldSeries(slot)||lockedIds.has(slot.id))return [slot];
    const other=active.filter(s=>!isWorldSeries(s)&&s.channels.includes(slot.platform));
    return other.length?[{...slot,seriesKey:other[i%other.length].key,seriesName:other[i%other.length].name}]:[];
  });
  if(episode?.dueDate===date&&!chosen){
    const platform=world.channels.includes('instagram')?'instagram':world.channels.includes('youtube')?'youtube':undefined;
    if(platform)result.push({id:`${date}:${platform}:world:${episode.number}`,date,platform,format:platform==='instagram'?'reel':'short',seriesKey:world.key,seriesName:world.name,countryEpisode:{number:episode.number,country:episode.country}});
  }
  return result;
}
