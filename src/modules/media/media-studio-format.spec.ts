import { MediaStudioService } from './media-studio.service';
import { StudioSlot } from './media-studio-policy';

describe('Media Studio format-specific AI normalization',()=>{
  const slot:StudioSlot={id:'2026-11-19:x:text:0',date:'2026-11-19',platform:'x',
    format:'text',seriesKey:'changed-my-mind',seriesName:'I Changed My Mind'};
  const hook='I opened my phone this morning and noticed the numbers.';
  const draft={slotId:slot.id,title:'Changed my mind about morning routines',hook,
    hookAlternatives:['My health check-in changed a small habit.'],
    copy:`${hook} I used to trust my mood, but the check-in changed how I decide what to do next.`,
    script:'Legacy AI-generated video script.',shotLocation:'Bedroom',
    shotList:[{time:'0:00',shot:'A close-up',direction:'Film the phone',spokenLine:'Start talking'}],
    slides:[{headline:'Video title',copy:'Caption',visual:'Thumbnail'}],
    cover:'A thumbnail',caption:'A video caption',hashtags:[],pinnedComment:'How do you decide?',
    evidenceId:'source-1',storyArc:'A real habit and a changed decision'};
  const service=Object.create(MediaStudioService.prototype) as MediaStudioService;

  it('discards all video and visual fields in an AI-generated X text post',()=>{
    const normalized=(service as any).normalize(slot,draft,new Set(['source-1']),[]);
    expect(normalized.copy).toBe(draft.copy);
    expect(normalized.script).toBe('');
    expect(normalized.shotLocation).toBe('');
    expect(normalized.shotList).toEqual([]);
    expect(normalized.slides).toEqual([]);
    expect(normalized.cover).toBe('');
    expect(normalized.caption).toBe('');
    expect(normalized.fingerprint).not.toContain('Legacy AI-generated');
  });
  it('does not strip the actual spoken script and filming directions from reels',()=>{
    const reel={...slot,platform:'instagram' as const,format:'reel' as const};
    const normalized=(service as any).normalize(reel,draft,new Set(['source-1']),[]);
    expect(normalized.script).toBe(draft.script);
    expect(normalized.shotLocation).toBe('Bedroom');
    expect(normalized.shotList).toHaveLength(1);
  });
});

describe('native channel contract',()=>{
  const service=Object.create(MediaStudioService.prototype) as any;
  it.each(['instagram','whatsapp'])('generates only frame fields for %s stories',platform=>{
    const slot={id:'story',date:'2026-12-06',platform,format:'story',seriesKey:'test',seriesName:'Test'};
    const schema=service.schema(slot).properties.posts.items;
    expect(schema.required).toContain('slides');
    for(const name of ['copy','script','caption','pinnedComment','cover','shotList','hashtags'])expect(schema.required).not.toContain(name);
    const post=service.normalize(slot,{slotId:'story',title:'Guitar practice',hook:'The guitar chord sounded wrong until I moved my finger',hookAlternatives:['A tiny guitar change'],slides:[{headline:'One chord',copy:'The chord sounded wrong, but one finger fixed it.',visual:'Close-up of guitar fretboard'}],copy:'Extra',caption:'Extra',pinnedComment:'Extra',script:'Extra',evidenceId:'valid'},new Set(['valid']),[]);
    expect(post).toMatchObject({copy:'',caption:'',pinnedComment:'',script:'',shotList:[],hashtags:[]});
    expect(post.slides).toHaveLength(1);
  });
  it('uses only publishable copy for X',()=>{
    const required=service.schema({platform:'x',format:'text'}).properties.posts.items.required;
    expect(required).toContain('copy');
    for(const name of ['script','caption','slides','pinnedComment','hashtags'])expect(required).not.toContain(name);
  });
});

it('reports the actual missing long-video deliverables instead of a generic failure',()=>{
  const service=Object.create(MediaStudioService.prototype) as any;
  const hook='What happens when a practice session gets shorter?';
  const slot={id:'video',date:'2026-12-11',platform:'youtube',format:'long_video',seriesKey:'learning-at-30',seriesName:'Learning at 30'};
  const plan={title:'A small experiment',hook,alternateHook:'Can shorter practice make a difference?',evidenceId:'',sourceMode:'proposal'};
  expect(()=>service.composeLockedDraft(slot,{slotId:'video',script:'A short outline.',shotList:[]},plan)).toThrow(/spoken script .*650 minimum words.*missing filming location.*missing final caption.*missing thumbnail direction.*timed shots 0\/3 minimum/);
});
