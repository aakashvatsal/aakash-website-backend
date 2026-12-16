import { applyHairTreatmentRotation, goalSpecificTrainingIssues, applySkinTreatmentRotation, skinTreatmentReadiness, adaptiveContextHash, buildAdaptiveRequests, compactPlanningContext, formatDailyCareInstructions, carePlanningCatalog, guardOwnedCareSteps, repairBasicCareRoutines, guardCarePurchaseRecommendations, hasGymGoal, inventoryForPlanning, shouldRefreshAdaptiveDay } from './health-adaptive-care';
const now = new Date('2026-12-13T00:00:00Z');
const owned = { _id: 'one', name: 'Gentle Face Cleanser', category: 'skincare', status: 'in_use', ingredients: ['known label ingredient'] };
const setup = { baseline: { onboardingCompleted: true }, goals: [], photos: [], sourceReports: [], products: { products: [] } };
describe('adaptive health care', () => {
  it('asks for a gym objective and existing reports without forcing photo uploads or new tests', () => {
    const r = buildAdaptiveRequests(setup, {}, now);
    expect(r.map(x=>x.key)).toEqual(expect.arrayContaining(['adaptive:gym_goal','adaptive:existing_reports']));
    expect(r.some(x=>x.key.includes('_photo'))).toBe(false);
    expect(r.find(x=>x.key==='adaptive:existing_reports')?.action).toContain('No new test');
  });
  it('requests only relevant optional photos and stops asking for existing recent evidence', () => {
    const data={...setup, goals:[{category:'gym',status:'active',targetValue:'Strength'},{category:'skincare',status:'active',targetValue:'Comfort'}],photos:[{category:'body',takenAt:now}],sourceReports:[{reportDate:now}]};
    const r=buildAdaptiveRequests(data,{},now);
    expect(hasGymGoal(data.goals)).toBe(true);
    expect(r.map(x=>x.key)).toEqual(['adaptive:skin_photo:baseline']);
  });
  it('never asks for intimate photographs', () => {
    expect(buildAdaptiveRequests({...setup,goals:[{category:'intimate_care',status:'active',targetValue:'care'}]}, {}, now).some(x=>x.key.includes('photo'))).toBe(false);
  });
  it('excludes non-health products, expired, ordered, empty and reaction-flagged products from eligibility', () => {
    const products=inventoryForPlanning({products:[owned,{...owned,_id:'two',expiresAt:'2026-12-12'},{...owned,_id:'three',status:'ordered'},{...owned,_id:'four',sideEffectsObserved:['irritation']},{...owned,_id:'five',usage:{initialQuantity:10,remainingQuantity:0}},{...owned,category:'electronics'}]},now);
    expect(products).toHaveLength(5);
    expect(products.map(p=>p.routineEligible)).toEqual([true,false,false,false,false]);
  });
  it('asks about unknown treatment ingredients and reported reactions, not ordinary cleanser ingredients', () => {
    const r=buildAdaptiveRequests({...setup,products:{products:[{...owned,ingredients:[]},{...owned,_id:'two',sideEffectsObserved:['irritation']},{...owned,_id:'active',name:'Retinol 0.3%',ingredients:[]}]}},{},now);
    expect(r.some(x=>x.key==='adaptive:ingredients:one')).toBe(false);
    expect(r.some(x=>x.key==='adaptive:ingredients:active')).toBe(true);
    expect(r.some(x=>x.key.startsWith('adaptive:reaction:two'))).toBe(true);
  });
  it('does not suggest buying an already owned exact product',()=>{
    const r=buildAdaptiveRequests({...setup,products:{products:[owned]},strategy:{productRecommendations:[{action:'add',domain:'skincare',suggestedProductName:owned.name}]}},{},now);
    expect(r.some(x=>x.key.startsWith('adaptive:care:'))).toBe(false);
  });
  it('only refreshes future planned unlocked days with a changed fingerprint',()=>{
    const day={dateKey:'2026-12-14',status:'planned',lockedByOwner:false,adaptiveContextHash:'old'};
    expect(shouldRefreshAdaptiveDay(day,'2026-12-13','new')).toBe(true);
    expect(shouldRefreshAdaptiveDay(day,'2026-12-13','old')).toBe(false);
    expect(shouldRefreshAdaptiveDay(day,'2026-12-14','new')).toBe(false);
    expect(shouldRefreshAdaptiveDay({...day,lockedByOwner:true},'2026-12-13','new')).toBe(false);
    expect(shouldRefreshAdaptiveDay({...day,status:'completed'},'2026-12-13','new')).toBe(false);
  });
  it('changes the refresh fingerprint when goals, products or evidence change but not when daily noise changes', () => {
    const context={baseline:{onboardingCompleted:true,updatedAt:now},productInventory:{products:[owned]},today:'2026-12-13',recentHealth:{score:50}};
    expect(adaptiveContextHash(context)).toBe(adaptiveContextHash({...context,today:'2026-12-14',recentHealth:{score:90},baseline:{...context.baseline,updatedAt:new Date()}}));
    expect(adaptiveContextHash(context)).not.toBe(adaptiveContextHash({...context,goals:[{targetValue:'Strength'}]}));
    expect(adaptiveContextHash(context)).not.toBe(adaptiveContextHash({...context,productInventory:{products:[]}}));
    expect(adaptiveContextHash(context)).not.toBe(adaptiveContextHash({...context,uploadedHealthReportEvidence:[{summary:'report'}]}));
  });
  it('keeps context valid and retains priority sections when old history is huge', () => {
    const result=compactPlanningContext({baseline:{constraints:{medications:'owner recorded'}},goals:[{targetValue:'Strength'}],productInventory:{products:[owned]},uploadedHealthReportEvidence:[{summary:'report'}],recentHealth:Array.from({length:500},()=>({notes:'x'.repeat(1000)}))},55000);
    expect(result.length).toBeLessThanOrEqual(55000);
    const parsed=JSON.parse(result);
    expect(parsed.productInventory.products[0].name).toBe(owned.name);
    expect(parsed.baseline.constraints.medications).toBe('owner recorded');
    expect(parsed.uploadedHealthReportEvidence[0].summary).toBe('report');
    expect(parsed.contextLimitations.shortenedSections).toContain('recentHealth');
  });
  it('changes hallucinated or unavailable owned steps into review-only steps', () => {
    const day={skincare:{morning:['[OWNED] Gentle Face Cleanser - wash','[OWNED] Unknown product','[BUY] sunscreen'],evening:['[OWNED] Expired Face Serum']}};
    const inventory=inventoryForPlanning({products:[owned,{...owned,_id:'two',name:'Expired Face Serum',status:'expired'}]},now);
    guardOwnedCareSteps({days:[day]},{productInventory:{products:inventory},skincareProducts:[{name:'Expired Face Serum'}]});
    expect(day.skincare.morning[0]).toMatch(/^\[OWNED\]/);
    expect(day.skincare.morning[1]).toMatch(/^\[REVIEW\]/);
    expect(day.skincare.morning[2]).toMatch(/^\[BUY\]/);
    expect(day.skincare.evening[0]).toMatch(/^\[REVIEW\]/);
  });
});


