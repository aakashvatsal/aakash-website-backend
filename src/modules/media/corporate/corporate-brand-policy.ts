/** Corporate workspaces deliberately share no personal Media Studio storage or prompts. */
export type BrandId = '8lete' | 'frayto';
export type Channel = 'linkedin' | 'instagram' | 'website' | 'email' | 'x' | 'facebook' | 'youtube';
export type Format = 'text' | 'carousel' | 'reel' | 'blog' | 'newsletter' | 'short-text' | 'facebook-post' | 'youtube-short' | 'youtube-long';
export type BrandProfile = { name:string; positioning:string; audience:string; voice:string; website:string; knowledge:string; approved:boolean; companyId:string; version:number };
export type Slot = { slotId:string; date:string; seriesKey:string; seriesName:string; purpose:string; platform:Channel; format:Format };
export const BRANDS = {
  '8lete': {
    name:'8lete', positioning:'Help sports academies build sustainable operations and support athlete development.', audience:'Sports academy owners, coaches and administrators; parents where relevant.', voice:'Practical, energetic, credible, accessible English. Respect coaches and athletes. No exaggerated outcomes.', website:'https://8lete.xyz', knowledge:'Proposed facts to verify before use:\nSports academy management software. Attendance, fee reminders, session planning, coach assessments and communication tools. Confirm which features are currently available and any plan restrictions. Do not claim medical outcomes, guaranteed improvement, customer counts or pricing without approved evidence.',
    series:[['modern-academy','The Modern Academy','Academy operations and sustainable business'],['coach-playbook',"The Coach's Playbook",'Practical coaching and session planning'],['science-of-sport','The Science of Sport','Careful, non-medical athlete development education'],['academies-world','Academies of the World','Verified academy stories; no invented customers'],['built-with-8lete','Built with 8lete','Approved product capabilities and honest demonstrations'],['beyond-scoreboard','Beyond the Scoreboard','Parent communication and athlete development']],
    week:[['modern-academy','linkedin','text'],['coach-playbook','instagram','carousel'],['modern-academy','website','blog'],['built-with-8lete','linkedin','text'],['beyond-scoreboard','instagram','reel'],['coach-playbook','website','blog'],['science-of-sport','linkedin','text']],
  },
  frayto:{
    name:'Frayto', positioning:'Help logistics businesses make freight operations clearer, more efficient and more reliable.', audience:'Freight forwarders, importers, exporters and logistics operations leaders.', voice:'Precise, commercially minded, plain English. Explain operational trade-offs and avoid exaggerated claims.', website:'https://frayto.com', knowledge:'Proposed facts to verify before use:\nFreight technology solutions including InstaTrac (shipment tracking), Procurement and Quotations. Confirm released capabilities and product names. Do not claim guaranteed savings, carrier coverage, regulatory compliance, customer results or prices without approved evidence.',
    series:[['freight-brief','The Freight Brief','Sourced industry developments or evergreen industry explainers'],['logistics-explained','Logistics, Explained','Clear freight process explanations; verify legal and regulatory facts'],['digital-forwarder','The Digital Forwarder','Operational technology and workflow improvements'],['behind-shipment','Behind the Shipment','Shipment lifecycle and illustrative scenarios'],['cost-of-inefficiency','The Cost of Inefficiency','Clearly labelled hypothetical cost and process examples'],['built-with-frayto','Built with Frayto','Approved product capabilities and honest demonstrations']],
    week:[['digital-forwarder','linkedin','text'],['logistics-explained','linkedin','text'],['behind-shipment','website','blog'],['cost-of-inefficiency','linkedin','text'],['built-with-frayto','linkedin','text'],['logistics-explained','website','blog'],['freight-brief','linkedin','text']],
  }
} as const;
export function isBrand(v:unknown):v is BrandId {return v==='8lete'||v==='frayto';}
export function seedProfile(id:BrandId):BrandProfile {
  const {name,positioning,audience,voice,website,knowledge}=BRANDS[id];
  return {name,positioning,audience,voice,website,knowledge,approved:false,companyId:'',version:0};
}
export function istDate(now=new Date()):string {return new Date(now.getTime()+19800000).toISOString().slice(0,10);}
export function validDate(value:unknown):value is string {return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;}
export type SeriesConfig = {key:string;name:string;purpose:string;enabled:boolean};
export type ScheduleRule = {weekday:number;seriesKey:string;platform:Channel;format:Format};
export type EditorialConfig = {revision:number;series:SeriesConfig[];schedule:ScheduleRule[];dailyLimit:number};
export const CHANNEL_FORMATS:Record<Channel,Format[]>={linkedin:['text'],instagram:['carousel','reel'],website:['blog'],email:['newsletter'],x:['short-text'],facebook:['facebook-post'],youtube:['youtube-short','youtube-long']};
export function defaultEditorial(id:BrandId):EditorialConfig {
  const extra:readonly (readonly [string,Channel,Format])[]=id==='8lete'?[['coach-playbook','instagram','reel'],['beyond-scoreboard','linkedin','text'],['science-of-sport','instagram','carousel'],['academies-world','instagram','carousel'],['modern-academy','linkedin','text'],['built-with-8lete','instagram','reel'],['coach-playbook','instagram','carousel']]:[['behind-shipment','instagram','carousel'],['cost-of-inefficiency','linkedin','text'],['digital-forwarder','linkedin','text'],['logistics-explained','instagram','carousel'],['freight-brief','linkedin','text'],['built-with-frayto','instagram','reel'],['behind-shipment','linkedin','text']];
  const schedule:ScheduleRule[]=[];
  BRANDS[id].week.forEach(([seriesKey,platform,format],weekday)=>{schedule.push({weekday,seriesKey,platform,format});const [key,ch,f]=extra[weekday];schedule.push({weekday,seriesKey:key,platform:ch,format:f});});
  return {revision:0,series:BRANDS[id].series.map(([key,name,purpose])=>({key,name,purpose,enabled:true})),schedule,dailyLimit:28};
}
export function validateEditorial(raw:unknown,previous:EditorialConfig):EditorialConfig {
  if(!raw||typeof raw!=='object')throw new Error('Editorial settings required');
  const v=raw as EditorialConfig;
  if(v.revision!==previous.revision)throw new Error('Editorial settings changed; reload before saving.');
  if(!Array.isArray(v.series)||v.series.length<1||v.series.length>40)throw new Error('Configure 1–40 series.');
  const keys=new Set<string>();
  const series=v.series.map(s=>{if(!s||typeof s.key!=='string'||!/^[a-z0-9][a-z0-9-]{0,79}$/.test(s.key)||keys.has(s.key)||typeof s.name!=='string'||!s.name.trim()||s.name.length>120||typeof s.purpose!=='string'||!s.purpose.trim()||s.purpose.length>1500||typeof s.enabled!=='boolean')throw new Error('Invalid or duplicate series.');keys.add(s.key);return {key:s.key,name:s.name.trim(),purpose:s.purpose.trim(),enabled:s.enabled};});
  if(previous.series.some(s=>!keys.has(s.key)))throw new Error('Disable existing series instead of deleting their history.');
  if(!Array.isArray(v.schedule)||v.schedule.length>35)throw new Error('Maximum 35 weekly slots.');
  const seen=new Set<string>(),counts=new Map<number,number>();
  const schedule=v.schedule.map(r=>{if(!r||!Number.isInteger(r.weekday)||r.weekday<0||r.weekday>6||!keys.has(r.seriesKey)||!Object.prototype.hasOwnProperty.call(CHANNEL_FORMATS,r.platform)||!CHANNEL_FORMATS[r.platform].includes(r.format))throw new Error('Invalid schedule entry.');const key=JSON.stringify([r.weekday,r.seriesKey,r.platform,r.format]);if(seen.has(key))throw new Error('Duplicate series, platform and format on the same weekday.');seen.add(key);const count=(counts.get(r.weekday)||0)+1;counts.set(r.weekday,count);if(count>5)throw new Error('Maximum five slots per weekday.');return {weekday:r.weekday,seriesKey:r.seriesKey,platform:r.platform,format:r.format};});
  if(!Number.isInteger(v.dailyLimit)||v.dailyLimit<2||v.dailyLimit>70||v.dailyLimit%2!==0)throw new Error('Daily AI allowance must be an even number from 2 to 70.');
  return {revision:previous.revision+1,series,schedule,dailyLimit:v.dailyLimit};
}
export function slotIdentity(s:Pick<Slot,'date'|'seriesKey'|'platform'|'format'>):string {return `${s.date}:${s.seriesKey}:${s.platform}:${s.format}`;}
export function week(id:BrandId,start:string,config=defaultEditorial(id)):Slot[] {
  if(!validDate(start))throw new Error('Invalid calendar date');
  return Array.from({length:7},(_,i)=>{
    const d=new Date(Date.parse(start+'T00:00:00Z')+i*86400000),date=d.toISOString().slice(0,10);
    return config.schedule.filter(r=>r.weekday===(d.getUTCDay()+6)%7).flatMap(({seriesKey,platform,format})=>{
      const series=config.series.find(s=>s.key===seriesKey&&s.enabled);if(!series)return [];
      const slot={date,seriesKey,seriesName:series.name,purpose:series.purpose,platform,format};return [{...slot,slotId:slotIdentity(slot)}];
    });
  }).flat();
}
export function fingerprint(v:string){return v.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();}
export type History = {title:string;hook:string;topic:string;date:string};
export function historyBrief(rows:History[]){
  const unique=new Map<string,History>();
  for(const row of rows){const key=fingerprint(row.hook);if(key&&!unique.has(key))unique.set(key,row);}
  const items:History[]=[];let chars=0;
  for(const row of unique.values()){const compact={date:row.date,title:row.title.slice(0,180),hook:row.hook.slice(0,350),topic:row.topic.slice(0,400)};const n=JSON.stringify(compact).length;if(chars+n>18000)break;items.push(compact);chars+=n;}
  return {knownHooks:unique.size,includedHooks:items.length,items};
}
const str={type:'string'};
const obj=(properties:Record<string,unknown>)=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
export const nativeFields:Record<Format,Record<string,unknown>>={
  text:{copy:str,hashtags:{type:'array',items:str}},
  carousel:{slides:{type:'array',items:obj({headline:str,copy:str,visual:str})},caption:str,hashtags:{type:'array',items:str}},
  reel:{script:str,shots:{type:'array',items:obj({visual:str,spokenOrOverlay:str})},caption:str,hashtags:{type:'array',items:str}},
  blog:{body:str,slug:str,metaDescription:str,imageBrief:str},
  newsletter:{subject:str,preview:str,body:str},
  'short-text':{copy:str},
  'facebook-post':{copy:str},
  'youtube-short':{script:str,shots:{type:'array',items:obj({visual:str,spokenOrOverlay:str})},description:str},
  'youtube-long':{script:str,shots:{type:'array',items:obj({visual:str,spokenOrOverlay:str})},description:str,thumbnailBrief:str},
};
export const writingSchema=(format:Format)=>obj({title:str,topic:str,...nativeFields[format]});
export const formatInstructions:Record<Format,string>={
  newsletter:'A complete opt-in newsletter: subject, preview text, and a useful 150–400 word email body beginning with a compelling opening. Include a relevant CTA; sending system handles unsubscribe and sender identity.',
  'short-text':'One complete X post, maximum 280 characters including any hashtags. No separate hashtags or other fields.',
  'facebook-post':'A native Facebook post, 40–180 words, concrete and conversational. No separate fields.',
  'youtube-short':'A 30–60 second YouTube Short with opening hook, complete script, 3–8 shots and description.',
  'youtube-long':'A 3–5 minute YouTube video with complete spoken script, 4–12 production shots, description and thumbnail brief.',
  text:'Publishable LinkedIn post of 100–250 words, opening with the hook. Include up to 5 relevant hashtags (empty array if none).',
  carousel:'5–7 complete Instagram carousel slides, each with headline, concise copy and visual brief. Slide 1 headline is the opening hook. Include caption and up to 8 hashtags.',
  reel:'30–60 second Instagram Reel script beginning with the hook, 3–8 feasible shot directions with spoken/overlay lines, caption and up to 8 hashtags.',
  blog:'A standalone 500–650 word article in Markdown, opening with the hook, useful headings, actionable insight, SEO-friendly slug, meta description under 160 characters and relevant image brief. Do not invent image URLs or citations. Target about 600 words / four minutes maximum.'
};
export type NativeDraft={title:string;topic:string;hook:string;[key:string]:unknown};
function text(v:unknown,max:number):string {if(typeof v!=='string'||!v.trim()||v.length>max||/^(?:detail|slide|placeholder|tbd|todo|insert here)\s*\d*$/i.test(v.trim()))throw new Error('Incomplete or invalid native text');return v.trim();}
const count=(s:string)=>s.trim().split(/\s+/).length;
function tags(value:unknown,max:number){if(!Array.isArray(value)||value.length>max)throw new Error('Invalid hashtag list');return value.map(x=>text(x,80));}
export function normalizeDraft(raw:unknown,format:Format):NativeDraft {
  if(!raw||typeof raw!=='object')throw new Error('No writing returned');
  const v=raw as Record<string,unknown>;
  const out:NativeDraft={title:text(v.title,180),topic:text(v.topic,400),hook:text(v.hook,350)};
  const first=(s:string)=>{if(!fingerprint(s).startsWith(fingerprint(out.hook)+' ')&&fingerprint(s)!==fingerprint(out.hook))throw new Error('Native opening does not match the hook');};
  if(!fingerprint(out.hook)||!fingerprint(out.topic))throw new Error('Empty opening or topic');
  if(format==='newsletter'){const body=text(v.body,5000);first(body);if(count(body)<100||count(body)>500)throw new Error('Newsletter needs 100–500 words');Object.assign(out,{subject:text(v.subject,100),preview:text(v.preview,150),body});}
  else if(format==='short-text'||format==='facebook-post'){const copy=text(v.copy,format==='short-text'?280:3000);first(copy);if(format==='facebook-post'&&(count(copy)<25||count(copy)>250))throw new Error('Facebook post needs 25–250 words');Object.assign(out,{copy});}
  else if(format==='youtube-short'||format==='youtube-long'){const script=text(v.script,format==='youtube-long'?12000:3000);first(script);const min=format==='youtube-long'?4:3,max=format==='youtube-long'?12:8;if(!Array.isArray(v.shots)||v.shots.length<min||v.shots.length>max)throw new Error('YouTube needs complete shot directions');Object.assign(out,{script,shots:v.shots.map(s=>({visual:text(s?.visual,500),spokenOrOverlay:text(s?.spokenOrOverlay,500)})),description:text(v.description,3000),...(format==='youtube-long'?{thumbnailBrief:text(v.thumbnailBrief,800)}:{})});}
  else if(format==='text'){const copy=text(v.copy,4000);first(copy);if(count(copy)<70||count(copy)>350)throw new Error(`LinkedIn post length outside acceptable range (received ${count(copy)} words)`);Object.assign(out,{copy,hashtags:tags(v.hashtags,5)});}
  else if(format==='carousel'){
    if(!Array.isArray(v.slides)||v.slides.length<5||v.slides.length>7)throw new Error('Carousel needs 5–7 complete slides');
    const slides=v.slides.map(s=>({headline:text(s?.headline,350),copy:text(s?.copy,600),visual:text(s?.visual,500)}));first(slides[0].headline);Object.assign(out,{slides,caption:text(v.caption,2200),hashtags:tags(v.hashtags,8)});
  }else if(format==='reel'){
    const script=text(v.script,3000);first(script);if(!Array.isArray(v.shots)||v.shots.length<3||v.shots.length>8)throw new Error('Reel needs 3–8 shots');
    Object.assign(out,{script,shots:v.shots.map(s=>({visual:text(s?.visual,500),spokenOrOverlay:text(s?.spokenOrOverlay,500)})),caption:text(v.caption,2200),hashtags:tags(v.hashtags,8)});
  }else{
    const body=text(v.body,10000);first(body);if(count(body)<500||count(body)>650)throw new Error(`Blog needs 500–650 words (received ${count(body)})`);
    const slug=text(v.slug,100);if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw new Error('Invalid blog slug');
    Object.assign(out,{body,slug,metaDescription:text(v.metaDescription,160),imageBrief:text(v.imageBrief,800)});
  }
  return out;
}

/** The actual native opening is the only source of truth for new hook history. */
export function normalizeGeneratedDraft(raw:unknown,format:Format):NativeDraft {
  if(!raw||typeof raw!=='object')throw new Error('No writing returned');
  const v=raw as Record<string,unknown>;
  const source=format==='carousel'?(Array.isArray(v.slides)?v.slides[0]?.headline:undefined):['text','short-text','facebook-post'].includes(format)?v.copy:['reel','youtube-short','youtube-long'].includes(format)?v.script:v.body;
  if(typeof source!=='string'||!source.trim())throw new Error(`Incomplete or invalid native text: missing ${format} opening`);
  // Prefer the opening line, or its first complete sentence if the model wrote a paragraph.
  const line=source.trim().split(/\r?\n/).find(l=>fingerprint(l))?.trim()??'';
  const sentence=line.match(/^.*?[.!?](?=\s|$)/)?.[0]??line;
  const hook=format==='carousel'?line:sentence.length<=350?sentence:line.slice(0,350).replace(/\s+\S*$/,'');
  return normalizeDraft({...v,hook},format);
}
