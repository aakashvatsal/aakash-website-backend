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
  const fields = ['baseline','goals','governance','productInventory','configuredSupplements','skincareProducts','haircareProducts','intimateCareProducts','uploadedHealthReportEvidence','recentPhotoAnalyses','recentOwnerUpdates'];
  return createHash('sha256').update(JSON.stringify(stable({ revision: 'owned-care-routines-v5', ...Object.fromEntries(fields.map(k => [k,context[k]])) }))).digest('hex');
}
// Allocate space before serializing. Never cut an arbitrary JSON string mid-token.
// Preserve the clinical/owner and inventory sections ahead of historical detail.
export function compactPlanningContext(context: Row, maxChars: number): string {
  const priorities: Array<[string,number]> = [
    ['today',100],['baseline',4500],['goals',2600],['governance',1400],['productInventory',10000],['careProductResearch',3500],['configuredSupplements',2400],['skincareProducts',2500],['haircareProducts',2000],['intimateCareProducts',1000],['uploadedHealthReportEvidence',3500],['recentOwnerUpdates',3000],['recentCareLogs',6000],['recentPlanExecution',6500],['recentHealth',2700],['recentDiet',1200],['recentMeditation',400],['recentPhotoAnalyses',1200],['latestHealthReports',900],['recentProgressReviews',600],['healthIntelligence',1000],['productPurchaseSignals',300],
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
  if (!reports.length) add('existing_reports','diet','Do you have recent medical or lab reports?','Existing reports can improve food and nutrient suggestions and help identify questions for your clinician.','Upload existing reports if available. No new test is required by this request.','/admin/health/plan');
  else {
    const latest=reports[0]; const age=(+now-+new Date(latest.reportDate))/86400000;
    if (Number.isFinite(age) && age >= (settings.reportFreshnessDays || 180)) add(`report_refresh:${key([latest._id,latest.reportDate])}`,'diet','Any newer medical reports?','The most recently uploaded report is older than your evidence review interval.','If you already have newer results, upload them; this is not a recommendation to order tests.','/admin/health/plan');
  }
  const inventory = inventoryForPlanning(setup.products,now);
  const usesCare = (category: string) => inventory.some(p => p.category === category && p.availability === 'owned');
  for (const [category,domain,days,relevant] of [
    ['body','gym',settings.bodyPhotoRefreshDays || 30,matches(['body','body_composition','weight','gym','fitness','strength'])],
    ['skin','skincare',settings.skinPhotoRefreshDays || 28,matches(['skin','skincare']) || Boolean(text(record(baseline.skin).goals)) || usesCare('skincare')],
    ['hair','haircare',settings.hairPhotoRefreshDays || 30,matches(['hair','haircare']) || Boolean(text(record(baseline.hair).goals)) || usesCare('haircare')],
  ] as const) {
    if (!relevant) continue;
    const photo=rows(setup.photos).find(p=>p.category===category); const age=photo?(+now-+new Date(photo.takenAt))/86400000:Infinity;
    if (age>=days) add(`${category}_photo:${photo?key([photo._id,photo.takenAt]):'baseline'}`,domain,`Optional ${category} progress photo`, 'A comparable private photo can help assess visible changes for your existing goal. It is not necessary for a diagnosis or a routine.', 'If comfortable, upload a non-intimate photo with similar lighting/angle; otherwise dismiss.',`/admin/health/${domain}`);
  }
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
    add(`nutrient:${key([r.action,r.category,name])}`,'supplements',`Review nutrient suggestion: ${name}`,text(r.reason)||'Review this suggestion with your existing diet and medical evidence.','Check the strategy; do not start, stop or change a dose automatically. Discuss medically significant changes with a clinician.','/admin/health/plan');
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
  ['niacinamide', /\bniacinamide\b/i], ['salicylic_acid', /\bsalicylic acid\b/i], ['azelaic_acid', /\bazelaic acid\b/i],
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
const aliasesFor = (p: Row): string[] => [...new Set([
  normalizeCare(p.name),
  normalizeCare([p.brand,p.name].filter(Boolean).join(' ')),
  normalizeCare([p.name,p.variant].filter(Boolean).join(' ')),
  normalizeCare([p.brand,p.name,p.variant].filter(Boolean).join(' ')),
].filter(n=>n.length>=3))];
export function carePlanningCatalog(context: Row): Row[] {
  const facts = rows(context.careProductResearch);
  return rows(record(context.productInventory).products).filter(p=>careCategories.has(p.category)).map(p=>{
    const key = JSON.stringify([text(p.name),text(p.brand),text(p.variant)]);
    const fact = facts.find(f=>f.key===key && f.match==='exact' && text(f.labelSummary) && Array.isArray(f.sources) && f.sources.some((url:unknown)=>typeof url==='string'&&/^https:\/\//i.test(url)));
    const identity = [p.name,p.variant,p.subCategory].map(text).join(' ');
    const active = identity.match(/\b(retinol|vitamin c|niacinamide|salicylic acid|azelaic acid|caffeine)\b/i)?.[0];
    const strength = identity.match(/\d+(?:\.\d+)?\s*%/)?.[0];
    // Only a cosmetic product whose named active and concentration agree with the verified label.
    // This resolves missing ingredients, not reaction history, treatment readiness or prescription status.
    const verifiedCosmetic = Boolean(p.category==='skincare' && active && strength && fact && normalizeCare(fact.labelSummary).includes(normalizeCare(active)) && String(fact.labelSummary).replace(/\s+/g,'').includes(strength.replace(/\s+/g,'')));
    return {...p, exactNames: aliasesFor(p), basicCare: isBasicCareProduct(p), verifiedLabel: fact ? {summary:fact.labelSummary,sources:fact.sources} : undefined,
      eligibleForLabelDirectedRoutine: p.routineEligible === true && (isBasicCareProduct(p) || hasIngredients(p) || verifiedCosmetic)};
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
          if (!p || !p.basicCare || /\b(?:\d+(?:[.–-]\d+)?\s*(?:pumps?|drops?|ml|grams?|seconds?|minutes?|finger lengths?)|pea.sized|coin.sized|thin[ ,]+(?:even )?layer|label(?:led|.directed)? amount|small amount|thin[ ,]+(?:even )?layer|even layer|enough to)\b/i.test(instructions)) return [step];
          const role = careRole([p.name,p.variant,p.subCategory].map(text).join(' '), domain);
          const amount = role==='face_cleanser' ? 'Use a small coin-sized amount; follow the label.' : role==='body_cleanser' || role==='shampoo' ? 'Use a small amount (follow the product label) on wet skin or scalp.' : role==='moisturizer' ? (domain==='skincare' ? 'Start with a pea-sized amount for the face, spread in a thin, even layer.' : 'Use a thin, even layer.') : role==='sunscreen' ? (domain==='skincare' ? 'Use approximately two finger lengths for face and ears; adjust for exposed unaffected skin and follow the label.' : 'Use a generous, even layer per the label.') : role==='underarm' ? 'Use the label-directed amount on dry skin.' : role==='conditioner' ? 'Use the label-directed amount on hair lengths.' : '';
          return [amount ? `[OWNED] ${name} - ${amount} ${instructions}` : step];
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