describe('inventory-first care safeguards',()=>{
  const inventory = inventoryForPlanning({products:[
    {...owned,name:'CeraVe Face Wash',subCategory:'face cleanser',ingredients:[]},
    {...owned,name:'Bioderma Body Wash',category:'personal_care',subCategory:'body cleanser'},
    {...owned,name:'WishCare Body Sunscreen SPF 50',category:'personal_care',subCategory:'body sunscreen'},
    {...owned,name:'Sebamed Shampoo',category:'haircare',subCategory:'regular shampoo'},
    {...owned,name:'Archived Retinol',subCategory:'retinol',isArchived:true},
  ]},now);
  const context={productInventory:{products:inventory}};
  it('turns redundant purchases into review without inventing substitutions',()=>{
    const day={skincare:{morning:['[BUY] Cetaphil Gentle Skin Cleanser','[BUY] Apply SPF 50 sunscreen'],evening:['[OWNED] Archived Retinol']},bodyCare:{morning:['[BUY] Dove body wash','[BUY] Nivea SPF 50 sunscreen']},haircare:{routine:['[BUY] Medicated dandruff shampoo','[BUY] Regular shampoo']}};
    guardOwnedCareSteps({days:[day]},context,now);
    expect(day.skincare.morning[0]).toContain('[REVIEW] Check existing CeraVe Face Wash');
    expect(day.skincare.morning[1]).toMatch(/^\[BUY\]/); // body sunscreen does not substitute for face product
    expect(day.skincare.evening[0]).toMatch(/^\[REVIEW\]/);
    expect(day.bodyCare.morning.every(s=>s.startsWith('[REVIEW]'))).toBe(true);
    expect(day.haircare.routine[0]).toMatch(/^\[BUY\]/); // ordinary shampoo is not a medicated treatment
    expect(day.haircare.routine[1]).toContain('Sebamed Shampoo');
  });
  it('suppresses strategy purchase recommendations only when a same-role candidate exists',()=>{
    const strategy={productRecommendations:[{domain:'skincare',action:'add',slot:'face cleanser',suggestedProductName:'Cetaphil Gentle Skin Cleanser',suggestedBrand:'Cetaphil',reason:'Buy'},{domain:'skincare',action:'add',slot:'retinol',suggestedProductName:'Retinol',reason:'Buy'}]};
    guardCarePurchaseRecommendations(strategy,context);
    expect(strategy.productRecommendations[0]).toMatchObject({action:'review',suggestedProductName:''});
    expect(strategy.productRecommendations[1].action).toBe('add');
  });
  it('requests optional photos in the relevant care tab even if goal text is absent',()=>{
    const data={...setup,sourceReports:[{reportDate:now}],products:{products:[owned,{...owned,category:'haircare'}]}};
    const req=buildAdaptiveRequests(data,{},now);
    expect(req.find(x=>x.key==='adaptive:skin_photo:baseline')?.evidence.path).toBe('/admin/health/skincare');
    expect(req.find(x=>x.key==='adaptive:hair_photo:baseline')?.evidence.path).toBe('/admin/health/haircare');
    expect(req.some(x=>x.key.startsWith('adaptive:body_photo'))).toBe(false);
  });
});


describe('real owned basic care products without INCI lists', () => {
  const products = [
    ['CeraVe Face Wash','skincare'], ['Neutrogena Hydro Boost Gel','skincare'],
    ['Minimalist Light Fluid SPF 50','skincare'], ['Bioderma Body Wash','personal_care'],
    ['Minimalist Niacinamide Body Lotion','personal_care'], ['WishCare Body Sunscreen SPF 50','personal_care'],
    ['Chemist at Play Underarm Roll-on','personal_care'], ['Sebamed Shampoo','haircare'],
    ['Minimalist Retinol 0.3%','skincare'], ['Scalp Pro Shampoo','haircare'],
  ].map(([name,category],i)=>({name,category,status:'in_use',_id:String(i),ingredients:[]}));
  const context = {productInventory:{products:inventoryForPlanning({products},now)}};
  it('keeps basic care executable, recognizes exact treatment labels, and requires treatment readiness',()=>{
    const catalog = carePlanningCatalog(context);
    expect(catalog.map(p=>p.eligibleForLabelDirectedRoutine)).toEqual([true,true,true,true,true,true,true,true,true,false]);
    const day = {dateKey:'2026-12-14',skincare:{morning:products.slice(0,3).map(p=>`[OWNED] ${p.name} - follow label on unaffected skin`),evening:['[OWNED] Minimalist Retinol 0.3% - apply']},bodyCare:{morning:products.slice(3,7).map(p=>`[OWNED] ${p.name} - use as directed`)},haircare:{routine:['[OWNED] Sebamed Shampoo - wash','[OWNED] Scalp Pro Shampoo - wash']}};
    guardOwnedCareSteps({days:[day]},context,now);
    expect([...day.skincare.morning,...day.bodyCare.morning,day.haircare.routine[0]].every(step=>step.startsWith('[OWNED]'))).toBe(true);
    expect(day.skincare.evening[0]).toMatch(/^\[OWNED\]/);
    applySkinTreatmentRotation({days:[day]},context);
    expect(day.skincare.evening).toHaveLength(0);
    expect(day.haircare.routine[1]).toMatch(/^\[REVIEW\]/);
  });
  it('still rejects expired/reaction-flagged basic care and accepts a saved separate brand and product name',()=>{
    const list = [{...products[0],status:'expired'},{...products[1],sideEffectsObserved:['burning']},{name:'Face Wash',brand:'Example',category:'skincare',status:'in_use',ingredients:[]}];
    const day={skincare:{morning:['[OWNED] CeraVe Face Wash - wash','[OWNED] Neutrogena Hydro Boost Gel - apply','[OWNED] Example Face Wash - wash']}};
    guardOwnedCareSteps({days:[day]},{productInventory:{products:inventoryForPlanning({products:list},now)}},now);
    // A less-specific alias overlapping an unavailable product must not bypass the block.
    expect(day.skincare.morning.map(s=>s.split(']')[0])).toEqual(['[REVIEW','[REVIEW','[OWNED']);
  });
});

