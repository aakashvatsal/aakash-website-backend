import { createHash } from 'node:crypto';
import { HealthAttentionPriority } from './schemas/health-attention-item.schema';

type Row = Record<string, any>;
const record = (v: unknown): Row => v && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.map(record) : [];
const text = (v: unknown) => typeof v === 'string' ? v.trim() : '';
const healthCategories = new Set(['skincare','haircare','personal_care','supplement','medicine','fitness','food','meditation']);
const careCategories = new Set(['skincare','haircare','personal_care']);
const activeStatuses = new Set(['available','in_use','low']);
const key = (v: unknown) => createHash('sha256').update(JSON.stringify(v) ?? '').digest('hex').slice(0,20);
export function hasGymGoal(goals: unknown): boolean {
  return rows(goals).some(g => g.isActive !== false && g.status === 'active' && ['gym','fitness','training','strength','muscle'].includes(text(g.category).toLowerCase()) && text(g.targetValue));
}
export function inventoryForPlanning(value: unknown, now = new Date()) {
  return rows(record(value).products).filter(p => healthCategories.has(p.category)).map(p => {
    const expiry = p.expiresAt ? new Date(p.expiresAt).getTime() : NaN;
    const expired = Number.isFinite(expiry) && expiry <= +now;
    const effects = Array.isArray(p.sideEffectsObserved) ? p.sideEffectsObserved.filter(Boolean) : [];
    const usage = record(p.usage);
    const exhausted = Number(usage.initialQuantity) > 0 && typeof usage.remainingQuantity === 'number' && usage.remainingQuantity <= 0;
    const available = activeStatuses.has(p.status) && !expired && !exhausted && p.isArchived !== true && p.isActive !== false;
    return { id: String(p._id ?? p.id ?? ''), name: p.name, brand: p.brand, variant: p.variant, category: p.category, subCategory: p.subCategory, status: p.status,
      availability: expired ? 'expired' : exhausted ? 'empty' : available ? 'owned' : 'not_available',
      archived: p.isArchived === true, routineEligible: available && !effects.length && p.category !== 'medicine',
      openedAt: p.openedAt, expiresAt: p.expiresAt, ingredients: p.ingredients, purposes: p.purposes, suitableFor: p.suitableFor, usageInstructions: p.usageInstructions,
      benefitsObserved: p.benefitsObserved, sideEffectsObserved: effects, effectivenessScore: p.effectivenessScore, notes: p.notes };
  });
}
export function shouldRefreshAdaptiveDay(day: Row, today: string, hash: string): boolean {
  return day.dateKey !== today && day.status === 'planned' && day.lockedByOwner !== true && day.adaptiveContextHash !== hash;
}
// Keep the stable inputs separate from changing daily measurements and generated output.
// No AI calls are needed to detect inventory/goal/report changes.
function stable(v: any): any {
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') {
    if (typeof v.toHexString === 'function') return v.toHexString();
    return Object.fromEntries(Object.keys(v).sort().filter(k => !['_id','__v','createdAt','updatedAt','lastReviewedAt','reviewVersion','onboardingCompletedAt'].includes(k)).map(k => [k,stable(v[k])]));
  }
  return v;
}
export function adaptiveContextHash(context: Row): string {
  const fields = ['baseline','goals','governance','productInventory','configuredSupplements','skincareProducts','haircareProducts','intimateCareProducts','uploadedHealthReportEvidence','recentPhotoAnalyses','recentOwnerUpdates','latestSkinRoutineStatus'];
  return createHash('sha256').update(JSON.stringify(stable({ revision: 'owned-care-routines-v13-exact-eye-and-acid-labels', ...Object.fromEntries(fields.map(k => [k,context[k]])) }))).digest('hex');
}
// Allocate space before serializing. Never cut an arbitrary JSON string mid-token.
// Preserve the clinical/owner and inventory sections ahead of historical detail.
export function compactPlanningContext(context: Row, maxChars: number): string {
  const priorities: Array<[string,number]> = [
    ['today',100],['baseline',4500],['goals',2600],['governance',1400],['productInventory',10000],['careProductResearch',3500],['configuredSupplements',2400],['skincareProducts',2500],['haircareProducts',2000],['intimateCareProducts',1000],['uploadedHealthReportEvidence',6500],['recentOwnerUpdates',3000],['recentCareLogs',6000],['recentPlanExecution',6500],['recentHealth',2700],['recentDiet',1200],['recentMeditation',400],['recentPhotoAnalyses',4000],['latestHealthReports',900],['recentProgressReviews',600],['healthIntelligence',1000],['productPurchaseSignals',300],
  ];
  const output: Row = {}; const omitted: string[] = [];
  const fit = (v: unknown, cap: number): unknown => {
    if (JSON.stringify(v ?? null).length <= cap) return v ?? null;
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      for (const item of v) {
        const candidate = fit(item, Math.max(100, Math.floor(cap / Math.max(1, Math.min(v.length, 12)))));
        if (JSON.stringify([...out,candidate]).length > cap) break;
        out.push(candidate);
      }
      return out;
    }
    if (v && typeof v === 'object') {
      const entries = Object.entries(v); const out: Row = {};
      for (const [k,val] of entries) {
        const candidate = ['name','dateKey','date','status','domain','label','category','subCategory'].includes(k) && typeof val === 'string' ? val : fit(val, Math.max(60, Math.floor(cap / Math.max(1, Math.min(entries.length, 8)))));
        if (JSON.stringify({...out,[k]:candidate}).length <= cap) out[k] = candidate;
      }
      return out;
    }
    return typeof v === 'string' ? v.slice(0,Math.max(0,Math.floor(cap/2)-12)) + ' [shortened]' : null;
  };
  for (const [name,allocation] of priorities) {
    const cap = Math.max(0, Math.floor(allocation * maxChars / 55000));
    const value = context[name]; if (value === undefined) continue;
    const next = fit(value,cap);
    if (JSON.stringify(next) !== JSON.stringify(value)) omitted.push(name);
    if (JSON.stringify({...output,[name]:next}).length <= maxChars - 1600) output[name]=next;
    else if (!omitted.includes(name)) omitted.push(name);
  }
  output.contextLimitations = { policyRevision: 'inventory-first-v1', shortenedSections: omitted, instruction: 'Missing ingredient lists do not prevent ordinary label-directed use of recognizable owned basic care products. Never invent ingredients, strengths or treatment schedules. Review genuine contraindications or ambiguous treatments only.' };
  return JSON.stringify(output);
}
export type AdaptiveRequest = { key: string; priority: HealthAttentionPriority; title: string; message: string; action: string; domain: string; sourceType: string; sourceKey: string; evidence: Record<string,unknown> };
export function buildAdaptiveRequests(setup: Row, settings: Row = {}, now = new Date()): AdaptiveRequest[] {
  const result: AdaptiveRequest[] = [];
  const add = (id: string, domain: string, title: string, message: string, action: string, path: string, priority = HealthAttentionPriority.ACTION) => result.push({key:`adaptive:${id}`,priority,title,message,action,domain,sourceType:'adaptive_care',sourceKey:id,evidence:{path}});
  const baseline = record(setup.baseline);
  const goals = rows(setup.goals).filter(g=>g.isActive !== false && g.status==='active');
  const matches = (categories: string[]) => goals.some(g=>categories.includes(text(g.category).toLowerCase()));
  if (!baseline.onboardingCompleted) add('baseline','health','Confirm your health baseline','One-time baseline information helps avoid unsuitable exercise, meals and care.','Review existing fields and supply only missing constraints.','/admin/health/plan',HealthAttentionPriority.IMPORTANT);
  if (!hasGymGoal(goals)) add('gym_goal','gym','What do you want to achieve in the gym?','A specific objective is needed to choose training volume, progression and recovery.','Save your gym objective, preferred timeframe and any limitations on Gym.','/admin/health/gym',HealthAttentionPriority.IMPORTANT);
  const reports=rows(setup.sourceReports);
  if (!reports.length) add('existing_reports','diet','Do you have recent medical or lab reports?','Existing reports can improve food and nutrient suggestions and help identify questions for your clinician.','Upload existing reports if available. No new test is required by this request.','/admin/health/plan',HealthAttentionPriority.IMPORTANT);
  else {
    const latest=reports[0]; const age=(+now-+new Date(latest.reportDate))/86400000;
    if (Number.isFinite(age) && age >= (settings.reportFreshnessDays || 180)) add(`report_refresh:${key([latest._id,latest.reportDate])}`,'diet','Any newer medical reports?','The most recently uploaded report is older than your evidence review interval.','If you already have newer results, upload them; this is not a recommendation to order tests.','/admin/health/plan',HealthAttentionPriority.IMPORTANT);
  }
  // Only report-extracted or owner-confirmed dates may create lab follow-up reminders.
  for (const report of reports) for (const follow of rows(record(report.analysis).followUpTests)) {
    if(follow.reminderEnabled===false||!['report_explicit','owner_confirmed'].includes(follow.source)||follow.status!=='scheduled'||!follow.dueAt)continue;
    const due=new Date(follow.dueAt); if(!Number.isFinite(+due)||+due>+now+7*86400000)continue;
    const id=key([report._id,follow.testName,due.toISOString()]);
    add(`lab_followup:${id}`,'supplements',`Medical report follow-up: ${text(follow.testName)}`,`Saved report/owner follow-up date: ${due.toISOString().slice(0,10)}. ${text(follow.reason)||text(follow.timingText)}`,'Follow the existing clinician/owner plan. Upload results when available or update the follow-up status; this is not an AI-generated test order.','/admin/health/plan',HealthAttentionPriority.IMPORTANT);
  }
  const inventory = inventoryForPlanning(setup.products,now);
  const usesCare = (category: string) => inventory.some(p => p.category === category && p.availability === 'owned');
  for (const [category,domain,days,relevant] of [
    ['body','gym',settings.bodyPhotoRefreshDays || 30,matches(['body','body_composition','weight','gym','fitness','strength'])],
    ['skin','skincare',settings.skinPhotoRefreshDays || 14,matches(['skin','skincare']) || Boolean(text(record(baseline.skin).goals)) || usesCare('skincare')],
    ['hair','haircare',settings.hairPhotoRefreshDays || 30,matches(['hair','haircare']) || Boolean(text(record(baseline.hair).goals)) || usesCare('haircare')],
  ] as const) {
    if (!relevant) continue;
    const photo=rows(setup.photos).find(p=>p.category===category); const age=photo?(+now-+new Date(photo.takenAt))/86400000:Infinity;
    if (age>=days) add(`${category}_photo:${photo?key([photo._id,photo.takenAt]):'baseline'}`,domain,`Optional ${category} progress photo`, 'A comparable private photo can help assess visible changes for your existing goal. It is not necessary for a diagnosis or a routine.', 'If comfortable, upload a non-intimate photo with similar lighting/angle; otherwise dismiss.',`/admin/health/${domain}`,HealthAttentionPriority.IMPORTANT);
  }
  for (const photo of rows(setup.photos).filter(p=>p.analyzedAt===null && p._id).slice(0,3)) {
    const domain=({skin:'skincare',hair:'haircare',body:'gym'} as Record<string,string>)[photo.category];
    if(domain) add(`analysis_pending:photo:${photo._id}`,domain,'Progress photo awaiting analysis','The photo is saved privately but AI observations are not available yet.','Check AI usage and evidence status; do not upload duplicates.','/admin/health/plan',HealthAttentionPriority.REVIEW);
  }
  for (const report of reports.filter(r=>r.analyzedAt===null && r._id).slice(0,3)) add(`analysis_pending:report:${report._id}`,'supplements','Medical report awaiting analysis','The report is saved privately, but measurements have not been extracted.','Use Re-analyze in Health evidence when AI is available; no supplement changes were made.','/admin/health/plan',HealthAttentionPriority.REVIEW);
  for (const p of inventory) {
    if (!careCategories.has(p.category) || p.archived) continue;
    const id = p.id || key([p.name,p.brand]);
    if (p.sideEffectsObserved.length) add(`reaction:${id}:${key(p.sideEffectsObserved)}`,p.category,`Review reported reaction: ${p.name}`, 'You recorded side effects. Do not automatically include this product in a new care routine.', 'Review the reaction; seek professional advice for persistent or concerning symptoms.','/admin/health/products',HealthAttentionPriority.REVIEW);
    else if (p.availability==='expired'||p.availability==='empty'||['expired','finished'].includes(p.status)) add(`unavailable:${id}:${p.availability}`,p.category,`Review unavailable product: ${p.name}`, 'This product is expired or recorded as empty. It should not be used as an owned care step.', 'Update inventory and review whether replacement is necessary.','/admin/health/products',HealthAttentionPriority.IMPORTANT);
    else if (p.routineEligible && !isBasicCareProduct(p) && (!Array.isArray(p.ingredients)||!p.ingredients.length)) add(`ingredients:${id}`,p.category,`Confirm ingredients: ${p.name}`, 'The inventory lacks formulation details, so compatibility and active ingredients cannot be confirmed.', 'Add the ingredient list from the label, if available; do not guess strengths.','/admin/health/products');
    else if (p.routineEligible && p.openedAt && (+now-+new Date(p.openedAt))/86400000>=28 && !p.benefitsObserved?.length && p.effectivenessScore==null) add(`feedback:${id}`,p.category,`How is ${p.name} working?`, 'You have had this product for a while and no effectiveness feedback is recorded. This is a check-in, not a clinical evaluation interval.', 'Record any benefits, irritation or lack of benefit in Products.','/admin/health/products');
  }
  const strategy=record(setup.strategy);
  // Strategy suggestions are not purchases or prescriptions; show them as review items.
  for (const r of rows(strategy.productRecommendations).filter(r=>['add','replace','review'].includes(r.action)).slice(0,6)) {
    const name=text(r.suggestedProductName)||text(r.currentProduct)||text(r.slot);
    if (!name) continue;
    // Avoid surfacing a stale purchase suggestion once that exact product is owned.
    if (r.action==='add' && inventory.some(p=>p.routineEligible&&text(p.name).toLowerCase()===name.toLowerCase())) continue;
    if (r.action==='add' && ownedCareCandidates(inventory, text(r.domain), `${text(r.slot)} ${name}`).length) continue;
    add(`care:${key([r.domain,r.action,r.slot,name])}`,text(r.domain),`${r.action==='add'?'Consider missing product':r.action==='replace'?'Review replacement':'Review product'}: ${name}`, text(r.reason)||'Review this proposed change before adopting it.','Check the AI Plan strategy and Products inventory; purchase is optional.','/admin/health/plan');
  }
  for (const r of rows(strategy.supplementRecommendations).filter(r=>['add','replace','review_stop','review'].includes(r.action)).slice(0,4)) {
    const name=text(r.suggestedProductName)||text(r.currentSupplement)||text(r.category); if(!name)continue;
    add(`nutrient:${key([r.action,r.category,name])}`,'supplements',`Review nutrient suggestion: ${name}`,text(r.reason)||'Review this suggestion with your existing diet and medical evidence.','Check the strategy; do not start, stop or change a dose automatically. Discuss medically significant changes with a clinician.','/admin/health/plan',HealthAttentionPriority.REVIEW);
  }
  return result;
}

