import { validateReview } from '../media-brand-intelligence';
/** Legacy overrides were restricted to soft scores. Keep reading those records. */
export function canOverrideReview(review:unknown):boolean {
  const parsed=validateReview(review);
  return !!parsed && !parsed.pass && parsed.hardBlocks.length===0;
}
export const OWNER_EDITORIAL_POLICY='owner-editorial-v2' as const;
export function hasPassingReview(review:unknown):boolean {
  if(!review||typeof review!=='object')return false;
  const r=review as {pass?:unknown;hardBlocks?:unknown};
  // Preserve already stored independent passing reviews, including legacy records.
  return r.pass===true&&(!Array.isArray(r.hardBlocks)||r.hardBlocks.length===0);
}
/** A human may explicitly accept editorial warnings or a missing review. Never synthesize a passing review. */
export function createOwnerOverride(review:unknown,revision:number,at:Date=new Date()) {
  const r=validateReview(review);
  return {confirmed:true as const,policy:OWNER_EDITORIAL_POLICY,revision,score:r?.score??null,reviewStatus:r?'reviewed' as const:'unavailable' as const,hardBlocks:r?.hardBlocks??[],at};
}
export function approvedWriting(row:any):boolean {
  if(!row?.draft || row.state!=='approved')return false;
  if(hasPassingReview(row.review))return true;
  const o=row.ownerOverride;
  if(o?.confirmed!==true||o.revision!==(row.revision??0))return false;
  if(o.policy===OWNER_EDITORIAL_POLICY){
    const r=validateReview(row.review);
    return o.score===(r?.score??null)&&o.reviewStatus===(r?'reviewed':'unavailable')&&JSON.stringify(o.hardBlocks)===JSON.stringify(r?.hardBlocks??[]);
  }
  return canOverrideReview(row.review);
}
export function imageDailyLimit(brand:string,env:NodeJS.ProcessEnv=process.env):number {
  const raw=env[`HSAKAA_CORPORATE_${brand.toUpperCase()}_IMAGE_DAILY_LIMIT`]??env.HSAKAA_CORPORATE_IMAGE_DAILY_LIMIT;
  const n=raw===undefined?2:Number(raw);
  return Number.isInteger(n)&&n>=0&&n<=30?n:2;
}
export function shouldKeepImprovement(before:ReturnType<typeof validateReview>,after:ReturnType<typeof validateReview>):boolean {
  if(!after)return false;
  if(!before)return true;
  if(after.hardBlocks.length)return false;
  return before.hardBlocks.length>0||after.pass||after.score>before.score;
}