describe('repair of persisted generic care reviews', () => {
  const list = [
    ['CeraVe Face Wash','skincare'], ['Neutrogena Hydro Boost Gel','skincare'], ['Minimalist Light Fluid SPF 50','skincare'],
    ['Bioderma Body Wash','skincare'], ['Minimalist Niacinamide Body Lotion','skincare'], ['WishCare Body Sunscreen SPF 50','personal_care'],
    ['Chemist at Play Underarm Roll-on','personal_care'], ['Nivea Men Deep Impact Underarm','personal_care'], ['Minimalist Retinol 0.3%','skincare'],
  ].map(([name,category])=>({name,category,status:'in_use',ingredients:[]}));
  const context={productInventory:{products:inventoryForPlanning({products:list},now)}};
  const review=(s:string)=>`[REVIEW] Confirm availability and suitability before use: ${s}`;
  it('repairs the saved review-only routine, not the underlying workout or diet',()=>{
    const day={training:{title:'Keep'},skincare:{morning:[review('Apply Neutrogena Hydro Boost Gel over the face'),review('Apply Minimalist Light Fluid SPF 50 generously'),review('Use CeraVe Face Wash only if oily or sweaty')],evening:[review('Cleanse with CeraVe Face Wash'),review('Use a recovery night with no retinol'),review('Apply Neutrogena Hydro Boost Gel')],other:['[REVIEW] Seek clinical assessment of the neck lesion.']},bodyCare:{morning:[review('Bathe with Bioderma Body Wash'),review('Apply Minimalist Niacinamide Body Lotion'),review('Apply WishCare Body Sunscreen SPF 50'),review('Apply Chemist at Play Underarm Roll-on; do not layer with Nivea Men Deep Impact Underarm')],evening:[review('Apply Minimalist Niacinamide Body Lotion')]}};
    expect(repairBasicCareRoutines({days:[day]},context)).toBe(11);
    expect(day.skincare.morning.map(x=>x.split(' - ')[0])).toEqual(['[OWNED] CeraVe Face Wash','[OWNED] Neutrogena Hydro Boost Gel','[OWNED] Minimalist Light Fluid SPF 50']);
    expect(day.skincare.evening[1]).toContain('[DO] Recovery night');
    expect(day.bodyCare.morning.join(' ')).toContain('[OWNED] Chemist at Play Underarm Roll-on');
    expect(day.bodyCare.morning.join(' ')).not.toContain('[OWNED] Nivea');
    expect(day.skincare.other[0]).toMatch(/^\[REVIEW\]/);
    expect(day.training.title).toBe('Keep');
    expect(repairBasicCareRoutines({days:[day]},context)).toBe(0);
  });
  it('does not turn unsafe, unavailable, clinical or unknown reviews into actions',()=>{
    const day={skincare:{morning:[review('Apply CeraVe Face Wash'),review('Apply Neutrogena Hydro Boost Gel'),review('Apply Minimalist Retinol 0.3%'),review('Apply Unknown Face Wash'),'[REVIEW] Seek clinical assessment.'],evening:[]}};
    const inventory=inventoryForPlanning({products:list.map(p=>p.name==='CeraVe Face Wash'?{...p,status:'expired'}:p.name==='Neutrogena Hydro Boost Gel'?{...p,sideEffectsObserved:['burning']}:p)},now);
    expect(repairBasicCareRoutines({days:[day]},{productInventory:{products:inventory}})).toBe(0);
    expect(day.skincare.morning.every(x=>x.startsWith('[REVIEW]'))).toBe(true);
  });
  it('respects explicit owner avoidance and keeps body sunscreen out of the face routine',()=>{
    const day={skincare:{morning:[review('Apply CeraVe Face Wash'),review('Apply WishCare Body Sunscreen SPF 50')],evening:[]}};
    expect(repairBasicCareRoutines({days:[day]},{...context,recentOwnerUpdates:[{update:'Do not use CeraVe Face Wash'}]})).toBe(0);
  });
});


describe('concrete care routine presentation',()=>{
  it('adds application amounts and moves no-treatment decisions out of product steps without introducing actives',()=>{
    const inventory=inventoryForPlanning({products:[{...owned,name:'Neutrogena Hydro Boost Gel',ingredients:[]},{...owned,name:'CeraVe Face Wash',ingredients:[]}]},now);
    const day={skincare:{morning:['[OWNED] CeraVe Face Wash - gently cleanse the face.','[DO] Skip treatment serums this morning.','[OWNED] Neutrogena Hydro Boost Gel - moisturise the face.'],evening:[],other:[] as string[]}};
    const context={productInventory:{products:inventory}};
    expect(formatDailyCareInstructions({days:[day]},context)).toBe(1);
    expect(day.skincare.morning).toHaveLength(2);
    expect(day.skincare.morning[1]).toContain('thin, even layer');
    expect(day.skincare.other[0]).toContain('[NOTE] Morning treatment: Skip treatment serums');
    expect(formatDailyCareInstructions({days:[day]},context)).toBe(0);
  });
});


