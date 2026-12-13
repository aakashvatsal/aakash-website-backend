import { adaptiveContextHash, buildAdaptiveRequests, compactPlanningContext, guardOwnedCareSteps, guardCarePurchaseRecommendations, hasGymGoal, inventoryForPlanning, shouldRefreshAdaptiveDay } from './health-adaptive-care';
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
  it('asks about unknown ingredients and reported reactions', () => {
    const r=buildAdaptiveRequests({...setup,products:{products:[{...owned,ingredients:[]},{...owned,_id:'two',sideEffectsObserved:['irritation']}]}},{},now);
    expect(r.some(x=>x.key==='adaptive:ingredients:one')).toBe(true);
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
