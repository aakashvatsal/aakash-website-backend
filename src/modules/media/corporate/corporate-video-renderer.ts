import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException } from '@nestjs/common';
import type { BrandId, NativeDraft } from './corporate-brand-policy';
import type { VisualSettings } from './corporate-creative-policy';

const exec=promisify(execFile);
export const VIDEO_FORMATS=['reel','youtube-short','youtube-long'];
export const VIDEO_LIMIT=2;
export type Scene={captions:string[];visual:string};
export function videoPlan(format:string,draft:NativeDraft){
  if(!VIDEO_FORMATS.includes(format)||typeof draft.script!=='string')throw new BadRequestException('Choose an approved video script');
  const words=draft.script.trim().split(/\s+/).filter(Boolean);
  const long=format==='youtube-long', max=long?750:145;
  if(words.length<12||words.length>max||words.some(w=>w.length>35)||/[\u0000-\u0008\u000b-\u001f]/.test(draft.script))throw new BadRequestException(`Video requires 12–${max} words and readable caption text; revise the approved script if needed`);
  const shots=Array.isArray(draft.shots)?draft.shots:[];
  const count=Math.min(Math.max(shots.length,3),Math.ceil(words.length/12),12);
  const scenes:Scene[]=[];
  for(let i=0;i<count;i++){
    const chunk=words.slice(Math.floor(i*words.length/count),Math.floor((i+1)*words.length/count));
    const captions:string[]=[];let line='';
    for(const word of chunk){if(line&&(line.length+word.length+1>55||line.split(' ').length>=9)){captions.push(line);line='';}line+=(line?' ':'')+word;}
    if(line)captions.push(line);
    scenes.push({captions,visual:typeof shots[i]?.visual==='string'?shots[i].visual:''});
  }
  return {format,width:long?1280:720,height:long?720:1280,maxSeconds:long?330:60,wordCount:words.length,estimatedSeconds:Math.ceil(words.length*60/155),scenes};
}
export type VideoPlan=ReturnType<typeof videoPlan>;
export function validateVideoOptions(raw:Record<string,unknown>,count:number){
  if(raw.confirmed!==true||typeof raw.narration!=='boolean')throw new BadRequestException('Confirm production and narration choice');
  if(!Array.isArray(raw.imageIds)||raw.imageIds.length!==count||raw.imageIds.some(id=>typeof id!=='string'||id.length>100))throw new BadRequestException('Choose one image or typography per scene');
  if(typeof raw.musicId!=='string'||raw.musicId.length>100)throw new BadRequestException('Invalid background audio selection');
  return {narration:raw.narration,imageIds:raw.imageIds as string[],musicId:raw.musicId};
}
const ff=()=>process.env.HSAKAA_CORPORATE_FFMPEG_PATH||'ffmpeg';
const probe=()=>process.env.HSAKAA_CORPORATE_FFPROBE_PATH||'ffprobe';
const speech=()=>process.env.HSAKAA_CORPORATE_ESPEAK_PATH||'espeak';
async function cmd(file:string,args:string[],cwd:string,timeout=30000){
  return exec(file,args,{cwd,timeout,killSignal:'SIGKILL',maxBuffer:1024*1024});
}
async function duration(file:string,cwd:string){
  const r=await cmd(probe(),['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',file],cwd);
  const n=Number(r.stdout.trim());if(!Number.isFinite(n)||n<=0)throw new Error('Invalid audio or video duration');return n;
}
const stamp=(s:number)=>{const ms=Math.round(s*1000);return `${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`;};
const hex=(s:string)=>s.slice(1);
const assColor=(s:string)=>`&H00${s.slice(5,7)}${s.slice(3,5)}${s.slice(1,3)}`;
const safeCaption=(s:string)=>s.replace(/[<>{}\\]/g,c=>({'<':'‹','>':'›','{':'｛','}':'｝','\\':'＼'}[c]||c));
export async function renderCorporateVideo(input:{brand:BrandId;plan:VideoPlan;visuals:VisualSettings;narration:boolean;images:(Buffer|null)[];music:Buffer|null}){
  const dir=await mkdtemp(join(tmpdir(),'hsakaa-video-'));
  const {plan,visuals}=input,{width:w,height:h}=plan;
  try{
    const audio:string[]=[],stills:string[]=[],subs:string[]=[];let elapsed=0,index=0;
    const bg=hex(visuals.background);
    for(let i=0;i<plan.scenes.length;i++){
      const scene=plan.scenes[i],start=elapsed;
      for(const caption of scene.captions){
        let seconds=Math.max(1.5,caption.split(' ').length*60/155);
        if(input.narration){
          const wav=`voice${index}.wav`,txt=`voice${index}.txt`;
          await writeFile(join(dir,txt),caption,'utf8');
          await cmd(speech(),['-v','en','-s','155','-f',txt,'-w',wav],dir);
          seconds=await duration(wav,dir);
          audio.push(`file '${wav}'`);
        }
        subs.push(`${index+1}\n${stamp(elapsed)} --> ${stamp(elapsed+seconds)}\n${safeCaption(caption)}\n`);
        elapsed+=seconds;index++;
        if(elapsed>plan.maxSeconds)throw new Error('Narration or caption timing exceeds platform duration limit; shorten approved script');
      }
      const png=`scene${i}.png`;
      const image=input.images[i];
      const base=['-hide_banner','-loglevel','error','-y','-threads','2','-filter_threads','1'];
      const header=Math.round(h*.09), imageHeight=Math.round(h*.61);
      if(image){
        const src=`input${i}.img`;const codec=image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'png':image[0]===255&&image[1]===216?'mjpeg':image.toString('ascii',0,4)==='RIFF'&&image.toString('ascii',8,12)==='WEBP'?'webp':null;if(!codec)throw new Error('Invalid image bytes');await writeFile(join(dir,src),image);
        await cmd(ff(),[...base,'-protocol_whitelist','file,pipe','-f','image2','-pattern_type','none','-c:v',codec,'-i',src,'-vf',`scale=${w}:${imageHeight}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:${header}+(${imageHeight}-ih)/2:color=0x${bg},setsar=1`,'-frames:v','1','-threads','1',png],dir);
      }else{
        await cmd(ff(),[...base,'-f','lavfi','-i',`color=c=0x${bg}:s=${w}x${h}`,'-frames:v','1','-threads','1',png],dir);
      }
      stills.push(`file '${png}'\nduration ${(elapsed-start).toFixed(5)}`);
    }
    stills.push(`file 'scene${plan.scenes.length-1}.png'`);
    await writeFile(join(dir,'stills.txt'),stills.join('\n'));
    await writeFile(join(dir,'captions.srt'),subs.join('\n'));
    if(input.narration){
      await writeFile(join(dir,'audio.txt'),audio.join('\n'));
      await cmd(ff(),['-hide_banner','-loglevel','error','-y','-f','concat','-safe','1','-i','audio.txt','-c:a','pcm_s16le','voice.wav'],dir);
    }
    if(input.music)await writeFile(join(dir,'music.audio'),input.music);
    const args=['-hide_banner','-loglevel','error','-y','-threads','2','-filter_threads','1','-filter_complex_threads','1','-f','concat','-safe','1','-i','stills.txt'];
    if(input.narration)args.push('-i','voice.wav');
    else args.push('-f','lavfi','-i','anullsrc=r=44100:cl=mono');
    if(input.music){const wav=input.music.toString('ascii',0,4)==='RIFF'&&input.music.toString('ascii',8,12)==='WAVE';const mp3=input.music.toString('ascii',0,3)==='ID3'||(input.music[0]===255&&(input.music[1]&224)===224);if(!wav&&!mp3)throw new Error('Invalid MP3 or WAV bytes');args.push('-stream_loop','-1','-protocol_whitelist','file,pipe','-f',wav?'wav':'mp3','-i','music.audio');}
    const brand=input.brand==='8lete'?'8lete':'Frayto';
    const font=visuals.font==='serif'?'DejaVu Serif':'DejaVu Sans';
    const vf=`fps=25,drawbox=x=0:y=0:w=iw:h=${Math.round(h*.075)}:color=0x${bg}:t=fill,drawbox=x=${Math.round(w*.05)}:y=${Math.round(h*.08)}:w=${Math.round(w*.12)}:h=5:color=0x${hex(visuals.accent)}:t=fill,drawtext=font='${font}':text=${brand}:expansion=none:fontsize=${Math.round(h*.034)}:fontcolor=0x${hex(visuals.foreground)}:x=${Math.round(w*.05)}:y=${Math.round(h*.022)},drawbox=x=0:y=${Math.round(h*.72)}:w=iw:h=${Math.round(h*.28)}:color=0x${bg}:t=fill,subtitles=captions.srt:force_style='FontName=${font},FontSize=${w<h?17:23},PrimaryColour=${assColor(visuals.foreground)},OutlineColour=${assColor(visuals.background)},BorderStyle=1,Outline=1,Shadow=0,Alignment=2,MarginV=29,MarginL=24,MarginR=24'`;
    args.push('-vf',vf,'-map','0:v:0');
    if(input.music)args.push('-filter_complex','[1:a]aresample=44100[v];[2:a]aresample=44100,volume=0.10[m];[v][m]amix=inputs=2:duration=longest:normalize=0[a]','-map','[a]');
    else args.push('-map','1:a:0');
    args.push('-t',elapsed.toFixed(3),'-c:v','libx264','-preset','fast','-crf','23','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart','output.mp4');
    await cmd(ff(),args,dir,240000);
    const info=await stat(join(dir,'output.mp4'));
    if(!info.size||info.size>100*1024*1024)throw new Error('Video output is empty or exceeds 100 MB');
    const actual=await duration('output.mp4',dir);
    if(actual>plan.maxSeconds+0.1||Math.abs(actual-elapsed)>0.5)throw new Error('Video duration verification failed');
    return {bytes:await readFile(join(dir,'output.mp4')),seconds:actual,width:w,height:h};
  }finally{await rm(dir,{recursive:true,force:true});}
}