describe('verified active labels',()=>{
  it('uses exact label evidence to resolve missing ingredients without overriding a reaction',()=>{
    const product={...owned,name:'Example Vitamin C 10%',brand:'Example',ingredients:[]};
    const fact={key:JSON.stringify([product.name,product.brand,'']),match:'exact',labelSummary:'Vitamin C 10% serum. Manufacturer directions.',sources:['https://example.com/official-label']};
    const ctx={productInventory:{products:inventoryForPlanning({products:[product]},now)},careProductResearch:[fact]};
    expect(carePlanningCatalog(ctx)[0].eligibleForLabelDirectedRoutine).toBe(true);
    expect(carePlanningCatalog({...ctx,careProductResearch:[{...fact,match:'ambiguous'}]})[0].eligibleForLabelDirectedRoutine).toBe(false);
    expect(carePlanningCatalog({...ctx,productInventory:{products:inventoryForPlanning({products:[{...product,sideEffectsObserved:['burning']}]},now)}})[0].eligibleForLabelDirectedRoutine).toBe(false);
  });
});


describe('day-specific treatment readiness and PDF rotation',()=>{
  const products=['CeraVe Face Wash','Neutrogena Hydro Boost Gel','Minimalist Light Fluid SPF 50','Minimalist Vitamin C 10%','Minimalist Retinol 0.3%','Minimalist Niacinamide 10%','Minimalist Salicylic Acid 2%'].map(name=>({...owned,name,ingredients:[]}));
  const inventory=inventoryForPlanning({products},now);
  const baseline={productInventory:{products:inventory},today:'2026-12-14'};
  const tolerated='Skin routine status: face calm; tolerated: Minimalist Vitamin C 10%, Minimalist Retinol 0.3%, Minimalist Niacinamide 10%, Minimalist Salicylic Acid 2%; untested: ; paused: ; stable: 4+ weeks';
  const ctx={...baseline,recentOwnerUpdates:[{domain:'skincare',update:tolerated}]};
  const day=(dateKey:string)=>({dateKey,skincare:{morning:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise','[OWNED] Minimalist Light Fluid SPF 50 - sunscreen'],evening:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise'],improvementFocus:'Recovery rather than exfoliation: tolerance is not established.',other:[] as string[]}});
  it('fills distinct Monday, Tuesday, Thursday, Saturday and Sunday treatments, preserving order',()=>{
    const days=['2026-12-14','2026-12-15','2026-12-17','2026-12-19','2026-12-20'].map(day);
    expect(applySkinTreatmentRotation({days},ctx)).toBe(5);
    expect(days[0].skincare.evening[1]).toContain('Retinol 0.3%');
    expect(days[1].skincare.evening[1]).toContain('Niacinamide 10%');
    expect(days[2].skincare.evening[1]).toContain('Retinol 0.3%');
    expect(days[3].skincare.evening).toHaveLength(2);
    expect(days[4].skincare.evening[1]).toContain('Salicylic Acid 2%');
    expect(days[1].skincare.morning[1]).toContain('Vitamin C 10%');
    expect(days[1].skincare.morning[3]).toContain('SPF 50');
    expect(applySkinTreatmentRotation({days},ctx)).toBe(0);
  });
  it('never equates ownership or a planned/skipped application with actual tolerance',()=>{
    const d=day('2026-12-14');
    applySkinTreatmentRotation({days:[d]},{...baseline,recentCareLogs:{skincare:[{routineItems:[{productName:'Minimalist Retinol 0.3%',applicationAreas:['face'],status:'skipped',reactions:['none']}]}]}});
    expect(d.skincare.evening.filter(x=>x.startsWith('[OWNED]'))).toHaveLength(2);
    expect(d.skincare.evening.join(' ')).not.toContain('Small-area tolerance test');
    expect(d.skincare.other.join(' ')).toContain('Reference PM target:');
  });
  it('accepts a recorded facial applied log with explicit no-reaction outcome',()=>{
    const d=day('2026-12-14');
    applySkinTreatmentRotation({days:[d]},{...baseline,recentCareLogs:{skincare:[{routineItems:[{productName:'Minimalist Retinol 0.3%',applicationAreas:['face'],status:'applied',reactions:['none']}]}]}});
    expect(d.skincare.evening[1]).toContain('Retinol 0.3%');
  });
  it('a reaction or unavailable product overrides previous tolerance and removes a saved active',()=>{
    const d=day('2026-12-14');applySkinTreatmentRotation({days:[d]},ctx);
    const unavailable=inventoryForPlanning({products:products.map(p=>p.name.includes('Retinol')?{...p,sideEffectsObserved:['burning']}:p)},now);
    applySkinTreatmentRotation({days:[d]},{...ctx,productInventory:{products:unavailable}});
    expect(d.skincare.evening).toHaveLength(2);
    const e=day('2026-12-14');applySkinTreatmentRotation({days:[e]},{...ctx,recentCareLogs:{skincare:[{routineItems:[{productName:'Minimalist Retinol 0.3%',applicationAreas:['face'],status:'applied',reactions:['burning']}]}]}});
    expect(e.skincare.evening).toHaveLength(2);
  });
  it('separates an explicitly untested serum from actual face treatment',()=>{
    const d=day('2026-12-15');const newCtx={...baseline,recentOwnerUpdates:[{domain:'skincare',update:'Skin routine status: face calm; tolerated: ; untested: Minimalist Niacinamide 10%; paused: ; stable: '}]};
    applySkinTreatmentRotation({days:[d]},newCtx);
    expect(d.skincare.evening.filter(x=>x.startsWith('[OWNED]'))).toHaveLength(2);
    expect(d.skincare.evening[2]).toContain('Small-area tolerance test');
    expect(applySkinTreatmentRotation({days:[d]},newCtx)).toBe(0);
  });
  it('does not schedule ambiguous strengths or treat a neck-only update as facial intolerance',()=>{
    const d=day('2026-12-20');const unknown=inventoryForPlanning({products:[...products.filter(p=>!p.name.includes('Salicylic')), {...owned,name:'Minimalist Salicylic Acid',ingredients:[]}]},now);
    applySkinTreatmentRotation({days:[d]},{...ctx,productInventory:{products:unknown}});
    expect(d.skincare.evening).toHaveLength(2);
    const e=day('2026-12-14');applySkinTreatmentRotation({days:[e]},{...ctx,recentOwnerUpdates:[{domain:'skincare',update:'Neck rash still improving.'},...ctx.recentOwnerUpdates]});
    expect(e.skincare.evening[1]).toContain('Retinol 0.3%');
  });
  it('counts actual applications and future reservations in a rolling frequency cap, not past planned-only dates',()=>{
    const d=day('2026-12-17');
    const actual={...ctx,today:'2026-12-17',recentCareLogs:{skincare:['2026-12-12','2026-12-14'].map(date=>({date,routineItems:[{productName:'Minimalist Retinol 0.3%',applicationAreas:['face'],status:'applied',reactions:['none']}]}))}};
    applySkinTreatmentRotation({days:[d]},actual);
    expect(d.skincare.evening).toHaveLength(2);
    const e=day('2026-12-17');const prior=['2026-12-12','2026-12-14'].map(date=>({...day(date),status:'planned'}));
    for(const x of prior)x.skincare.evening.splice(1,0,'[OWNED] Minimalist Retinol 0.3% - thin layer');
    applySkinTreatmentRotation({days:[e]},{...ctx,today:'2026-12-17',precedingPlanDays:prior});
    expect(e.skincare.evening[1]).toContain('Retinol 0.3%');
  });
  it('accepts duplicated strength metadata and old expanded history aliases without duplicating the name',()=>{
    const d=day('2026-12-16');
    const duplicate=inventoryForPlanning({products:products.map(p=>p.name.includes('Niacinamide')?{...p,variant:'10%'}:p)},now);
    const history=tolerated.replace('Minimalist Niacinamide 10%,','Minimalist Niacinamide 10% 10%,');
    const context={...ctx,productInventory:{products:duplicate},recentOwnerUpdates:[{domain:'skincare',update:history}]};
    expect(skinTreatmentReadiness(context).find(p=>p.role==='niacinamide')?.state).toBe('tolerated');
    applySkinTreatmentRotation({days:[d]},context);
    expect(d.skincare.evening[1]).toContain('Minimalist Niacinamide 10% - Apply 2–3 drops');
    expect(d.skincare.evening.join(' ')).not.toContain('10% 10%');
  });
  it('accepts the exact strength in a separate field but refuses a conflicting strength',()=>{
    const inv=(name:string,variant:string)=>inventoryForPlanning({products:[{...owned,name,variant,ingredients:[]}]},now);
    expect(skinTreatmentReadiness({...ctx,productInventory:{products:inv('Minimalist Niacinamide','10%')}})[0].state).toBe('tolerated');
    expect(skinTreatmentReadiness({...ctx,productInventory:{products:inv('Minimalist Niacinamide 10%','5%')}})[0].reference).toBeUndefined();
  });
  it('replaces a stale generic readiness review after actual tolerance is recorded but keeps the clinical warning',()=>{
    const d=day('2026-12-16');
    d.skincare.other=['[REVIEW] For the next treatment-readiness step, report whether Minimalist Niacinamide 10% has previously been used on the face without irritation; do not start facial serum until that history is reviewed.','[REVIEW] Seek assessment if the neck rash persists.'];
    applySkinTreatmentRotation({days:[d]},ctx);
    expect(d.skincare.evening[1]).toContain('Niacinamide 10%');
    expect(d.skincare.other.join(' ')).not.toContain('report whether');
    expect(d.skincare.other.join(' ')).toContain('Seek assessment');
    expect(applySkinTreatmentRotation({days:[d]},ctx)).toBe(0);
  });
  it('shows distinct intended PM targets without inventing a new-product test when history is unknown',()=>{
    const dates=['2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20','2026-12-21','2026-12-22'];
    const days=dates.map(day);applySkinTreatmentRotation({days},{...baseline,today:dates[0]});
    expect(days[0].skincare.other.join(' ')).toContain('Reference PM target: Minimalist Niacinamide 10%');
    expect(days[1].skincare.other.join(' ')).toContain('Reference PM target: Minimalist Retinol 0.3%');
    expect(days[4].skincare.other.join(' ')).toContain('Reference PM target: Minimalist Salicylic Acid 2%');
    for(const d of days){expect(d.skincare.evening.filter(x=>x.startsWith('[OWNED]'))).toHaveLength(2);expect(d.skincare.evening.join(' ')).not.toContain('Small-area tolerance test');}
  });
  it('recreates all seven intended evening slots after truthful history is present, with prior saved dates counted',()=>{
    const dates=['2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20','2026-12-21','2026-12-22'];
    const precedingPlanDays:ReturnType<typeof day>[]=[];
    const expected=['Niacinamide 10%','Retinol 0.3%','Niacinamide 10%',null,'Salicylic Acid 2%','Retinol 0.3%','Niacinamide 10%'];
    dates.forEach((date,i)=>{const d=day(date);applySkinTreatmentRotation({days:[d]},{...ctx,today:dates[0],precedingPlanDays});if(expected[i])expect(d.skincare.evening[1]).toContain(expected[i]);else expect(d.skincare.evening).toHaveLength(2);precedingPlanDays.push(d);});
  });
  it('replaces vague facial basic amounts with explicit practical guidance and remains idempotent',()=>{
    const d=day('2026-12-14');d.skincare.morning=['[OWNED] CeraVe Face Wash - use a label amount to cleanse.','[OWNED] Neutrogena Hydro Boost Gel - apply a thin layer.','[OWNED] Minimalist Light Fluid SPF 50 - apply a generous even layer.'];
    formatDailyCareInstructions({days:[d]},ctx);
    expect(d.skincare.morning[0]).toContain('coin-sized');expect(d.skincare.morning[1]).toContain('pea-sized');expect(d.skincare.morning[2]).toContain('two finger lengths');
    expect(formatDailyCareInstructions({days:[d]},ctx)).toBe(0);
  });

});

