import { videoPlan, validateVideoOptions, renderCorporateVideo } from './corporate-video-renderer';
import { defaultVisuals } from './corporate-creative-policy';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const draft={title:'Test',topic:'Test',hook:'This is a test',script:'This is a test of the approved script. Every word remains in the video, with clear captions and useful context for the audience.',shots:[{visual:'First'},{visual:'Second'},{visual:'Third'}]};
describe('corporate video policy',()=>{
 test('retains the approved script in ordered captions',()=>{const p=videoPlan('reel',draft);expect(p.scenes.flatMap(s=>s.captions).join(' ')).toBe(draft.script);expect([p.width,p.height,p.maxSeconds]).toEqual([720,1280,60]);});
 test('long-form uses landscape',()=>{const p=videoPlan('youtube-long',draft);expect([p.width,p.height,p.maxSeconds]).toEqual([1280,720,330]);});
 test('rejects nonvideo and oversized scripts',()=>{expect(()=>videoPlan('blog',draft)).toThrow();expect(()=>videoPlan('reel',{...draft,script:'word '.repeat(146)})).toThrow();});
 test('requires explicit confirmation and scene inputs',()=>{expect(()=>validateVideoOptions({confirmed:false,narration:true,imageIds:[''],musicId:''},1)).toThrow();expect(()=>validateVideoOptions({confirmed:true,narration:true,imageIds:[],musicId:''},1)).toThrow();expect(validateVideoOptions({confirmed:true,narration:false,imageIds:[''],musicId:''},1)).toEqual({narration:false,imageIds:[''],musicId:''});});
});
const integration=process.env.HSAKAA_TEST_LOCAL_VIDEO==='true'?test:test.skip;
integration('renders a playable local MP4 with captions, image, voice and music',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'corporate-video-test-'));
 try{
  const png=join(dir,'image.png'),wav=join(dir,'music.wav'),out=join(dir,'output.mp4');
  execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=blue:s=320x240','-frames:v','1','-threads','1',png]);
  execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','sine=frequency=220:duration=1',wav]);
  const plan=videoPlan('reel',draft);
  const result=await renderCorporateVideo({brand:'8lete',plan,visuals:defaultVisuals('8lete'),narration:true,images:plan.scenes.map((_,i)=>i===0?readFileSync(png):null),music:readFileSync(wav)});
  writeFileSync(out,result.bytes);
  const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',out],{encoding:'utf8'}));
  expect(info.streams.find((s:any)=>s.codec_type==='video')).toMatchObject({codec_name:'h264',width:720,height:1280});
  expect(info.streams.find((s:any)=>s.codec_type==='audio')).toMatchObject({codec_name:'aac'});
  expect(result.seconds).toBeGreaterThan(4);expect(result.seconds).toBeLessThan(60);
  execFileSync('ffmpeg',['-v','error','-i',out,'-f','null','-']);
 }finally{rmSync(dir,{recursive:true,force:true});}
},120000);
