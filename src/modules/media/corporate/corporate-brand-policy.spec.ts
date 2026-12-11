import { BRANDS, defaultEditorial, validateEditorial, slotIdentity, fingerprint, historyBrief, istDate, normalizeDraft, normalizeGeneratedDraft, seedProfile, validDate, week, writingSchema } from './corporate-brand-policy';

const words=(n:number)=>Array.from({length:n},(_,i)=>`word${i}`).join(' ');
const linkedin={title:'Reduce missed handoffs',topic:'handoff ownership',hook:'Name the owner before the deadline.',copy:`Name the owner before the deadline. ${words(100)}`,hashtags:['#Operations']};
describe('corporate brand policy',()=>{
  it('starts with unapproved editable profiles, not confirmed marketing claims',()=>{
    expect(seedProfile('8lete').approved).toBe(false);expect(seedProfile('frayto').approved).toBe(false);
    expect(seedProfile('8lete').knowledge).not.toContain('InstaTrac');expect(seedProfile('frayto').knowledge).not.toContain('fee reminders');
  });
  it('uses IST and strictly validates dates',()=>{expect(istDate(new Date('2026-12-08T19:00:00Z'))).toBe('2026-12-09');expect(validDate('2026-02-30')).toBe(false);expect(validDate('2026-12-09')).toBe(true);});
  it.each(['8lete','frayto'] as const)('provides seven distinct dates and two blog slots for %s',(id)=>{
    const slots=week(id,'2026-12-09');expect(new Set(slots.map(s=>s.date)).size).toBe(7);expect(slots.filter(s=>s.format==='blog')).toHaveLength(2);expect(slots.every(s=>BRANDS[id].series.some(r=>r[0]===s.seriesKey))).toBe(true);
    expect(slots).toHaveLength(14);expect(new Set(slots.map(s=>s.slotId)).size).toBe(14);expect(week(id,'2026-12-10')[0]).toEqual(slots[2]);
  });
  it('renames and disables series without changing stable slot identities',()=>{const c=defaultEditorial('8lete');const before=week('8lete','2026-12-09',c);const key=before[0].seriesKey;c.series.find(s=>s.key===key)!.name='New name';const edited=validateEditorial(c,defaultEditorial('8lete'));expect(week('8lete','2026-12-09',edited)[0].slotId).toBe(slotIdentity(before[0]));expect(week('8lete','2026-12-09',edited)[0].seriesName).toBe('New name');edited.series.find(s=>s.key===key)!.enabled=false;expect(week('8lete','2026-12-09',edited).some(s=>s.seriesKey===key)).toBe(false);expect(defaultEditorial('frayto').series.some(s=>s.key===key)).toBe(false);});
  it('rejects duplicate schedule rows, stale revisions, deleted series, invalid formats and odd budgets',()=>{const base=defaultEditorial('8lete');expect(()=>validateEditorial({...base,schedule:[...base.schedule,base.schedule[0]]},base)).toThrow('Duplicate');expect(()=>validateEditorial({...base,revision:1},base)).toThrow('reload');expect(()=>validateEditorial({...base,series:base.series.slice(1)},base)).toThrow('Disable');expect(()=>validateEditorial({...base,schedule:[{...base.schedule[0],format:'blog'}]},base)).toThrow('Invalid schedule');expect(()=>validateEditorial({...base,dailyLimit:15},base)).toThrow('even');});
  it('supports more than two slots and zero-content days',()=>{const c=defaultEditorial('8lete');const first=c.schedule[0];c.schedule=c.schedule.filter(r=>r.weekday!==1);c.schedule.push({...first,seriesKey:'science-of-sport'});const edited=validateEditorial(c,defaultEditorial('8lete'));const slots=week('8lete','2026-12-07',edited);expect(slots.filter(s=>s.date==='2026-12-07')).toHaveLength(3);expect(slots.filter(s=>s.date==='2026-12-08')).toHaveLength(0);});
  it('normalizes casing and punctuation for exact uniqueness',()=>{expect(fingerprint('Name THE owner!')).toBe(fingerprint('name the owner'));});
  it('deduplicates and bounds prompt history',()=>{const rows=Array.from({length:100},(_,i)=>({date:'2026-12-09',title:'T'.repeat(180),hook:`Hook ${i} ${'A'.repeat(330)}`,topic:'B'.repeat(400)}));const brief=historyBrief([...rows,rows[0]]);expect(brief.knownHooks).toBe(100);expect(brief.includedHooks).toBeLessThan(100);expect(JSON.stringify(brief.items).length).toBeLessThan(18500);});
  it('returns only native LinkedIn fields',()=>{expect(normalizeDraft({...linkedin,slides:[{}]},'text')).toEqual(linkedin);expect(writingSchema('text').required).not.toContain('caption');});
  it('rejects different first opening and placeholders',()=>{expect(()=>normalizeDraft({...linkedin,copy:words(100)},'text')).toThrow('Native opening');expect(()=>normalizeDraft({...linkedin,title:'Detail 2'},'text')).toThrow('Incomplete');});
  it('validates native carousel slides, not video fields',()=>{const slides=Array.from({length:5},(_,i)=>({headline:i===0?'How handoffs fail':`Handoff ${i}`,copy:'Give the task a named owner.',visual:'A simple process diagram'}));const draft={title:'Handoffs',topic:'ownership',hook:'How handoffs fail',slides,caption:'Assign the owner.',hashtags:[]};expect(normalizeDraft(draft,'carousel')).toEqual(draft);expect(()=>normalizeDraft({...draft,slides:slides.slice(0,2)},'carousel')).toThrow();expect(writingSchema('carousel').required).not.toContain('script');});
  it('validates video and blog deliverables',()=>{const reel={title:'A better handoff',topic:'handoff checklist',hook:'One task, one owner.',script:'One task, one owner. Demonstrate the handoff.',shots:Array.from({length:3},()=>({visual:'Process diagram',spokenOrOverlay:'Name the next owner'})),caption:'A checklist',hashtags:[]};expect(normalizeDraft(reel,'reel')).toEqual(reel);const blog={title:'A better handoff',topic:'handoff checklist',hook:'One task, one owner.',body:`One task, one owner. ${words(550)}`,slug:'better-handoff',metaDescription:'A guide to operational handoffs.',imageBrief:'A simple process illustration'};expect(normalizeDraft(blog,'blog')).toEqual(blog);expect(()=>normalizeDraft({...blog,body:'One task, one owner.'},'blog')).toThrow('Blog needs');expect(writingSchema('blog').required).not.toContain('hashtags');});
});