describe('complete face, eye and underarm routine',()=>{
  const names=['CeraVe Face Wash','Neutrogena Hydro Boost Gel','Minimalist Light Fluid SPF 50','The Ordinary Caffeine 5% + EGCG','Minimalist Vitamin C 10%','Minimalist Niacinamide 10%','Minimalist Retinol 0.3%','Minimalist Salicylic Acid 2%','Minimalist Azelaic Acid 10%'];
  const products=[...names.map(name=>({...owned,name,ingredients:[],...(name.includes('Azelaic')?{ingredients:['Azelaic Acid 10%'],usageInstructions:['Apply a thin layer to affected facial areas once daily at night.']}: {})})),...['Bioderma Body Wash','Minimalist Niacinamide Body Lotion','WishCare Body Sunscreen SPF 50','Chemist at Play Underarm Roll-on','Nivea Men Deep Impact Underarm'].map(name=>({...owned,name,category:'personal_care',ingredients:[]}))];
  const inventory=inventoryForPlanning({products},now);
  const report=`Skin routine status: face calm; tolerated: ${[...names.slice(3),'Chemist at Play Underarm Roll-on','Nivea Men Deep Impact Underarm'].join(', ')}; untested: ; paused: ; stable: 4+ weeks`;
  const ctx={today:'2026-12-16',productInventory:{products:inventory},recentOwnerUpdates:[{domain:'skincare',update:report}]};
  const makeDay=(dateKey:string)=>({dateKey,skincare:{morning:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise','[OWNED] Minimalist Light Fluid SPF 50 - sunscreen'],evening:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise'],improvementFocus:'Follow routine.',other:[] as string[]},bodyCare:{morning:['[OWNED] Bioderma Body Wash - cleanse','[OWNED] Minimalist Niacinamide Body Lotion - moisturise','[OWNED] Nivea Men Deep Impact Underarm - apply','[OWNED] WishCare Body Sunscreen SPF 50 - sunscreen'],evening:['[OWNED] Bioderma Body Wash - cleanse','[OWNED] Minimalist Niacinamide Body Lotion - moisturise'],other:[] as string[],improvementFocus:'Gentle body care.'}});
  it('schedules the complete seven-day rotation with eye care, vitamin C and both roll-ons; Friday progresses to the verified azelaic label',()=>{
    const dates=['2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20','2026-12-21','2026-12-22'];
    const precedingPlanDays:ReturnType<typeof makeDay>[]=[];
    const pm=['Niacinamide 10%','Retinol 0.3%','Azelaic Acid 10%',null,'Salicylic Acid 2%','Retinol 0.3%','Niacinamide 10%'];
    const roll=['Chemist at Play','Nivea','Chemist at Play','Nivea','Nivea','Chemist at Play','Nivea'];
    dates.forEach((date,i)=>{
      const day=makeDay(date);const context={...ctx,precedingPlanDays};
      expect(applySkinTreatmentRotation({days:[day]},context)).toBe(1);
      expect(day.skincare.morning.map(x=>x.split(' - ')[0])).toEqual(names.slice(0,1).concat(names[3],names[4],names[1],names[2]).map(x=>`[OWNED] ${x}`));
      expect(day.skincare.evening[1]).toContain('Caffeine 5% + EGCG');
      if(pm[i])expect(day.skincare.evening[2]).toContain(pm[i]);else expect(day.skincare.evening).toHaveLength(3);
      expect(day.skincare.evening.at(-1)).toContain('Hydro Boost');
      const allBody=[...day.bodyCare.morning,...day.bodyCare.evening];
      expect(allBody.filter(x=>/\b(?:Chemist at Play|Nivea)\b/.test(x))).toHaveLength(1);
      expect(day.bodyCare.morning[2]).toContain(roll[i]);
      expect(day.skincare.other.join(' ')).toContain('Product coverage:');
      expect(applySkinTreatmentRotation({days:[day]},context)).toBe(0);
      precedingPlanDays.push(day);
    });
  });
  it('holds ambiguous azelaic formulation while keeping the rest of the established routine',()=>{
    const day=makeDay('2026-12-18');const altered=inventoryForPlanning({products:products.map(p=>p.name.includes('Azelaic')?{...p,name:'Minimalist Azelaic Acid',ingredients:[],usageInstructions:[]}:p)},now);
    applySkinTreatmentRotation({days:[day]},{...ctx,productInventory:{products:altered}});
    expect(day.skincare.evening[2]).toContain('Niacinamide 10%');expect(day.skincare.other.join(' ')).toContain('exact label/directions needed');
  });
  it('does not promote an untested eye serum or acid roll-on or ignore a recorded eye reaction',()=>{
    const day=makeDay('2026-12-16');const noHistory={...ctx,recentOwnerUpdates:[]};
    applySkinTreatmentRotation({days:[day]},noHistory);
    expect([...day.skincare.morning,...day.skincare.evening].join(' ')).not.toContain('[OWNED] The Ordinary');
    expect(day.bodyCare.morning.join(' ')).toContain('Nivea');expect(day.bodyCare.morning.join(' ')).not.toContain('[OWNED] Chemist at Play');
    const reaction=makeDay('2026-12-16');applySkinTreatmentRotation({days:[reaction]},{...ctx,recentCareLogs:{skincare:[{routineItems:[{productName:'The Ordinary Caffeine 5% + EGCG',applicationAreas:['eyes'],status:'applied',reactions:['burning'],reactionSeverity:2}]}]}});
    expect(reaction.skincare.morning.join(' ')).not.toContain('[OWNED] The Ordinary');expect(reaction.skincare.evening.join(' ')).toContain('Niacinamide 10%');
  });
  it('accepts actual eye-area and underarm application evidence without forcing a face-use confirmation',()=>{
    const d=makeDay('2026-12-16');const actual={...ctx,recentOwnerUpdates:[],recentCareLogs:{skincare:[{date:'2026-12-15',routineItems:[{productName:'The Ordinary Caffeine 5% + EGCG',applicationAreas:['eyes'],status:'applied',reactions:['none']},{productName:'Chemist at Play Underarm Roll-on',applicationAreas:['underarms'],status:'applied',reactions:['none']}]}]}};
    applySkinTreatmentRotation({days:[d]},actual);expect(d.skincare.morning[1]).toContain('Caffeine');expect(d.bodyCare.morning[2]).toContain('Chemist at Play');
  });
});


