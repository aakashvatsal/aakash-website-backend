import { BadRequestException } from '@nestjs/common';
import type { NativeDraft, BrandId } from './corporate-brand-policy';

export type VisualSettings={background:string;foreground:string;accent:string;layout:'editorial'|'minimal';font:'sans'|'serif';logoId:string};
export const defaultVisuals=(brand:BrandId):VisualSettings=>({background:brand==='8lete'?'#102522':'#11243C',foreground:'#FFFFFF',accent:brand==='8lete'?'#A8E063':'#67B9F5',layout:'editorial',font:'sans',logoId:''});
function luminance(hex:string){const c=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];}
export function validateVisuals(raw:unknown):VisualSettings{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new BadRequestException('Visual settings required');
 const v=raw as Record<string,unknown>;
 for(const k of ['background','foreground','accent'])if(typeof v[k]!=='string'||!/^#[0-9a-f]{6}$/i.test(v[k] as string))throw new BadRequestException('Use six-digit HEX colours');
 const a=luminance(v.background as string),b=luminance(v.foreground as string);if((Math.max(a,b)+.05)/(Math.min(a,b)+.05)<4.5)throw new BadRequestException('Text and background need at least 4.5:1 contrast');
 if(!['editorial','minimal'].includes(String(v.layout))||!['sans','serif'].includes(String(v.font))||typeof v.logoId!=='string'||v.logoId.length>100)throw new BadRequestException('Invalid visual layout, font or logo');
 return {background:v.background as string,foreground:v.foreground as string,accent:v.accent as string,layout:v.layout as VisualSettings['layout'],font:v.font as VisualSettings['font'],logoId:v.logoId};
}
export type CreativeFrame={headline:string;copy:string;visual:string};
export function creativePlan(format:string,draft:NativeDraft){
 const s=(v:unknown)=>typeof v==='string'?v.trim():'';
 const carousel=format==='carousel';
 const vertical=['reel','youtube-short'].includes(format);
 const landscape=['blog','youtube-long'].includes(format);
 if(!carousel&&!vertical&&!landscape&&!['text','short-text','facebook-post','newsletter'].includes(format))throw new BadRequestException('Unsupported creative format');
 const frames:CreativeFrame[]=carousel&&Array.isArray(draft.slides)?draft.slides.map(x=>({headline:s(x?.headline),copy:s(x?.copy),visual:s(x?.visual)})):[{headline:s(draft.title),copy:'',visual:s(draft.imageBrief)||s(draft.thumbnailBrief)||s(draft.topic)}];
 if((carousel&&(frames.length<5||frames.length>7))||frames.some(f=>!f.headline||(carousel&&!f.copy)))throw new BadRequestException('Approved writing is missing complete visual frames');
 return {width:landscape?1600:1080,height:landscape?900:vertical?1920:carousel?1350:1080,format,frames};
}