// Conservative purchase suppression: same-role items are candidates to review, not
// interchangeable formulations. Never substitute a product or activate a treatment here.
const careRoles: Array<[string,RegExp]> = [
  ['face_cleanser', /\b(?:face ?wash|facial cleanser|face cleanser|gentle skin cleanser|gentle cleanser|cleanser)\b/i],
  ['body_cleanser', /\b(?:body ?wash|shower gel|body cleanser|body soap)\b/i],
  ['sunscreen', /\b(?:sunscreen|sun ?screen|spf ?[0-9]+|sun protection)\b/i],
  ['moisturizer', /\b(?:moisturi[sz](?:er|ing|ation)|hydrating gel|hydro boost|body lotion|face lotion|barrier cream)\b/i],
  ['shampoo', /\b(?:shampoo|hair wash|scalp cleanse)\b/i],
  ['conditioner', /\bconditioner\b/i],
  ['underarm', /\b(?:under ?arm|deodorant|antiperspirant|roll on)\b/i],
  ['vitamin_c', /\bvitamin c\b/i], ['retinol', /\bretinol\b/i],
  ['eye_caffeine', /\bcaffeine\b/i], ['niacinamide', /\bniacinamide\b/i], ['salicylic_acid', /\bsalicylic acid\b/i], ['azelaic_acid', /\b(?:azelaic acid|azeclair)\b/i],
];
const normalizeCare = (value: unknown) => text(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function careRole(value: unknown, domain: string) {
  const v=normalizeCare(value);
  const explicit: Record<string,string> = { 'face cleanser':'face_cleanser','body cleanser':'body_cleanser','face sunscreen':'sunscreen','body sunscreen':'sunscreen','face moisturizer':'moisturizer','body moisturizer':'moisturizer','regular shampoo':'shampoo','dandruff shampoo':'dandruff_shampoo','underarm care':'underarm' };
  if (explicit[v]) return explicit[v];
  if (/\b(?:dandruff|anti dandruff|medicated|scalpe pro|scalp pro)\b/.test(v)) return 'dandruff_shampoo';
  const role=careRoles.find(([,pattern])=>pattern.test(v))?.[0];
  return domain==='bodycare' && role==='face_cleanser' ? 'body_cleanser' : role;
}
// Basic-care eligibility is independent of a complete INCI list. Do not infer
// a drug, active strength, compatibility or dosing schedule from a brand alone.
export function isBasicCareProduct(p: Row): boolean {
  const identity = [p.name,p.variant,p.subCategory].map(normalizeCare).filter(Boolean).join(' ');
  if (/\b(?:retinol|retinal|tretinoin|adapalene|benzoyl peroxide|salicylic acid|azelaic acid|glycolic acid|lactic acid|peel|medicated|dandruff|ketoconazole|scalpe pro|scalp pro|minoxidil|hydroquinone|steroid|antifungal|antibiotic|exfoliat\w*)\b/.test(identity)) return false;
  // Niacinamide body lotion is an ordinary moisturizer; standalone serums are not.
  if (/\b(?:serum|vitamin c|treatment|10 percent niacinamide)\b/.test(identity)) return false;
  const role = careRole(identity, p.category === 'personal_care' ? 'bodycare' : p.category);
  return ['face_cleanser','body_cleanser','sunscreen','moisturizer','shampoo','conditioner','underarm'].includes(role ?? '');
}
const hasIngredients = (p: Row) => Array.isArray(p.ingredients) && p.ingredients.some((v:unknown)=>Boolean(text(v)));
// Keep a stored strength/brand from being repeated in the display name. Preserve
// old expanded aliases so previous owner reports and usage records still match.
const careProductLabel = (p: Row): string => {
  const name=text(p.name), brand=text(p.brand), variant=text(p.variant);
  const n=normalizeCare(name), b=normalizeCare(brand), v=normalizeCare(variant);
  return [b && !(` ${n} `).includes(` ${b} `)?brand:'', name, v && !(` ${n} `).includes(` ${v} `)?variant:''].filter(Boolean).join(' ');
};
const aliasesFor = (p: Row): string[] => [...new Set([
  normalizeCare(careProductLabel(p)),
  normalizeCare(p.name),
  normalizeCare([p.brand,p.name].filter(Boolean).join(' ')),
  normalizeCare([p.name,p.variant].filter(Boolean).join(' ')),
  normalizeCare([p.brand,p.name,p.variant].filter(Boolean).join(' ')),
].filter(n=>n.length>=3))];
// Manufacturer directions for the exact named Minimalist face-serum strengths.
// This is identity/direction evidence, never a claim of personal tolerance.
const referenceTreatments = [
  {role:'vitamin_c', name:'vitamin c 10', source:'https://beminimalist.co/products/vitamin-c-ethyl-ascorbic-acid-10-acetyl-glucosamine-1', instruction:'Apply 2–3 drops to clean, unaffected facial skin. Spread evenly, let absorb, then moisturise; avoid eyes and irritated skin.'},
  {role:'niacinamide', name:'niacinamide 10', source:'https://beminimalist.co/products/niacinamide-10-with-matmarine', instruction:'Apply 2–3 drops to cleansed, unaffected facial skin. Let absorb before moisturiser; avoid irritated skin.'},
  {role:'retinol', name:'retinol 0 3', source:'https://beminimalist.co/products/retinol-0-3-q10', instruction:'Apply a thin layer to dry, cleansed, unaffected facial skin at night, following the bottle amount. Avoid eyes, lips and irritated areas; follow with moisturiser.'},
  {role:'salicylic_acid', name:'salicylic acid 2', source:'https://beminimalist.co/products/salicylic-acid-2', instruction:'Apply 2–3 drops to cleansed, unaffected facial skin. Let absorb fully before moisturiser; avoid irritated skin.'},
] as const;
type TreatmentReference = {role:string; name:string; source:string; instruction:string};
function referenceTreatment(p: Row): TreatmentReference | undefined {
  // Exact eye serum, a separate application area, not a competing face active.
  const identity=normalizeCare(careProductLabel(p));
  if(p.category==='skincare' && /^the ordinary caffeine(?: solution)? 5(?: pct)? egcg(?:(?: under eye| eye contour| eye| under eye care) serum)?(?: 30 ?ml)?$/.test(identity)) {
    return {role:'eye_caffeine',name:'caffeine solution 5 egcg',source:'https://theordinary.com/en-gb/caffeine-solution-5-egcg-eye-serum-100412.html',instruction:'Use one small drop per under-eye contour, only enough for a thin layer. Tap gently; avoid the lash line and direct eye contact. Apply before moisturiser.'};
  }
  if (p.category !== 'skincare' || !/\bminimalist\b/.test(normalizeCare([p.brand,p.name].map(text).join(' ')))) return undefined;
  // Azeclair is a distinct cosmetic derivative, never an assumed plain 17% azelaic acid.
  if (/^minimalist (?:azeclair 17|17 azeclair)(?: propolis)?(?: face serum| serum)?(?: 30 ?ml)?$/.test(identity)) {
    return {role:'azelaic_acid',name:'azeclair 17 propolis',source:'https://www.netmeds.com/product/minimalist-azeclair-face-serum-30-ml-lui58h-8301461',instruction:'Apply a thin layer to clean, dry, unaffected pigmentation-prone facial skin according to your bottle directions. Allow it to absorb before moisturiser. Keep away from eyes and irritated skin; no retinol or exfoliating acids tonight.'};
  }
  const name=normalizeCare(p.name).replace(/^minimalist /,'').replace(/ (?:face )?serum$/,'');
  const variant=normalizeCare(p.variant);
  const sizeOnly=/^\d+ ?(?:ml|g)$/.test(variant);
  // Exact duplicate concentration is legitimate inventory metadata, not a second formula.
  // A conflicting concentration or other formulation remains ineligible.
  const concentrationOnly=/^\d+(?: \d+)?$/.test(variant) && /%/.test(text(p.variant));
  if (!variant || sizeOnly) return referenceTreatments.find(r=>r.name===name);
  if (!concentrationOnly) return undefined;
  return referenceTreatments.find(r=> (r.name===name && name.endsWith(' '+variant)) || r.name===`${name} ${variant}`);
}
export function carePlanningCatalog(context: Row): Row[] {
  const facts = rows(context.careProductResearch);
  return rows(record(context.productInventory).products).filter(p=>careCategories.has(p.category)).map(p=>{
    const key = JSON.stringify([text(p.name),text(p.brand),text(p.variant)]);
    const fact = facts.find(f=>f.key===key && f.match==='exact' && text(f.labelSummary) && Array.isArray(f.sources) && f.sources.some((url:unknown)=>typeof url==='string'&&/^https:\/\//i.test(url)));
    const identity = [p.name,p.variant,p.subCategory].map(text).join(' ');
    const active = identity.match(/\b(retinol|vitamin c|niacinamide|salicylic acid|azelaic acid|azeclair|caffeine)\b/i)?.[0];
    const strength = identity.match(/\d+(?:\.\d+)?\s*%/)?.[0];
    // Only a cosmetic product whose named active and concentration agree with the verified label.
    // This resolves missing ingredients, not reaction history, treatment readiness or prescription status.
    const reference = referenceTreatment(p);
    const scalpePro = p.category==='haircare' && /^(?:glenmark )?scalpe ?pro(?: daily(?: use)?)?(?: anti dandruff)?(?: shampoo)?(?: \d+ ?ml)?$/.test(normalizeCare(careProductLabel(p)));
    const verifiedCosmetic = Boolean(p.category==='skincare' && active && strength && fact && normalizeCare(fact.labelSummary).includes(normalizeCare(active)) && String(fact.labelSummary).replace(/\s+/g,'').includes(strength.replace(/\s+/g,'')));
    return {...p, exactNames: aliasesFor(p), basicCare: isBasicCareProduct(p), verifiedLabel: fact ? {summary:fact.labelSummary,sources:fact.sources} : reference ? {summary:reference.instruction,sources:[reference.source]} : scalpePro ? {summary:"Daily-use anti-dandruff shampoo; use on wet scalp according to bottle directions, massage gently and rinse thoroughly. Not Scalpe Plus.",sources:["https://www.scalpecare.com/product-detail/scalpe-pro-anti-dandruff-shampoo"]} : undefined,
      eligibleForLabelDirectedRoutine: p.routineEligible === true && (isBasicCareProduct(p) || hasIngredients(p) || verifiedCosmetic || Boolean(reference) || scalpePro), verifiedCosmetic};
  });
}
export function ownedCareCandidates(inventory: Row[], domain: string, proposed: string): Row[] {
  const categories=domain.toLowerCase()==='bodycare'||domain==='bodyCare'?['personal_care']:domain==='skincare'?['skincare']:domain==='haircare'?['haircare']:[];
  const role=careRole(proposed,domain.toLowerCase());
  const normalized=normalizeCare(proposed);
  return inventory.filter(p=>categories.includes(p.category) && p.routineEligible && (
    (aliasesFor(p).some(name => (` ${normalized} `).includes(` ${name} `))) ||
    (role && role===(careRole(p.subCategory,domain.toLowerCase()) || careRole(p.name,domain.toLowerCase())))
  ));
}
export function guardCarePurchaseRecommendations<T extends {productRecommendations: Row[]}>(strategy:T, context:Row): T {
  const inventory=rows(record(context.productInventory).products);
  for(const r of strategy.productRecommendations ?? []) {
    if(r.action!=='add') continue;
    const candidates=ownedCareCandidates(inventory,text(r.domain),`${text(r.slot)} ${text(r.suggestedProductName)}`);
    if(!candidates.length) continue;
    r.action='review'; r.suggestedProductName=''; r.suggestedBrand=''; r.usageGuidance='Confirm the existing product label and tolerance before choosing a routine step.';
    r.reason=`Check the existing inventory first: ${candidates.map(p=>p.name).join(', ')}. Confirm suitability and label before considering a purchase. A matching purpose does not establish equivalent formulation.`;
  }
  return strategy;
}
// Ownership is checked against the actual untruncated inventory, not the AI's claim.
// An exact name is a conservative availability check, not a medical interaction checker.
export function guardOwnedCareSteps(plan: {days: unknown[]}, context: Row, now = new Date()) {
  const inventory=carePlanningCatalog(context);
  const normalize=normalizeCare;
  const nameMatches=(step:string,name:string)=>name.length>=3 && (` ${step} `).includes(` ${name} `);
  const names=(domain:string) => {
    const categories=domain==='bodyCare'?['personal_care','skincare']:domain==='skincare'?['skincare','personal_care']:domain==='haircare'?['haircare']:[];
    const candidates=inventory.filter(p=>categories.includes(p.category));
    const configured=domain==='skincare'?rows(context.skincareProducts):domain==='haircare'?rows(context.haircareProducts):domain==='intimateCare'?rows(context.intimateCareProducts):[];
    const unsafeConfigured=(p:Row)=>Boolean(p.expiresAt && +new Date(p.expiresAt)<=+now)||p.medicallyPrescribed===true||(p.patchTestRequired===true&&p.patchTestCompleted!==true);
    const blocked=[...candidates.filter(p=>!p.routineEligible).flatMap(aliasesFor),...configured.filter(unsafeConfigured).flatMap(aliasesFor)];
    const eligible=[...candidates.filter(p=>p.eligibleForLabelDirectedRoutine).flatMap(aliasesFor),...configured.filter(p=>!unsafeConfigured(p)).flatMap(aliasesFor)].filter(n=>n&&!blocked.includes(n));
    return {eligible,blocked};
  };
  for (const value of plan.days) {
    const day=record(value);
    for (const [domain,fields] of [['skincare',['morning','evening','other']],['haircare',['routine']],['bodyCare',['morning','evening','other']],['intimateCare',['routine']]] as const) {
      const routine=record(day[domain]); const {eligible,blocked}=names(domain);
      for (const field of fields) if (Array.isArray(routine[field])) routine[field]=routine[field].map((step:unknown)=>{
        if (typeof step!=='string') return step;
        if (/^\[BUY\]\s+/i.test(step)) {
          const candidates=ownedCareCandidates(inventory,domain,step.replace(/^\[BUY\]\s+/i,''));
          if(candidates.length) return `[REVIEW] Check existing ${candidates.map(p=>p.name).join(', ')} for this care need before purchasing. Confirm formulation and tolerance; do not substitute automatically.`;
        }
        if (!/^\[OWNED\]\s+/i.test(step)) return step;
        const body=step.replace(/^\[OWNED\]\s+/i,''); const normalized=normalize(body);
        const longestEligible = Math.max(0,...eligible.filter(n=>nameMatches(normalized,n)).map(n=>n.length));
        const longestBlocked = Math.max(0,...blocked.filter(n=>nameMatches(normalized,n)).map(n=>n.length));
        if (!longestEligible || longestBlocked >= longestEligible) return `[REVIEW] Confirm availability and suitability before use: ${body}`;
        return step;
      });
    }
  }
}

// Repair only generic ownership/label-review wrappers around a uniquely matched,
// eligible ordinary product. Never promote a clinical review or a treatment.
// Use a new canonical instruction, not the old conditional prose.
export function repairBasicCareRoutines(plan: {days: unknown[]}, context: Row): number {
  const catalog = carePlanningCatalog(context);
  let repaired = 0;
  const label = (p: Row) => {
    const name = text(p.name), brand = text(p.brand), variant = text(p.variant);
    return [brand && !normalizeCare(name).includes(normalizeCare(brand)) ? brand : '', name,
      variant && !normalizeCare(name).includes(normalizeCare(variant)) ? variant : ''].filter(Boolean).join(' ');
  };
  const roleOf = (p: Row, domain: string) => careRole([p.name,p.variant,p.subCategory].map(text).join(' '), domain);
  const mention = (body: string, name: string) => (` ${normalizeCare(body)} `).includes(` ${name} `);
  const match = (body: string, domain: string) => {
    const candidates = catalog.filter(p=>domain==='haircare' ? p.category==='haircare' : ['skincare','personal_care'].includes(p.category))
      .map(p=>({p, score:Math.max(0,...aliasesFor(p).filter(n=>mention(body,n)).map(n=>n.length))})).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
    if (!candidates.length || candidates[1]?.score===candidates[0].score) return undefined;
    const p=candidates[0].p;
    const configured = [...rows(context.skincareProducts),...rows(context.haircareProducts)];
    if (configured.some(c=>aliasesFor(c).some(n=>mention(label(p),n)) && (c.medicallyPrescribed===true || (c.patchTestRequired===true && c.patchTestCompleted!==true) || (c.expiresAt && +new Date(c.expiresAt)<=Date.now())))) return undefined;
    return p.basicCare && p.eligibleForLabelDirectedRoutine ? p : undefined;
  };
  const genericReview = /^\[REVIEW\]\s+(?:Confirm availability and suitability before use:\s*|Confirm the exact .+? variant before applying(?: it)?[^;]*;\s*)/i;
  const specificConcern = /\b(?:allerg\w*|contraindicat\w*|previous reaction|reported (?:burning|stinging|rash|reaction)|caused (?:burning|rash|irritation)|stop using|do not use|avoid using|discontinue|prescri\w*|patch.test required)\b/i;
  const advice = (role: string|undefined, domain: string, field: string) => {
    if (role==='face_cleanser' && domain==='skincare') return 'Gently cleanse facial skin with lukewarm water and pat dry; avoid irritated areas.';
    if (role==='body_cleanser' && domain==='bodyCare') return 'Gently cleanse the body with lukewarm water; do not scrub irritated areas.';
    if (role==='moisturizer' && domain==='skincare') return 'Moisturise unaffected facial skin with an even layer after cleansing.';
    if (role==='moisturizer' && domain==='bodyCare') return 'Moisturise intact, unaffected body skin after cleansing.';
    if (role==='sunscreen' && field==='morning') return `Apply to unaffected exposed ${domain==='skincare'?'facial':'body'} skin as the final morning step; follow the label for reapplication.`;
    if (role==='underarm' && domain==='bodyCare' && field==='morning') return 'Apply to clean, dry, intact underarms; do not layer with another underarm product.';
    if (role==='shampoo' && domain==='haircare') return 'Wash the scalp according to the label and rinse thoroughly.';
    if (role==='conditioner' && domain==='haircare') return 'Apply to hair lengths according to the label and rinse as directed.';
    return undefined;
  };
  for (const raw of plan.days) {
    const day=record(raw);
    for (const [domain,fields] of [['skincare',['morning','evening']],['bodyCare',['morning','evening']],['haircare',['routine']]] as const) {
      const routine=record(day[domain]);
      for (const field of fields) {
        if (!Array.isArray(routine[field])) continue;
        const steps: string[]=routine[field];
        const seen = new Set<string>();
        for (const step of steps) if (/^\[OWNED\]/i.test(step)) { const p=match(step,domain); if(p) seen.add(roleOf(p,domain)??''); }
        routine[field]=steps.flatMap(step=>{
          if(typeof step!=='string') return [step];
          if(domain==='skincare' && /^\[OWNED\]/i.test(step) && /\b(?:retinol|vitamin c|salicylic acid|azelaic acid|niacinamide serum)\b/i.test(step) && /\bif (?:already|previously|patch.tested|tolerated)\b/i.test(step)) {
            repaired++;
            return ['[REVIEW] Active treatment remains on hold until its documented tolerance is established: '+step.replace(/^\[OWNED\]\s*/i,'')];
          }
          const body=step.replace(genericReview,'');
          if(body===step || specificConcern.test(body)) return [step];
          // A recovery decision is executable; it is not an instruction to use a product.
          if(domain==='skincare' && field==='evening' && /^(?:use (?:this as )?a recovery|recovery night)/i.test(body) && !steps.some(x=>/^\[OWNED\]/i.test(x) && /retinol|salicylic|azelaic|vitamin c|niacinamide serum/i.test(x))) {
            repaired++; return ['[DO] Recovery night: do not apply facial active treatments tonight.'];
          }
          if (/^(?:keep|avoid|leave|stop|hold|skip|do not|seek|report|review)\b/i.test(body)) return [step];
          const p=match(step.split(/;\s*(?:do not layer|avoid layering|do not combine)/i)[0],domain); if(!p) return [step];
          const role=roleOf(p,domain); const instruction=advice(role,domain,field);
          if (!instruction || (domain==='haircare' && routine.washDay!==true)) return [step];
          // Explicit body-labelled products never become face products and vice versa.
          const identity=normalizeCare([p.name,p.variant,p.subCategory].map(text).join(' '));
          if ((domain==='skincare' && /\b(body|underarm)\b/.test(identity)) || (domain==='bodyCare' && /\b(face|facial)\b/.test(identity))) return [step];
          // Respect explicit avoidance of this product elsewhere in the stored day.
          const caution=[...steps,...(Array.isArray(routine.other)?routine.other:[]),text(routine.improvementFocus),...rows(context.recentOwnerUpdates).map(u=>text(u.update))].some(x=>typeof x==='string' && specificConcern.test(x) && aliasesFor(p).some(n=>mention(x,n)));
          if(caution) return [step];
          if(seen.has(role??'')) { repaired++; return []; }
          seen.add(role??''); repaired++; return [`[OWNED] ${label(p)} - ${instruction}`];
        });
        // Keep cleansing first, moisturiser before sunscreen. Do not reorder treatments
        // relative to each other; sunscreen must always be the last AM product.
        const rank=(step:string)=>{if(!/^\[OWNED\]/i.test(step))return 2;const p=match(step,domain);const role=p&&roleOf(p,domain);return role==='face_cleanser'||role==='body_cleanser'||role==='shampoo'?0:role==='sunscreen'?5:role==='moisturizer'||role==='conditioner'?3:role==='underarm'?4:1;};
        // Only reorder repaired slots, not untouched schedules.
        if(JSON.stringify(routine[field])!==JSON.stringify(steps)) routine[field].sort((a:string,b:string)=>rank(a)-rank(b));
      }
    }
  }
  return repaired;
}

// Render selected product actions with a practical amount and separate the treatment
// decision from the numbered steps. Preserve the original instructions and warnings.
// This is formatting, not an active-treatment selector or a medical dose engine.
export function formatDailyCareInstructions(plan: {days: unknown[]}, context: Row): number {
  const catalog = carePlanningCatalog(context);
  let changes = 0;
  for (const raw of plan.days) {
    const day = record(raw);
    for (const [domain, fields] of [['skincare',['morning','evening']],['bodyCare',['morning','evening']],['haircare',['routine']]] as const) {
      const routine = record(day[domain]);
      for (const field of fields) {
        if (!Array.isArray(routine[field])) continue;
        const steps: string[] = routine[field];
        const decision: string[] = [];
        const formatted = steps.flatMap(step => {
          if (typeof step !== 'string') return [step];
          const content = step.replace(/^\[DO\]\s*/i,'');
          // Only move non-application treatment decisions, not substantive hygiene actions.
          if (domain==='skincare' && /^\[DO\]/i.test(step) && /^(?:skip (?:all |treatment |facial )?(?:serums|actives|retinol|vitamin c|exfoliation)|(?:make this|use this) (?:a|as a) recovery night|recovery night:|no (?:active|treatment) serums)/i.test(content) && steps.some(x=>/^\[OWNED\]/i.test(x))) {
            decision.push(content); return [];
          }
          if (!/^\[OWNED\]\s+/i.test(step)) return [step];
          const match = step.match(/^\[OWNED\]\s+(.+?)\s+[-–—]\s+(.+)$/i);
          if (!match) return [step];
          const [, name, instructions] = match;
          const identity = normalizeCare(name);
          const p = catalog.find(p=>p.routineEligible && p.eligibleForLabelDirectedRoutine && aliasesFor(p).includes(identity));
          // Existing quantified instructions and verified label directions take precedence.
          if (!p || !p.basicCare) return [step];
          const role = careRole([p.name,p.variant,p.subCategory].map(text).join(' '), domain);
          const quantified=/\b(?:\d+(?:[.–-]\d+)?\s*(?:pumps?|drops?|ml|grams?|finger lengths?)|pea.sized|coin.sized|two finger lengths)\b/i.test(instructions);
          const generic=/\b(?:thin[ ,]+(?:even )?layer|label(?:led|.directed)? amount|small amount|even layer|enough to)\b/i.test(instructions);
          if(quantified && domain==='skincare') {
            // Clean up legacy quantified prefixes followed by contradictory generic quantities.
            const clean=instructions.replace(/(\.\s+)([a-z])/g,(_,prefix,letter)=>prefix+letter.toUpperCase()).replace(/\bwith (?:a |the )?label(?:led|.directed)? amount and /gi,'with ');
            return [clean===instructions?step:`[OWNED] ${name} - ${clean}`];
          }
          if(quantified || (domain!=='skincare'&&generic) || !['face_cleanser','moisturizer','sunscreen'].includes(role??'')&&generic)return [step];
          const amount = role==='face_cleanser' ? 'Use a small coin-sized amount; follow the label.' : role==='body_cleanser' || role==='shampoo' ? 'Use a small amount (follow the product label) on wet skin or scalp.' : role==='moisturizer' ? (domain==='skincare' ? 'Start with a pea-sized amount for the face, spread in a thin, even layer.' : 'Use a thin, even layer.') : role==='sunscreen' ? (domain==='skincare' ? 'Use approximately two finger lengths for face and ears; adjust for exposed unaffected skin and follow the label.' : 'Use a generous, even layer per the label.') : role==='underarm' ? 'Use the label-directed amount on dry skin.' : role==='conditioner' ? 'Use the label-directed amount on hair lengths.' : '';
          const concise=domain==='skincare' ? instructions.replace(/\b(?:use|apply) (?:a |the )?label(?:led|.directed)? amount (?:to |on )?/gi,'').replace(/\bwith (?:a |the )?label(?:led|.directed)? amount (?:and )?/gi,'with ').trim() : instructions;
          return [amount ? `[OWNED] ${name} - ${amount} ${concise.charAt(0).toUpperCase()+concise.slice(1)}` : step];
        });
        if (decision.length) {
          const note = `[NOTE] ${field==='morning'?'Morning':'Evening'} treatment: ${decision.join(' ')}`;
          const other = Array.isArray(routine.other) ? routine.other : [];
          routine.other = [...new Set([...other, note])];
        }
        if (JSON.stringify(formatted)!==JSON.stringify(steps)) { routine[field]=formatted; changes++; }
      }
    }
  }
  return changes;
}

// The weekly reference is a treatment policy, not a reason to invent tolerance.
// An explicit owner report persists across days; an actual reaction always wins.
// The parser accepts only affirmative, structured owner reports, never AI plan text.
const skinConcern = /\b(?:burning|stinging|peeling|irritation|redness|swelling|rash|allerg\w*|reaction)\b/i;
const skinRestriction = /\b(?:do not use|stop using|avoid using|hold|pause|discontinue|contraindicat\w*|prescri\w*|allerg\w*)\b/i;
const faceConcern = /\b(?:facial|face|cheek|forehead|chin)\b/i;
const labelForTreatment = careProductLabel;
const treatmentIdentity=(name:unknown)=>normalizeCare(name).replace(/\s+\d+ ?(?:ml|g)$/,'').replace(/^(minimalist|the ordinary|chemist at play|nivea) \1 /,'$1 ').replace(/\b(\d+(?: \d+)?) \1$/,'$1');
const exactTreatmentMatch = (p: Row, name: unknown) => aliasesFor(p).some(alias=>treatmentIdentity(alias)===treatmentIdentity(name));
const activeRole = (p: Row) => {
  const name=normalizeCare([p.name,p.variant].map(text).join(' '));
  if (/\b(?:body|underarm|cleanser|wash|sunscreen|spf|lotion)\b/.test(name)) return undefined;
  return careRole(name,'skincare');
};
function skinStatus(context: Row) {
  const persisted=record(context.latestSkinRoutineStatus);
  const reports=rows(context.recentOwnerUpdates).filter(u=>!u.domain || ['skincare','general','health'].includes(u.domain));
  const stamp=(u:Row)=>{const d=+new Date(u.effectiveAt??u.createdAt??0);return Number.isFinite(d)?d:0;};
  // The dedicated database lookup is authoritative, even if the bounded list is
  // stale or contains an older report. A newer dated report still wins.
  const candidates=[...(text(persisted.update)?[persisted]:[]),...reports].filter(u=>/^Skin routine status:/i.test(text(u.update))).sort((a,b)=>stamp(b)-stamp(a));
  const latest=candidates[0];
  const line=text(latest?.update);
  const state=line.match(/^Skin routine status:\s*face (calm|irritated)\s*;/i)?.[1]?.toLowerCase();
  const fields=Object.fromEntries(line.split(';').slice(1).map(part=>{const i=part.indexOf(':');return i<0?['','']:[part.slice(0,i).trim().toLowerCase(),part.slice(i+1).trim()];}));
  const list=(name:string)=>text(fields[name]).split(',').map(x=>x.trim()).filter(Boolean);
  const index=reports.findIndex(u=>u.update===latest?.update);
  const newerReports=reports.filter((u,i)=>!/^Skin routine status:/i.test(text(u.update)) && (!latest || (stamp(u)>0 && stamp(latest)>0 ? stamp(u)>stamp(latest) : index>=0 && i<index)));
  return {state,tolerated:list('tolerated'),paused:list('paused'),untested:list('untested'),stableWeeks:/^4\+ weeks$/i.test(text(fields.stable)),reports,newerReports,latest};
}
export function skinTreatmentReadiness(context: Row) {
  const status=skinStatus(context);
  const logs=rows(record(context.recentCareLogs).skincare);
  const facialLogs=logs.flatMap(log=>rows(log.routineItems).filter(i=>Array.isArray(i.applicationAreas)&&i.applicationAreas.includes('face')));
  // A structured facial observation or newer explicit facial reaction is distinct from a neck-only concern.
  const newerReports=status.newerReports;
  const explicitFacialConcern=(u:Row)=>faceConcern.test(text(u.update))&&skinConcern.test(text(u.update))&&!/\b(?:no|without) (?:facial )?(?:irritation|redness|burning|rash|reaction)\b/i.test(text(u.update));
  const observedHold=logs.some(log=>['redness','dryness','itching','irritation'].some(k=>['moderate','severe'].includes(text(record(log.observation)[k]))));
  const facialHold=status.state==='irritated'||observedHold||(status.state==='calm'?newerReports:status.reports).some(explicitFacialConcern)||facialLogs.some(i=>(Array.isArray(i.reactions)&&i.reactions.some((r:unknown)=>text(r)!=='none'&&Boolean(text(r)))) || Number(i.reactionSeverity)>0);
  const candidates=carePlanningCatalog(context).filter(p=>p.category==='skincare' && ['vitamin_c','niacinamide','retinol','salicylic_acid','azelaic_acid','eye_caffeine'].includes(activeRole(p)??''));
  return candidates.map(p=>{
    const role=activeRole(p)!;
    const configured=rows(context.skincareProducts).filter(c=>aliasesFor(c).some(n=>aliasesFor(p).includes(n)));
    const matching=(role==='eye_caffeine'?logs.flatMap(log=>rows(log.routineItems).filter(i=>Array.isArray(i.applicationAreas)&&i.applicationAreas.includes('eyes'))):facialLogs).filter(i=>exactTreatmentMatch(p,i.productName));
    const blocked=!p.routineEligible || facialHold || configured.some(c=>c.medicallyPrescribed===true||c.isArchived===true||c.isActive===false||(c.expiresAt&&+new Date(c.expiresAt)<=Date.now())||(c.patchTestRequired===true&&c.patchTestCompleted!==true)) || status.paused.some(n=>exactTreatmentMatch(p,n)) || status.reports.some(u=>!/^Skin routine status:/i.test(text(u.update))&&skinRestriction.test(text(u.update))&&aliasesFor(p).some(n=>(` ${normalizeCare(u.update)} `).includes(` ${n} `))) || matching.some(i=>(Array.isArray(i.reactions)&&i.reactions.some((r:unknown)=>Boolean(text(r))&&text(r)!=='none'))||Number(i.reactionSeverity)>0);
    const logged=matching.some(i=>i.status==='applied'&&Array.isArray(i.reactions)&&i.reactions.includes('none')&&!(Number(i.reactionSeverity)>0));
    const reported=status.state==='calm'&&status.tolerated.some(n=>exactTreatmentMatch(p,n));
    const explicitlyUntested=status.untested.some(n=>exactTreatmentMatch(p,n));
    let reference=referenceTreatment(p);
    // Never guess the strength of a product sold as 'azelaic acid'. An exact
    // cosmetic label (not a prescription, and not a different derivative) is required.
    const azIdentity=normalizeCare(careProductLabel(p));
    const azExact=/\bazelaic acid 10\b|\b10 azelaic acid\b|\bazeclair 17\b|\b17 azeclair\b/.test(azIdentity);
    const ownerLabel=hasIngredients(p)&&Array.isArray(p.usageInstructions)&&p.usageInstructions.some((i:unknown)=>Boolean(text(i)));
    const azEvidence=Boolean(p.verifiedCosmetic&&p.verifiedLabel)||ownerLabel;
    if(role==='azelaic_acid' && !reference && azExact && azEvidence && !/\b(?:prescription|prescribed|rx only)\b/i.test([p.verifiedLabel?.summary,...(Array.isArray(p.usageInstructions)?p.usageInstructions:[])].join(' '))) {
      reference={role,name:careProductLabel(p),source:p.verifiedLabel?.sources?.[0]??'owner-recorded product label',instruction:'Apply a thin layer to clean, dry, unaffected pigmentation-prone facial areas using the exact product label amount. Allow it to absorb, then moisturise. Avoid eyes and irritated skin; do not combine with retinol or exfoliating acids tonight.'};
    }
    return {name:labelForTreatment(p),aliases:aliasesFor(p),role,reportedTolerance:reported,blockReason:!p.routineEligible?'inventory unavailable or recorded side effect':facialHold?'current facial reaction or restriction':blocked?'product-specific restriction, reaction or required test':!p.eligibleForLabelDirectedRoutine||!reference?'exact formulation or directions missing':explicitlyUntested?'owner marked untested':logged||reported?'':'no matching prior-use report',state:blocked?'paused':(!p.eligibleForLabelDirectedRoutine||!reference)?'unverified_label':explicitlyUntested?'untested':(logged||reported)?'tolerated':'unknown',reference,configuredSchedules:configured.map(c=>record(c.schedule)),stableWeeks:status.stableWeeks,faceState:status.state};
  });
}
// Underarm care is an independent slot. Alternate an established acid roll-on
// with ordinary deodorant rather than layering them or forcing an untested acid.
function applyUnderarmRotation(day:Row,context:Row,weekday:number):number {
  const body=record(day.bodyCare);
  if(!Array.isArray(body.morning)||!Array.isArray(body.evening))return 0;
  const before=JSON.stringify(body);
  const catalog=carePlanningCatalog(context).filter(p=>['skincare','personal_care'].includes(p.category)&&careRole([p.name,p.variant,p.subCategory].map(text).join(' '),'bodycare')==='underarm');
  const status=skinStatus(context);
  const isAcid=(p:Row)=>/\b(?:chemist at play|aha|lactic acid|mandelic acid|glycolic acid)\b/i.test([p.name,p.brand,p.variant,...(Array.isArray(p.ingredients)?p.ingredients:[])].join(' '));
  const reports=status.reports;
  const logs=rows(record(context.recentCareLogs).skincare).flatMap(l=>rows(l.routineItems)).filter(i=>Array.isArray(i.applicationAreas)&&i.applicationAreas.includes('underarms'));
  const allowed=(p:Row)=>p.routineEligible&&p.eligibleForLabelDirectedRoutine&&!status.paused.some(n=>exactTreatmentMatch(p,n))&&!status.untested.some(n=>exactTreatmentMatch(p,n))&&!logs.some(i=>exactTreatmentMatch(p,i.productName)&&((Array.isArray(i.reactions)&&i.reactions.some((r:unknown)=>text(r)&&text(r)!=='none'))||Number(i.reactionSeverity)>0))&&!reports.some(u=>!/^Skin routine status:/i.test(text(u.update))&&skinRestriction.test(text(u.update))&&aliasesFor(p).some(n=>(` ${normalizeCare(u.update)} `).includes(` ${n} `)))&&!rows(context.skincareProducts).some(c=>aliasesFor(c).some(n=>aliasesFor(p).includes(n))&&(c.medicallyPrescribed===true||c.patchTestRequired===true&&c.patchTestCompleted!==true));
  const areaHold=reports.some(u=>!/^Skin routine status:/i.test(text(u.update))&&/\bunder ?arms?\b/i.test(text(u.update))&&skinConcern.test(text(u.update))&&!/\b(?:no|without) (?:underarm )?(?:irritation|rash|burning|reaction)\b/i.test(text(u.update)));
  const regular=catalog.find(p=>allowed(p)&&!isAcid(p));
  const acid=catalog.find(p=>allowed(p)&&isAcid(p)&&(status.tolerated.some(n=>exactTreatmentMatch(p,n))||logs.some(i=>exactTreatmentMatch(p,i.productName)&&i.status==='applied'&&Array.isArray(i.reactions)&&i.reactions.includes('none')&&!(Number(i.reactionSeverity)>0))));
  const chosen=!areaHold?([1,3,5].includes(weekday)?acid??regular:regular??acid):undefined;
  const isRoll=(step:string)=>/^\[OWNED\]/i.test(step)&&catalog.some(p=>aliasesFor(p).includes(normalizeCare(step.replace(/^\[OWNED\]\s*/i,'').split(/\s+[-–—]\s+/)[0])));
    // Only manage this slot when an owned underarm product is recognized.
  if(catalog.length){
    body.morning=body.morning.filter((s:string)=>!isRoll(s)); body.evening=body.evening.filter((s:string)=>!isRoll(s));
    if(chosen){const index=body.morning.findIndex((s:string)=>/\b(?:sunscreen|spf)\b/i.test(s.split(/\s+[-–—]\s+/)[0])); const step=`[OWNED] ${careProductLabel(chosen)} - Swipe a thin, even layer onto clean, completely dry, intact underarms. Let it dry before dressing; avoid freshly shaved or irritated skin. Do not layer another roll-on today.`;body.morning.splice(index<0?body.morning.length:index,0,step);}
    const other=(Array.isArray(body.other)?body.other:[]).filter((x:string)=>!x.startsWith('[NOTE] Underarm coverage:')&&!(chosen&&/^\[REVIEW\] Confirm availability and suitability before use:/i.test(x)&&aliasesFor(chosen).some(n=>(` ${normalizeCare(x)} `).includes(` ${n} `))));
    body.other=[...other,`[NOTE] Underarm coverage: ${catalog.map(p=>`${careProductLabel(p)} — ${chosen===p?'scheduled today':!allowed(p)||areaHold?'paused or unavailable':isAcid(p)&&p!==acid?'confirm prior underarm tolerance and label before use':'reserved for another day'}`).join('; ')}.`];
  }
  return JSON.stringify(body)===before?0:1;
}
// Fill the reference rotation only for a positively established, eligible cosmetic
// treatment with known directions. Do not overrule specific clinical restrictions.
// Other health modules, locked days (service-level guard) and safety notes are untouched.
export function applySkinTreatmentRotation(plan:{days:unknown[]},context:Row):number {
  const ready=skinTreatmentReadiness(context);
  const status=skinStatus(context);
  // Unknown history is not evidence of a new product. Only schedule an actual
  // small-area test when the owner explicitly marks one product untested.
  // Established products continue on their own dates while the test is separate.
  const testCandidate=status.state==='calm'?['niacinamide','vitamin_c','eye_caffeine','azelaic_acid','retinol','salicylic_acid'].map(role=>ready.find(p=>p.role===role&&p.state==='untested'&&p.reference)).find(Boolean):undefined;
  let changed=0;
  for(const raw of plan.days){
    const day=record(raw), routine=record(day.skincare);
    if(!Array.isArray(routine.morning)||!Array.isArray(routine.evening)||!/^\d{4}-\d{2}-\d{2}$/.test(text(day.dateKey)))continue;
    const before=JSON.stringify(routine);
    const weekday=new Date(`${day.dateKey}T12:00:00Z`).getUTCDay();
    let pmRole=['salicylic_acid','retinol','niacinamide','niacinamide','retinol','azelaic_acid','reset'][weekday];
    if(weekday===5 && (!status.stableWeeks||!ready.some(p=>p.role==='azelaic_acid'&&p.state==='tolerated'&&p.reference))) pmRole='niacinamide';
    const dateKey=text(day.dateKey);
    const dateFrom=(value:unknown)=>{const d=new Date(value as string);return Number.isFinite(+d)?d.toISOString().slice(0,10):'';};
    const earlier=new Date(`${dateKey}T12:00:00Z`); earlier.setUTCDate(earlier.getUTCDate()-6);const from=earlier.toISOString().slice(0,10);
    const select=(role:string)=>ready.find(p=>{
      if(p.role!==role||p.state!=='tolerated'||!p.reference)return false;
      if(p.configuredSchedules.some(s=>Array.isArray(s.daysOfWeek)&&s.daysOfWeek.length&&!s.daysOfWeek.includes(weekday)))return false;
      if(p.configuredSchedules.some(s=>Array.isArray(s.timesOfDay)&&s.timesOfDay.length&&!(role==='vitamin_c'?s.timesOfDay.includes('morning'):s.timesOfDay.some((t:string)=>['evening','night'].includes(t)))))return false;
      if(p.configuredSchedules.some(s=>(s.startDate&&dateFrom(s.startDate)>dateKey)||(s.endDate&&dateFrom(s.endDate)<dateKey)||s.frequency==='as_needed'))return false;
      const max=role==='retinol'?2:role==='salicylic_acid'||role==='azelaic_acid'?1:role==='vitamin_c'?(status.stableWeeks?7:3):role==='eye_caffeine'?7:3;
      const uses=new Set<string>();
      for(const log of rows(record(context.recentCareLogs).skincare)){
        const d=dateFrom(log.date); if(d<from||d>dateKey)continue;
        if(rows(log.routineItems).some(i=>i.status==='applied'&&p.aliases.includes(normalizeCare(i.productName))&&Array.isArray(i.applicationAreas)&&i.applicationAreas.includes('face')))uses.add(d);
      }
      for(const prior of rows(context.precedingPlanDays)){
        const d=text(prior.dateKey);if(d<from||d>=dateKey||d<text(context.today)||prior.status==='skipped')continue;
        const skin=record(prior.skincare);if([...((Array.isArray(skin.morning)?skin.morning:[]) as string[]),...((Array.isArray(skin.evening)?skin.evening:[]) as string[])].some(step=>/^\[OWNED\]/i.test(step)&&p.aliases.includes(normalizeCare(step.replace(/^\[OWNED\]\s*/i,'').split(/\s+[-–—]\s+/)[0]))))uses.add(d);
      }
      return uses.has(dateKey)||uses.size<max;
    });
    const pm=select(pmRole);
    // A conservative initial reference: Vitamin C on repair/reset mornings only.
    // No automatic escalation to daily use or stacking of new active treatments.
    const am=(status.stableWeeks||[2,3,6].includes(weekday))?select('vitamin_c'):undefined;
    const eye=ready.find(p=>p.role==='eye_caffeine'&&p.state==='tolerated'&&p.reference);
    const eyeAllowed=(slot:string)=>eye&&!eye.configuredSchedules.some(s=>(Array.isArray(s.daysOfWeek)&&s.daysOfWeek.length&&!s.daysOfWeek.includes(weekday))||(s.startDate&&dateFrom(s.startDate)>dateKey)||(s.endDate&&dateFrom(s.endDate)<dateKey)||s.frequency==='as_needed'||(Array.isArray(s.timesOfDay)&&s.timesOfDay.length&&!s.timesOfDay.includes(slot)&&!(slot==='evening'&&s.timesOfDay.includes('night'))));
    const readinessOnly=(n:string)=>/no confirmed facial tolerance|tolerance (?:is not established|has not been established|is unknown)|report whether .+previously been used|record prior tolerated use|until (?:that history|its documented tolerance) is (?:reviewed|established)|readiness is unknown|while readiness is unknown|previous test was planned|record whether .{0,100}test was actually performed|treatment tolerance is unknown|record (?:whether|the result) .{0,100}(?:test|before facial use)|hold facial .{0,100}(?:readiness|tolerance)/i.test(n) && !/\b(?:reported reaction|allerg\w*|contraindicat\w*|prescri\w*)\b/i.test(n);
    const originalNotes=[text(routine.improvementFocus),...((Array.isArray(routine.other)?routine.other:[]) as string[])].filter(n=>!readinessOnly(n)&&!n.startsWith('[NOTE] Product coverage:')&&!n.startsWith('[NOTE] Reference PM target:')&&!n.startsWith('[NOTE] Treatment rotation:'));
    const intended=ready.find(p=>p.role===pmRole);
    const referenceTarget=pmRole==='reset'?'Moisture and reset':intended?.name??({retinol:'Retinol',niacinamide:'Niacinamide',salicylic_acid:'Salicylic acid'} as Record<string,string>)[pmRole];
    const currentOther:string[]=Array.isArray(routine.other)?routine.other:[];
    routine.other=currentOther.filter(n=>!n.startsWith('[NOTE] Reference PM target:') && !n.startsWith('[NOTE] Product coverage:') && !( /^\[REVIEW\]/i.test(n)&&readinessOnly(n)&&(ready.some(p=>p.state==='tolerated'&&p.aliases.some(a=>(` ${normalizeCare(n)} `).includes(` ${a} `))) || (ready.some(p=>p.state==='tolerated') && /previous test was planned|record whether .{0,100}test was actually performed|readiness is unknown/i.test(n)))));
    const realHold=originalNotes.some(n=>/^\[REVIEW\] Evidence-based facial treatment hold:/i.test(n)) || originalNotes.some(n=>typeof n==='string'&&faceConcern.test(n)&&skinConcern.test(n)&&/\b(?:reported|current|active|persistent|worsening|severe|clinician|doctor|dermatolog\w*)\b/i.test(n)&&! /\b(?:neck|future|track|monitor|report if|tolerance is not established)\b/i.test(n));
    const isEyeStep=(step:string)=>/^\[OWNED\]/i.test(step)&&/\bcaffeine\b/i.test(step.split(/\s+[-–—]\s+/)[0]);
    const isActiveStep=(step:string)=>/^\[OWNED\]/i.test(step)&&/\b(?:vitamin c|niacinamide|retinol|salicylic acid|azelaic acid|azeclair)\b/i.test(step.split(/\s+[-–—]\s+/)[0]);
    // Remove a persisted test step before recomputing; it is never a full-face treatment.
    routine.evening=routine.evening.filter((x:string)=>!x.startsWith('[DO] Small-area tolerance test:'));
    for(const slot of ['morning','evening']){
      routine[slot]=routine[slot].filter((step:string)=>{
        if(isEyeStep(step))return false;
        if(!isActiveStep(step))return true;
        const identity=normalizeCare(step.replace(/^\[OWNED\]\s*/i,'').split(/\s+[-–—]\s+/)[0]);
        const match=ready.find(p=>p.aliases.includes(identity));
        if(!match)return false;
        if(match.state!=='tolerated'||realHold)return false;
        // A reference serum is governed by the chosen dated slot, not the model's prose.
        // Explicit existing non-reference/configured treatments remain model-led.
        return Boolean(match.reference)&&(slot==='morning'?am?.name===match.name:pm?.name===match.name);
      });
    }
    const apply=(slot:'morning'|'evening',choice:ReturnType<typeof select>)=>{
      const steps:string[]=routine[slot];
      if(!choice||!choice.reference||realHold||status.state==='irritated')return false;
      const owned=steps.filter(x=>/^\[OWNED\]/i.test(x));
      // Require cleanser + moisturiser and (AM) sunscreen already selected. Never fill over a conflicting active/clinical review.
      const cleanser=owned.find(x=>/\b(?:cleanser|face ?wash)\b/i.test(x.split(/\s+[-–—]\s+/)[0]));
      const moisturizer=owned.find(x=>/\b(?:hydro boost|moisturi[sz]er|hydrating gel|barrier cream)\b/i.test(x.split(/\s+[-–—]\s+/)[0]));
      const sunscreen=owned.find(x=>/\b(?:spf|sunscreen)\b/i.test(x.split(/\s+[-–—]\s+/)[0]));
      const notes=[...originalNotes,...steps];
      const genericToleranceReview=(x:string)=>/^\[REVIEW\] (?:Confirm availability and suitability before use:|Active treatment remains on hold until its documented tolerance is established:)/i.test(x)||readinessOnly(x);
      if(!cleanser||!moisturizer||(slot==='morning'&&!sunscreen)||notes.some(x=>/^\[REVIEW\]/i.test(x)&&normalizeCare(x).includes(normalizeCare(choice.name))&&skinRestriction.test(x)&&!genericToleranceReview(x)&&! /tolerance (?:is not established|is unknown)|confirm availability/i.test(x)))return false;
      // Do not stack with another planned active or replace an established alternative regimen.
      if(steps.some(x=>isActiveStep(x)&&!normalizeCare(x).includes(normalizeCare(choice.name))))return false;
      const step=`[OWNED] ${choice.name} - ${choice.reference.instruction}`;
      const next=steps.filter(x=>!isActiveStep(x)&&!(/^\[REVIEW\]/i.test(x)&&normalizeCare(x).includes(normalizeCare(choice.name))&&genericToleranceReview(x))&&!(/^\[DO\]/i.test(x)&&/skip|recovery night|avoid treatment|no (?:active|treatment)/i.test(x)));
      next.splice(next.indexOf(moisturizer),0,step);
      routine[slot]=next;
      return true;
    };
    const didAm=apply('morning',am),didPm=apply('evening',pm);
    // Eye care is ordered immediately after cleansing; the face serum, moisturiser
    // and sunscreen follow it. The user's eye-area tolerance must be established.
    for(const slot of ['morning','evening'] as const){
      if(!eye||!eyeAllowed(slot)||realHold||status.state==='irritated')continue;
      const steps:string[]=routine[slot]; const cleanser=steps.findIndex(x=>/^\[OWNED\]/i.test(x)&&/\b(?:cleanser|face ?wash)\b/i.test(x.split(/\s+[-–—]\s+/)[0]));
      if(cleanser>=0 && !originalNotes.some(n=>/^\[REVIEW\]/i.test(n)&&skinRestriction.test(n)&&/\b(?:caffeine|eye contour|eyes)\b/i.test(n)&&!readinessOnly(n))){
        const cleaned=steps.filter(x=>!( /^\[REVIEW\]/i.test(x)&&eye.aliases.some(a=>(` ${normalizeCare(x)} `).includes(` ${a} `))&&(readinessOnly(x)||/^\[REVIEW\] Confirm availability and suitability before use:/i.test(x))));
        const index=cleaned.findIndex(x=>/^\[OWNED\]/i.test(x)&&/\b(?:cleanser|face ?wash)\b/i.test(x.split(/\s+[-–—]\s+/)[0]));
        cleaned.splice(index+1,0,`[OWNED] ${eye.name} - ${eye.reference!.instruction}`);routine[slot]=cleaned;
      }
    }
    if(testCandidate&&!realHold){
      routine.evening.push(`[DO] Small-area tolerance test: ${testCandidate.name} — apply a tiny amount to an intact, unaffected inner forearm spot (about coin-sized), not the face or neck. Follow the bottle frequency; repeat the same test for 7–10 days and record the result. Stop and wash off if a reaction develops.`);
    }
    if(didAm||didPm){
      // Remove obsolete generic no-treatment wording, not clinical safety notices.
      const stale=(n:string)=>/tolerance (?:is not established|has not been established|is unknown)|no (?:active|treatment) serums|skip treatment serums|recovery rather than|barrier (?:recovery|repair) night|recovery night|readiness is unknown|repair, not retinol|hold facial|skip facial serums/i.test(n)&&! /^\[REVIEW\]/i.test(n);
      routine.other=(Array.isArray(routine.other)?routine.other:[]).filter((n:string)=>!stale(n)&&!n.startsWith('[NOTE] Treatment rotation:'));
      if(stale(text(routine.improvementFocus)))routine.improvementFocus='Follow the dated treatment rotation on unaffected facial skin. Record the product applied and any reaction; keep the neck concern separate.';
      routine.other.push(`[NOTE] Treatment rotation: ${didAm?`AM ${am!.name}; `:''}${didPm?`PM ${pm!.name}`:pmRole==='reset'?'PM intentional recovery':`PM ${referenceTarget} not scheduled (${intended?.blockReason || 'frequency, schedule or current safety restriction'}); follow the recovery steps`}. Based on recorded product-specific tolerance; no automatic escalation.`);
    }else{
      const note=testCandidate&&!realHold?`Introduction phase: test ${testCandidate.name} on a small area only. No full-face use until you record a completed reaction-free test and suitability is established.`:pmRole==='reset'?'Saturday moisture/reset is intentional.':intended?.state==='paused'?'Treatment is paused because a safety restriction or reaction is recorded.':intended?.state==='unverified_label'?`Planned ${pmRole.replace(/_/g,' ')} night: the exact formulation of ${intended.name} is not verified; do not assume its concentration.`:intended?.state==='unknown'||intended?.state==='untested'?`Planned ${pmRole.replace(/_/g,' ')} night: ${intended.name} has no confirmed facial tolerance. Record prior tolerated use once. Mark a genuinely new product untested to plan its introduction.`:intended?'Treatment retained from saved routine; review current constraints.':`Planned ${pmRole.replace(/_/g,' ')} night: no eligible exact product and directions are recorded.`;
      const old=Array.isArray(routine.other)?routine.other:[];
      routine.other=[...old.filter((n:string)=>!n.startsWith('[NOTE] Treatment rotation:')),'[NOTE] Treatment rotation: '+note];
    }
    routine.other=[...(Array.isArray(routine.other)?routine.other:[]),`[NOTE] Reference PM target: ${referenceTarget} — ${didPm?'scheduled':pmRole==='reset'?'scheduled reset':'not yet scheduled; follow the actual routine above'}.`];
    const coverage=ready.map(p=>`${p.name} — ${[...routine.morning,...routine.evening].some((x:string)=>/^\[OWNED\]/i.test(x)&&p.aliases.includes(normalizeCare(x.replace(/^\[OWNED\]\s*/i,'').split(/\s+[-–—]\s+/)[0])))?'scheduled today':p.state==='tolerated'?(realHold||status.state==='irritated'?'held for current safety concern':p.role==='azelaic_acid'&&!status.stableWeeks?'await stable treatment phase':'reserved for another day or frequency limit'):p.state==='unverified_label'?'exact label/directions needed':p.state==='paused'?'paused for safety':'prior use not confirmed'}`);
    if(!ready.some(p=>p.role==='eye_caffeine'))coverage.push('The Ordinary Caffeine 5% + EGCG — not found in saved facial inventory; add the exact owned eye product in Products if available');
    routine.other.push(`[NOTE] Product coverage: ${coverage.join('; ')}.`);
    const bodyChanged=applyUnderarmRotation(day,context,weekday);
    if(JSON.stringify(routine)!==before||bodyChanged)changed++;
  }
  return changed;
}


// The verified daily-use Scalpe Pro label is not the Scalpe Plus formulation.
// This is a conservative wash-day selection, not a diagnosis or drug regimen.
export function applyHairTreatmentRotation(plan:{days:unknown[]}, context:Row):number {
  const catalog=carePlanningCatalog(context);
  const all=catalog.filter(p=>p.category==='haircare');
  const anti=all.find(p=>p.eligibleForLabelDirectedRoutine && p.verifiedLabel?.sources?.includes('https://www.scalpecare.com/product-detail/scalpe-pro-anti-dandruff-shampoo'));
  const regular=all.find(p=>p.eligibleForLabelDirectedRoutine && careRole(p.subCategory || p.name,'haircare')==='shampoo' && /sebamed/i.test(careProductLabel(p)));
  // Explicit schedules, clinician treatments, documented restrictions or reactions take precedence.
  if(!anti || !regular || rows(context.haircareProducts).some(p=>p.medicallyPrescribed || p.schedule?.daysOfWeek?.length || p.schedule?.frequency && p.schedule.frequency!=='daily')) return 0;
  const guidance=JSON.stringify([record(context.baseline).hair,record(context.baseline).constraints,rows(context.uploadedHealthReportEvidence).map(r=>record(r.analysis).professionalInstructions),rows(context.recentOwnerUpdates).filter(x=>x.domain==='haircare')]);
  if(/(?:avoid|stop|pause|allerg\w*|reaction|irritat\w*|prescrib\w*|clinician|dermatolog\w*).{0,70}(?:scalp|scalpe|shampoo)|(?:scalp|scalpe|shampoo).{0,70}(?:avoid|stop|pause|allerg\w*|reaction|irritat\w*)/i.test(guidance)) return 0;
  let changed=0;
  for(const raw of plan.days){
    const day=record(raw), hair=record(day.haircare), date=text(day.dateKey);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Array.isArray(hair.routine))continue;
    if([...hair.routine,text(hair.improvementFocus)].some((x:string)=>/scalp|scalpe|shampoo/i.test(x)&&(/(^\[REVIEW\].*(?:reaction|allerg|irritat|doctor|clinician|prescri|broken|inflam|avoid|stop|pause))|(?:avoid|stop|pause|withhold|hold).{0,45}(?:shampoo|scalpe)|(?:scalp|skin).{0,25}(?:broken|inflamed)/i.test(x))))continue;
    const weekday=new Date(`${date}T12:00:00Z`).getUTCDay();
    const target=[1,4].includes(weekday); // conservative reference wash slots, not mandatory treatment
    if(!target&&!hair.washDay)continue;
    const choice=target?anti:regular;
    const before=JSON.stringify(hair);
    const isShampoo=(step:string)=>/^\[(OWNED|REVIEW)\]/i.test(step)&&(/shampoo/i.test(step.split(/\s+[-–—]\s+/)[0]) || all.some(p=>p.exactNames.some((a:string)=>(` ${normalizeCare(step.split(/\s+[-–—]\s+/)[0])} `).includes(` ${a} `)) && ['shampoo','dandruff_shampoo'].includes(careRole(p.subCategory||p.name,'haircare')??'')));
    hair.routine=hair.routine.filter((x:string)=>!isShampoo(x)&&!(/^\[DO\]/i.test(x)&&/no wash|do not wash|skip (?:the )?wash|non.wash/i.test(x)));
    hair.routine.unshift(`[OWNED] ${careProductLabel(choice)} - Wet the scalp and hair, lather a small label-directed amount gently on the scalp, then rinse thoroughly. Follow the bottle directions and avoid eyes and irritated or broken skin.`);
    hair.washDay=true;
    hair.improvementFocus=`${target?'Scalp-care wash':'Regular wash'}: ${careProductLabel(choice)}. Use one shampoo today; monitor scalp comfort and flaking. Persistent or worsening symptoms warrant professional assessment.`;
    if(before!==JSON.stringify(hair))changed++;
  }
  return changed;
}

export function hasVisibleAbsGoal(context:Row):boolean {
  return rows(context.goals).some(g=>g.isActive!==false&&g.status==='active'&&/\b(?:six[ -]?pack|6[ -]?pack|visible abs|defined abs|abdominal definition|defined abdomen|abs)\b/i.test([g.title,g.targetValue,g.successCriteria].map(text).join(' ')));
}
export function isDirectCoreExercise(name:unknown):boolean {
  return /\b(?:dead bug|bird dog|plank|crunch|pallof|ab wheel|hollow hold|leg raise|knee raise|wood chop|woodchop|side bridge|abdominal|core brace)\b/i.test(text(name));
}
// Request a correction when a normal lifting day is the first reasonable core
// opportunity, not on recovery days, trainer programs or restricted exercise.
export function goalSpecificTrainingIssues(plan:{days:unknown[]}, context:Row, prior:unknown[]):string[] {
  if(!hasVisibleAbsGoal(context)||record(record(context.baseline).gym).planningMode==='trainer_program')return [];
  const history=rows(prior);
  const out:string[]=[];
  for(const raw of plan.days){
    const day=record(raw), training=record(day.training), exercises=rows(training.exercises);
    const date=text(day.dateKey);
    if(!date||!exercises.length||!['moderate','hard'].includes(text(training.intensity))||day.recoveryMode==='recover'||/\b(?:no|omit|skip|withhold) (?:direct )?(?:core|abs|abdominal)(?: work| training| exercise[s]?)?\b.{0,80}\b(?:pain|injury|restriction|rehab|clinician|trainer|recovery)\b/i.test(text(training.deloadNote)))continue;
    if(exercises.some(e=>isDirectCoreExercise(e.name))) { history.push(day);continue; }
    const previous=history.filter(d=>text(d.dateKey)<date&&(+new Date(date)-+new Date(d.dateKey))<=6*86400000);
    const coreDays=new Set(previous.filter(d=>rows(record(d.training).exercises).some(e=>isDirectCoreExercise(e.name))).map(d=>text(d.dateKey)));
    const recentlyScheduled=[...coreDays].some(d=>(+new Date(date)-+new Date(d))<=86400000);
    if(coreDays.size<2&&!recentlyScheduled) out.push(`${date}: gym visible-abs goal needs a named direct core exercise with sets/reps/rest on a suitable lifting day, or an explicit documented safety/recovery reason in the deload note.`);
    history.push(day);
  }
  return out;
}