describe('evidence coaching and owned scalp products',()=>{
  const hair = (name:string,subCategory:string, extra:any={})=>({name,category:'haircare',status:'in_use',subCategory,routineEligible:true,...extra});
  const products=[hair('Scalpe Pro','anti dandruff shampoo'),hair('Sebamed Shampoo','regular shampoo')];
  const makeDay=(dateKey:string)=>({dateKey,haircare:{washDay:true,routine:['[OWNED] Sebamed Shampoo - wash scalp'],improvementFocus:'Regular wash'}});
  it('uses both shampoos on separate suitable wash days without requiring an ingredient list for verified Scalpe Pro',()=>{
    const plan={days:[makeDay('2026-12-17'),makeDay('2026-12-18')]};
    applyHairTreatmentRotation(plan,{productInventory:{products}});
    expect(plan.days[0].haircare.routine[0]).toContain('Scalpe Pro');
    expect(plan.days[0].haircare.routine.join(' ')).not.toContain('Sebamed');
    expect(plan.days[1].haircare.routine[0]).toContain('Sebamed');
  });
  it('does not substitute Scalpe Plus, a reaction-flagged product, or override configured timing',()=>{
    for(const ctx of [{productInventory:{products:[hair('Scalpe Plus','anti dandruff shampoo'),products[1]]}},{productInventory:{products:[{...products[0],routineEligible:false},products[1]]}},{productInventory:{products},haircareProducts:[{name:'Scalpe Pro',schedule:{frequency:'weekly',daysOfWeek:[2]}}]}]) {
      const plan={days:[makeDay('2026-12-17')]}; expect(applyHairTreatmentRotation(plan,ctx)).toBe(0);expect(plan.days[0].haircare.routine[0]).toContain('Sebamed');
    }
  });
  it('requests direct core work for a suitable lifting day but not a recovery day or trainer program',()=>{
    const context={goals:[{status:'active',targetValue:'Six pack abs'}]};
    const day={dateKey:'2026-12-17',recoveryMode:'maintain',training:{intensity:'moderate',exercises:[{name:'Dumbbell press'}],deloadNote:'Reduce load if recovery drops'}};
    expect(goalSpecificTrainingIssues({days:[day]},context,[])).toHaveLength(1);
    expect(goalSpecificTrainingIssues({days:[{...day,training:{...day.training,exercises:[{name:'Dead bug'}]}}]},context,[])).toHaveLength(0);
    expect(goalSpecificTrainingIssues({days:[{...day,recoveryMode:'recover'}]},context,[])).toHaveLength(0);
    expect(goalSpecificTrainingIssues({days:[day]},{...context,baseline:{gym:{planningMode:'trainer_program'}}},[])).toHaveLength(0);
  });
  it('does not require consecutive core sessions',()=>{
    const day={dateKey:'2026-12-17',recoveryMode:'maintain',training:{intensity:'moderate',exercises:[{name:'Dumbbell press'}]}};
    expect(goalSpecificTrainingIssues({days:[day]},{goals:[{status:'active',title:'6 pack'}]},[{dateKey:'2026-12-16',training:{exercises:[{name:'Side plank'}]}}])).toHaveLength(0);
  });
  it('flags evidence requests for reminder tasks and distinguishes failed analysis from absent uploads',()=>{
    const r=buildAdaptiveRequests({...setup,goals:[{category:'gym',status:'active',targetValue:'Six pack'}],photos:[{_id:'photo1',category:'body',takenAt:now,analyzedAt:null}],sourceReports:[{_id:'report1',reportDate:now,analyzedAt:null}]},{},now);
    expect(r.some(x=>x.key==='adaptive:analysis_pending:photo:photo1')).toBe(true);
    expect(r.some(x=>x.key==='adaptive:analysis_pending:report:report1')).toBe(true);
    expect(buildAdaptiveRequests(setup,{},now).find(x=>x.key==='adaptive:existing_reports')?.priority).toBe('important');
  });
});