describe('native opening is canonical',()=>{
  it('uses real writing rather than rejecting separately generated hook',()=>{
    const draft=normalizeGeneratedDraft({...linkedin,hook:'Different metadata hook'},'text');expect(draft.hook).toBe(linkedin.hook);expect(draft.copy).toBe(linkedin.copy);expect(writingSchema('text').required).not.toContain('hook');
  });
  it('supports carousel opening without a redundant hook',()=>{
    const draft=normalizeGeneratedDraft({title:'A plan',topic:'Practice design',slides:Array.from({length:5},(_,i)=>({headline:`Practice design ${i+1}`,copy:'A useful explanation',visual:'A diagram'})),caption:'A practical plan',hashtags:[]},'carousel');expect(draft.hook).toBe('Practice design 1');
  });
  it('accepts a blog with no separate hook and rejects a short blog with a count',()=>{
    const blog={title:'A plan',topic:'Practice design',body:`Start with the objective.\n\n${words(550)}`,slug:'a-plan',metaDescription:'A practical plan',imageBrief:'A diagram'};expect(normalizeGeneratedDraft(blog,'blog').hook).toBe('Start with the objective.');expect(()=>normalizeGeneratedDraft({...blog,body:'Short article.'},'blog')).toThrow('received 2');
  });
});