it('notifies for documented due and overdue report follow-ups, not invented retests',()=>{
 const sourceReports=[{_id:'r',reportDate:now,analysis:{followUpTests:[{testName:'Documented follow-up',source:'report_explicit',status:'scheduled',dueAt:'2026-12-12'},{testName:'Unknown date',source:'report_explicit',status:'needs_confirmation'},{testName:'Invented',source:'ai_inference',status:'scheduled',dueAt:'2026-12-12'}]}}];
 const req=buildAdaptiveRequests({...setup,sourceReports},{},now).filter(r=>r.key.startsWith('adaptive:lab_followup'));
 expect(req).toHaveLength(1); expect(req[0].title).toContain('Documented follow-up');
});

describe('production-shaped saved tolerance report and stale routines',()=>{
  const report='Skin routine status: face calm; tolerated: Nivea Men Deep Impact Underarm, Chemist at Play Underarm Roll-on, Minimalist Azelaic Acid, Minimalist Salicylic Acid, Minimalist Niacinamide 10%, Minimalist Retinol 0.3%, Minimalist Vitamin C 10%; untested: ; paused: ; stable: 4+ weeks';
  const products=['CeraVe Face Wash','Neutrogena Hydro Boost Gel','Minimalist Light Fluid SPF 50','Minimalist Niacinamide 10%','Minimalist Retinol 0.3%','Minimalist Vitamin C 10%','Minimalist Salicylic Acid','Minimalist Azelaic Acid'].map(name=>({...owned,name,ingredients:[]}));
  const context={today:'2026-12-16',productInventory:{products:inventoryForPlanning({products},now)},latestSkinRoutineStatus:{domain:'skincare',update:report,effectiveAt:'2026-12-16T09:36:00Z'},recentOwnerUpdates:[{domain:'skincare',update:'Skin routine status: face calm; tolerated: ; untested: Minimalist Niacinamide 10%; paused: ; stable: ',effectiveAt:'2026-12-16T08:00:00Z'}]};
  const oldDay=(dateKey:string)=>({dateKey,skincare:{morning:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise','[OWNED] Minimalist Light Fluid SPF 50 - sunscreen'],evening:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise','[DO] Small-area tolerance test: Minimalist Niacinamide 10%'],improvementFocus:'Thursday PM focus: repair, not retinol. Hold facial niacinamide, vitamin C and retinol while readiness is unknown; hold unverified acids. No comparable analyzed photos were supplied.',other:['[REVIEW] The previous test was planned, not confirmed. Record whether this test was done and its result before facial use; do not infer tolerance.','[REVIEW] Seek assessment if the neck rash persists, spreads or worsens.']}});
  it('uses the exact owner report even when a bounded context contains older untested history',()=>{
    const d=oldDay('2026-12-17');
    const readiness=skinTreatmentReadiness(context);
    expect(readiness.find(x=>x.role==='retinol')).toMatchObject({state:'tolerated',reportedTolerance:true});
    expect(readiness.find(x=>x.role==='niacinamide')).toMatchObject({state:'tolerated',reportedTolerance:true});
    expect(readiness.find(x=>x.role==='salicylic_acid')).toMatchObject({state:'unverified_label',reportedTolerance:true});
    applySkinTreatmentRotation({days:[d]},context);
    expect(d.skincare.morning[1]).toContain('Vitamin C 10%');
    expect(d.skincare.evening[1]).toContain('Retinol 0.3%');
    expect(d.skincare.improvementFocus).not.toContain('readiness is unknown');
    expect(d.skincare.other.join(' ')).not.toContain('previous test was planned');
    expect(d.skincare.other.join(' ')).toContain('neck rash');
    expect(d.skincare.evening.join(' ')).not.toContain('Small-area tolerance test');
  });
  it('prioritizes the newest real facial adverse report over confirmed older history',()=>{
    const d=oldDay('2026-12-17');
    applySkinTreatmentRotation({days:[d]},{...context,recentOwnerUpdates:[{domain:'skincare',update:'Current facial burning after retinol.',effectiveAt:'2026-12-16T10:00:00Z'}]});
    expect(d.skincare.evening.join(' ')).not.toContain('[OWNED] Minimalist Retinol');
  });
  it('does not remove an already recorded application from its own date during regeneration',()=>{
    const d=oldDay('2026-12-16');
    applySkinTreatmentRotation({days:[d]},{...context,recentCareLogs:{skincare:[{date:'2026-12-16',routineItems:[{status:'applied',productName:'Minimalist Vitamin C 10%',applicationAreas:['face'],reactions:['none']}]}]}});
    expect(d.skincare.morning[1]).toContain('Vitamin C 10%');
  });
});

 it('removes the exact stale niacinamide-test review from Sunday while explaining an unidentified salicylic label',()=>{
  const names=['CeraVe Face Wash','Neutrogena Hydro Boost Gel','Minimalist Light Fluid SPF 50','Minimalist Vitamin C 10%','Minimalist Niacinamide 10%','Minimalist Salicylic Acid'];
  const context={today:'2026-12-16',productInventory:{products:inventoryForPlanning({products:names.map(name=>({...owned,name,ingredients:[]}))},now)},latestSkinRoutineStatus:{domain:'skincare',update:'Skin routine status: face calm; tolerated: Minimalist Vitamin C 10%, Minimalist Niacinamide 10%, Minimalist Salicylic Acid; untested: ; paused: ; stable: 4+ weeks'}};
  const d={dateKey:'2026-12-20',skincare:{morning:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise','[OWNED] Minimalist Light Fluid SPF 50 - sunscreen'],evening:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise'],improvementFocus:'Follow routine.',other:['[REVIEW] Record whether the niacinamide test was actually performed and any reaction before considering facial use; earlier planned tests do not establish completion.','[REVIEW] Seek assessment if the neck rash persists.']}};
  applySkinTreatmentRotation({days:[d]},context);
  expect(d.skincare.other.join(' ')).not.toContain('niacinamide test was actually performed');
  expect(d.skincare.other.join(' ')).toContain('exact formulation or directions missing');
  expect(d.skincare.other.join(' ')).toContain('neck rash');
  expect(d.skincare.morning[1]).toContain('Vitamin C');
  expect(d.skincare.evening.join(' ')).not.toContain('[OWNED] Minimalist Salicylic Acid');
 });

describe('exact eye and acid product labels in the existing rotation',()=>{
 const make=(dateKey:string)=>({dateKey,skincare:{morning:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise','[OWNED] Minimalist Light Fluid SPF 50 - sunscreen'],evening:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise'],improvementFocus:'Follow routine.',other:[] as string[]}});
 const names=['The Ordinary Caffeine Solution 5% + EGCG Under Eye Serum','Minimalist Salicylic Acid 2%','Minimalist Azeclair 17% + Propolis','Minimalist Niacinamide 10%'];
 const inventory=inventoryForPlanning({products:names.map(name=>({...owned,name,ingredients:[]}))},now);
 const ctx={today:'2026-12-16',productInventory:{products:inventory},latestSkinRoutineStatus:{domain:'skincare',update:`Skin routine status: face calm; tolerated: ${names.join(', ')}; untested: ; paused: ; stable: 4+ weeks`}};
 it('schedules the exact eye serum before face treatment, Azeclair Friday and salicylic Sunday without AI research',()=>{
  const friday=make('2026-12-18'),sunday=make('2026-12-20');
  applySkinTreatmentRotation({days:[friday,sunday]},ctx);
  for(const d of [friday,sunday]){
   expect(d.skincare.morning[1]).toContain('Caffeine Solution 5% + EGCG');
   expect(d.skincare.evening[1]).toContain('Caffeine Solution 5% + EGCG');
   expect(d.skincare.evening.at(-1)).toContain('Hydro Boost');
  }
  expect(friday.skincare.evening[2]).toContain('Azeclair 17% + Propolis');
  expect(sunday.skincare.evening[2]).toContain('Salicylic Acid 2%');
 });
 it('does not conflate Azeclair with plain azelaic acid or transfer unknown eye tolerance',()=>{
  const d=make('2026-12-18');
  const changed={...ctx,productInventory:{products:inventoryForPlanning({products:[{...owned,name:'Minimalist Azelaic Acid 17%',ingredients:[]},{...owned,name:names[0],ingredients:[]}]},now)},latestSkinRoutineStatus:{domain:'skincare',update:'Skin routine status: face calm; tolerated: Minimalist Azelaic Acid 17%; untested: ; paused: ; stable: 4+ weeks'}};
  applySkinTreatmentRotation({days:[d]},changed);
  expect(d.skincare.evening.join(' ')).not.toContain('[OWNED] Minimalist Azelaic Acid');
  expect(d.skincare.morning.join(' ')).not.toContain('[OWNED] The Ordinary');
 });
});
