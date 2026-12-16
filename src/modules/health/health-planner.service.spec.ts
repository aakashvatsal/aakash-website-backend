import { ConflictException } from '@nestjs/common';
import {
  HEALTH_PLAN_SCHEMA,
  HEALTH_STRATEGY_SCHEMA,
  HealthPlannerService,
  isCurrentHealthPlanDayShape,
  scopedHealthPatch,
  healthRegenerationFields,
} from './health-planner.service';
import {
  HEALTH_PHOTO_ANALYSIS_SCHEMA,
  HEALTH_SOURCE_REPORT_ANALYSIS_SCHEMA,
} from './health-vision.service';

function assertStrictObjectSchemas(schema: unknown) {
  if (!schema || typeof schema !== 'object') return;

  const record = schema as Record<string, unknown>;
  if (record.type === 'object') {
    const properties =
      record.properties && typeof record.properties === 'object'
        ? (record.properties as Record<string, unknown>)
        : {};
    const required = Array.isArray(record.required)
      ? new Set(
          record.required.filter(
            (value): value is string => typeof value === 'string',
          ),
        )
      : new Set<string>();

    expect(record.additionalProperties).toBe(false);
    expect([...Object.keys(properties)].sort()).toEqual([...required].sort());
  }

  for (const [key, child] of Object.entries(record)) {
    if (key === 'required' || key === 'enum') continue;
    if (Array.isArray(child)) {
      child.forEach((item) => assertStrictObjectSchemas(item));
      continue;
    }
    assertStrictObjectSchemas(child);
  }
}

describe('Health OS v2 structured output schemas', () => {
  it('keeps every rolling-plan strict object property in required', () => {
    assertStrictObjectSchemas(HEALTH_PLAN_SCHEMA);
  });

  it('keeps every strategy strict object property in required', () => {
    assertStrictObjectSchemas(HEALTH_STRATEGY_SCHEMA);
  });

  it('keeps every photo-analysis strict object property in required', () => {
    assertStrictObjectSchemas(HEALTH_PHOTO_ANALYSIS_SCHEMA);
  });

  it('keeps every source-report-analysis strict object property in required', () => {
    assertStrictObjectSchemas(HEALTH_SOURCE_REPORT_ANALYSIS_SCHEMA);
  });

  it('requires at least one exact food item in every meal', () => {
    const root = HEALTH_PLAN_SCHEMA as {
      properties: {
        days: {
          items: {
            properties: {
              nutrition: {
                properties: {
                  meals: {
                    items: {
                      properties: {
                        items: { minItems?: number };
                      };
                    };
                  };
                };
              };
            };
          };
        };
      };
    };

    const minItems =
      root.properties.days.items.properties.nutrition.properties.meals.items
        .properties.items.minItems;

    expect(minItems).toBe(1);
  });

  it('requires exact exercise prescription fields', () => {
    const root = HEALTH_PLAN_SCHEMA as {
      properties: {
        days: {
          items: {
            properties: {
              training: {
                properties: {
                  exercises: {
                    items: { required: string[] };
                  };
                };
              };
            };
          };
        };
      };
    };

    const required =
      root.properties.days.items.properties.training.properties.exercises.items
        .required;

    expect(required).toEqual(
      expect.arrayContaining([
        'name',
        'sets',
        'reps',
        'rir',
        'rpe',
        'restSeconds',
        'tempo',
      ]),
    );
  });
});

describe('HealthPlannerService V2.6 storage/legacy safeguards', () => {
  it('builds an exact seven-day rolling window including today', () => {
    const service = Object.create(
      HealthPlannerService.prototype,
    ) as HealthPlannerService;
    const internal = service as unknown as {
      buildDateKeys: (start: string, aheadDays: number) => string[];
    };

    expect(internal.buildDateKeys('2026-09-09', 7)).toEqual([
      '2026-09-09',
      '2026-09-10',
      '2026-09-11',
      '2026-09-12',
      '2026-09-13',
      '2026-09-14',
      '2026-09-15',
    ]);
  });

  it('queues tomorrow after the eight-day coverage repair', async () => {
    const service = Object.create(HealthPlannerService.prototype) as any;
    service.repairCoverageCron = jest.fn().mockResolvedValue(undefined);
    service.getWindow = jest.fn().mockResolvedValue({setup:{planReady:true},coverage:{today:'2026-12-16'},days:[{dateKey:'2026-12-17',status:'planned'}]});
    service.queueAutomaticDay = jest.fn().mockResolvedValue(undefined);
    await service.dailyRefreshCron();
    expect(service.repairCoverageCron).toHaveBeenCalledTimes(1);
    expect(service.queueAutomaticDay).toHaveBeenCalledWith('2026-12-17',true,'daily_health_roll',4,'daily:2026-12-16:2026-12-17');
  });

  it('prefills an eighth day and gives visible missing dates priority', async () => {
    const service = Object.create(HealthPlannerService.prototype) as any;
    service.getWindow = jest.fn().mockResolvedValue({setup:{planReady:true},coverage:{today:'2026-12-16',missingDateKeys:['2026-12-22','2026-12-23']}});
    service.queueAutomaticDay = jest.fn().mockResolvedValue(undefined);
    service.generationJobs = ()=>({deleteMany:jest.fn().mockResolvedValue(undefined)});
    service.processGenerationJobs = jest.fn().mockResolvedValue(undefined);
    await service.repairCoverageCron();
    expect(service.getWindow).toHaveBeenCalledWith(8);
    expect(service.queueAutomaticDay).toHaveBeenNthCalledWith(1,'2026-12-22',false,'coverage_prefill',1,'coverage:2026-12-22');
    expect(service.queueAutomaticDay).toHaveBeenNthCalledWith(2,'2026-12-23',false,'coverage_prefill',3,'coverage:2026-12-23');
  });

  it('treats a pre-V2.6 day without movement blocks as structurally stale', () => {
    expect(
      isCurrentHealthPlanDayShape({
        dateKey: '2026-09-02',
        training: {},
        nutrition: {},
      }),
    ).toBe(false);
    expect(
      isCurrentHealthPlanDayShape({
        morningConditioning: {
          type: 'walk',
          durationMinutes: 20,
          intensity: 'easy',
          when: '07:00',
        },
        training: { title: 'Strength', when: '19:00', durationMinutes: 45 },
        normalWalk: {
          type: 'walk',
          durationMinutes: 20,
          intensity: 'easy',
          when: '20:30',
        },
        nutrition: { focus: 'balanced', meals: [], performanceNutrition: [] },
        meditation: { type: 'breathing', durationMinutes: 10 },
        sleep: { targetHours: 8 },
        skincare: { morning: [], evening: [] },
        bodyCare: { morning: [], evening: [] },
        haircare: { routine: [] },
        intimateCare: { routine: [] },
        stepsTarget: 7000,
        checkIns: [],
        signals: [],
        guardrails: [],
      }),
    ).toBe(true);
  });

  it('deletes an uploaded S3 object if legacy Mongo migration metadata update fails', async () => {
    const service = Object.create(
      HealthPlannerService.prototype,
    ) as HealthPlannerService;
    const legacyPhoto = {
      _id: 'photo-1',
      originalName: 'legacy.jpg',
      mimeType: 'image/jpeg',
      data: Buffer.from('legacy-bytes'),
    };
    const findPhotos = {
      select: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([legacyPhoto]),
    };
    const objectStorage = {
      isConfigured: jest.fn().mockReturnValue(true),
      buildObjectKey: jest.fn().mockReturnValue('owner/photos/probe.jpg'),
      putObject: jest.fn().mockResolvedValue({
        provider: 's3',
        bucket: 'health-private',
        key: 'owner/photos/probe.jpg',
        etag: 'etag',
        uploadedAt: new Date(),
      }),
      deleteObject: jest.fn().mockResolvedValue(undefined),
    };
    Object.assign(service as unknown as Record<string, unknown>, {
      objectStorage,
      runtimeLeases: {
        acquire: jest.fn().mockResolvedValue({ key: 'lease' }),
        release: jest.fn().mockResolvedValue(undefined),
      },
      photoModel: {
        find: jest.fn().mockReturnValue(findPhotos),
        updateOne: jest.fn().mockRejectedValue(new Error('mongo write failed')),
      },
      sourceReportModel: {
        find: jest.fn(),
      },
    });

    await expect(service.migrateLegacyStorage()).rejects.toThrow(
      'mongo write failed',
    );
    expect(objectStorage.deleteObject).toHaveBeenCalledWith(
      'owner/photos/probe.jpg',
    );
  });
  it('requires a buyable candidate only for add/replace recommendations', () => {
    const service = Object.create(
      HealthPlannerService.prototype,
    ) as HealthPlannerService;
    const internal = service as unknown as {
      findRecommendationNamingIssues: (strategy: unknown) => string[];
    };

    expect(
      internal.findRecommendationNamingIssues({
        productRecommendations: [
          {
            action: 'keep',
            domain: 'skincare',
            slot: 'cleanser',
            suggestedProductName: '',
          },
          {
            action: 'review',
            domain: 'haircare',
            slot: 'shampoo',
            suggestedProductName: '',
          },
        ],
        supplementRecommendations: [
          {
            action: 'keep',
            category: 'Vitamin D3',
            suggestedProductName: '',
          },
          {
            action: 'review_stop',
            category: 'Omega-3',
            suggestedProductName: '',
          },
        ],
      }),
    ).toEqual([]);

    const issues = internal.findRecommendationNamingIssues({
      productRecommendations: [
        {
          action: 'replace',
          domain: 'skincare',
          slot: 'moisturizer',
          suggestedProductName: '',
        },
      ],
      supplementRecommendations: [
        {
          action: 'add',
          category: 'Creatine',
          suggestedProductName: '',
        },
      ],
    });

    expect(issues).toHaveLength(2);
    expect(issues.join(' ')).toContain('moisturizer');
    expect(issues.join(' ')).toContain('Creatine');
  });

  it('requires complete daily performance nutrition and tagged care routines', () => {
    const service = Object.create(
      HealthPlannerService.prototype,
    ) as HealthPlannerService;
    const internal = service as unknown as {
      findDailyRegimenCompletenessIssues: (plan: unknown) => string[];
    };

    const completeDay = {
      dateKey: '2026-09-02',
      nutrition: {
        performanceNutrition: [
          {
            category: 'creatine',
            action: 'review',
            status: 'review_required',
            item: 'Creatine monohydrate',
          },
          {
            category: 'protein_powder',
            action: 'not_needed',
            status: 'not_needed_today',
            item: 'Protein powder not needed today',
          },
        ],
      },
      skincare: {
        morning: [
          '[OWNED] Gentle cleanser - wash face',
          '[REVIEW] Vitamin C treatment decision',
          '[OWNED] Lightweight moisturiser - apply',
          '[OWNED] SPF 50 sunscreen - apply',
        ],
        evening: [
          '[OWNED] Gentle cleanser - wash face',
          '[REVIEW] Recovery night',
          '[OWNED] Barrier moisturiser - apply',
        ],
      },
      bodyCare: {
        morning: ['[OWNED] Body moisturiser - apply', '[OWNED] Exposed-body SPF 50 - apply'],
        evening: ['[OWNED] Gentle body cleanser - wash', '[OWNED] Body moisturiser - apply'],
      },
      haircare: {
        routine: ['[OWNED] Gentle shampoo - wash', '[OWNED] Conditioner - apply'],
      },
      intimateCare: { routine: ['[DO] Gentle external hygiene'] },
    };

    expect(
      internal.findDailyRegimenCompletenessIssues({ days: [completeDay] }),
    ).toEqual([]);

    const reviewOnlyCore = internal.findDailyRegimenCompletenessIssues({days:[{...completeDay,skincare:{morning:['[REVIEW] Cleanser','[REVIEW] Moisturiser','[REVIEW] SPF 50 sunscreen','[DO] Rest from actives'],evening:completeDay.skincare.evening}}]});
    expect(reviewOnlyCore.join(' ')).toContain('cleansing');
    expect(reviewOnlyCore.join(' ')).toContain('sunscreen');

    const issues = internal.findDailyRegimenCompletenessIssues({
      days: [
        {
          ...completeDay,
          nutrition: { performanceNutrition: [] },
          skincare: { morning: ['Cleanser'], evening: ['Moisturiser'] },
          bodyCare: { morning: [], evening: [] },
          haircare: { routine: ['Shampoo'] },
        },
      ],
    });

    expect(issues.join(' ')).toContain('creatine');
    expect(issues.join(' ')).toContain('protein_powder');
    expect(issues.join(' ')).toContain('sunscreen');
    expect(issues.join(' ')).toContain('[OWNED]');
    expect(issues.join(' ')).toContain('body care AM');
  });

  it('matches configured supplements by ingredient identity without requiring dosage text', () => {
    const service = Object.create(
      HealthPlannerService.prototype,
    ) as HealthPlannerService;
    const internal = service as unknown as {
      findSupplementCoverageIssues: (
        strategy: unknown,
        configured: unknown,
      ) => string[];
    };

    const issues = internal.findSupplementCoverageIssues(
      {
        supplementRecommendations: [
          {
            action: 'keep',
            category: 'Vitamin D3',
            currentSupplement: 'Vitamin D3',
            suggestedProductName: '',
            suggestedBrand: '',
          },
          {
            action: 'keep',
            category: 'Vitamin B12',
            currentSupplement: 'B12',
            suggestedProductName: '',
            suggestedBrand: '',
          },
          {
            action: 'keep',
            category: 'Omega-3',
            currentSupplement: 'Fish oil EPA DHA',
            suggestedProductName: '',
            suggestedBrand: '',
          },
          {
            action: 'review',
            category: 'Creatine',
            currentSupplement: '',
            suggestedProductName: 'Creatine monohydrate',
            suggestedBrand: '',
          },
          {
            action: 'review',
            category: 'Protein powder',
            currentSupplement: '',
            suggestedProductName: 'Plant protein powder',
            suggestedBrand: '',
          },
        ],
      },
      [
        { name: 'Vitamin D3 60000 IU', category: 'Vitamin D' },
        { name: 'Methylcobalamin 1000 mcg', category: 'Vitamin B12' },
        { name: 'Omega 3 Fish Oil 1000 mg', category: 'Omega-3' },
      ],
    );

    expect(issues).toEqual([]);
  });

  it('splits an eight-day rolling generation into individual date batches', async () => {
    const service = Object.create(
      HealthPlannerService.prototype,
    ) as HealthPlannerService;
    let inFlight = 0;
    let maxInFlight = 0;
    const generatePlanDays = jest
      .fn()
      .mockImplementation(async (dateKeys: string[]) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
        return {
          data: { days: dateKeys.map((dateKey) => ({ dateKey })) },
          model: 'test-model',
          responseId: `resp-${dateKeys[0]}`,
          usage: {
            inputTokens: 1,
            outputTokens: 1,
            totalTokens: 2,
            cachedInputTokens: 0,
            reasoningTokens: 0,
          },
        };
      });
    Object.assign(service as unknown as Record<string, unknown>, {
      generatePlanDays,
    });
    const internal = service as unknown as {
      generatePlanDayBatches: (
        dateKeys: string[],
        contextJson: string,
        strategy: unknown,
        reason: string,
      ) => Promise<Array<{ data: { days: Array<{ dateKey: string }> } }>>;
    };
    const dateKeys = [
      '2026-09-02',
      '2026-09-03',
      '2026-09-04',
      '2026-09-05',
      '2026-09-06',
      '2026-09-07',
      '2026-09-08',
      '2026-09-09',
    ];

    const batches = await internal.generatePlanDayBatches(
      dateKeys,
      '{}',
      {},
      'owner_refresh',
    );

    expect(generatePlanDays).toHaveBeenCalledTimes(8);
    expect(maxInFlight).toBe(1);
    dateKeys.forEach((dateKey, index) => {
      expect(generatePlanDays).toHaveBeenNthCalledWith(index + 1, [dateKey], '{}', {},
        'owner_refresh', expect.any(Array), expect.any(Array), undefined);
    });
    expect(
      batches.flatMap((batch) => batch.data.days.map((day) => day.dateKey)),
    ).toEqual(dateKeys);
  });
});


describe('owner update refresh status', () => {
  it('persists feedback then queues only unlocked planned dates', async () => {
    const service = Object.create(HealthPlannerService.prototype) as any;
    service.ownerUpdateModel={create:jest.fn().mockResolvedValue({toObject:()=>({_id:'update'})})};
    service.getWindow=jest.fn().mockResolvedValue({days:[{dateKey:'2026-12-16',status:'planned'},{dateKey:'2026-12-17',status:'planned',lockedByOwner:true},{dateKey:'2026-12-18',status:'completed'}]});
    service.queueGeneration=jest.fn().mockResolvedValue({jobId:'job'});
    const result=await service.createOwnerUpdate({domain:'skincare',update:'Use my inventory',refreshPlan:true});
    expect(result.generation).toEqual({generated:0,queued:1,jobIds:['job']});
    expect(service.queueGeneration).toHaveBeenCalledWith('2026-12-16',true,'skincare');
    expect(service.ownerUpdateModel.create).toHaveBeenCalledTimes(1);
  });
});

describe('durable generation job worker',()=>{
  function worker(result:any, previous:any=null, saved:any=null, force=false){
    const service=Object.create(HealthPlannerService.prototype) as any;
    const job={_id:'job',dateKey:'2026-12-22',force,reason:'owner_ensure'};
    const updateOne=jest.fn().mockResolvedValue({});
    service.generationJobs=()=>({findOneAndUpdate:jest.fn().mockResolvedValue(job),updateOne});
    service.runtimeLeases={acquire:jest.fn().mockResolvedValue({key:'worker'}),release:jest.fn().mockResolvedValue(undefined)};
    service.getIstDateKey=(date?:Date)=>date ? (HealthPlannerService.prototype as any).getIstDateKey.call(service,date) : '2026-12-16';
    const exec=jest.fn().mockResolvedValueOnce(previous).mockResolvedValueOnce(saved);
    service.planModel={findOne:()=>({lean:()=>({exec})})};
    service.ensureRollingWindow=jest.fn().mockResolvedValue(result);
    service.logger={warn:jest.fn()};
    return {service,updateOne};
  }
  it('marks completion only after confirming a persisted date', async()=>{
    const {service,updateOne}=worker({generation:{generated:1,dateKeys:['2026-12-22']}},null,{version:1});
    await service.processGenerationJobs();
    expect(updateOne).toHaveBeenCalledWith(expect.objectContaining({_id:'job'}),{$set:expect.objectContaining({state:'completed',savedVersion:1})});
    expect(service.runtimeLeases.release).toHaveBeenCalled();
  });
  it('requeues instead of failing on another planner lease',async()=>{
    const {service,updateOne}=worker({generation:{generated:0,skipped:'another_planner_run_is_active'}});
    await service.processGenerationJobs();
    expect(updateOne).toHaveBeenCalledWith(expect.any(Object),{$set:expect.objectContaining({state:'queued',nextRunAt:expect.any(Date)})});
  });
  it('does not report a successful regeneration if version is unchanged',async()=>{
    const {service,updateOne}=worker({generation:{generated:0}}, {version:2,status:'planned'}, {version:2}, true);
    await service.processGenerationJobs();
    expect(updateOne).toHaveBeenCalledWith(expect.any(Object),{$set:expect.objectContaining({state:'failed'})});
  });
  it('does not overwrite an owner-locked date',async()=>{
    const {service,updateOne}=worker({}, {version:2,status:'planned',lockedByOwner:true}, null, true);
    await service.processGenerationJobs();
    expect(service.ensureRollingWindow).not.toHaveBeenCalled();
    expect(updateOne).toHaveBeenCalledWith(expect.any(Object),{$set:expect.objectContaining({state:'failed'})});
  });
});


describe('scoped regeneration',()=>{
  it('allows only skincare and body care writes on the skincare page',()=>{
    expect(scopedHealthPatch('skincare',{skincare:{morning:['new']},bodyCare:{morning:['new']},nutrition:{meals:[]},training:{title:'unwanted'},dateKey:'other',lockedByOwner:false})).toEqual({skincare:{morning:['new']},bodyCare:{morning:['new']}});
  });
  it('keeps domain fields disjoint, including supplements and nutrition',()=>{
    const fields=['gym','diet','supplements','meditation','skincare','haircare','intimate_care','sleep_recovery'].flatMap(scope=>[...healthRegenerationFields(scope)]);
    expect(new Set(fields).size).toBe(fields.length);
    expect(scopedHealthPatch('haircare',{haircare:{routine:['new']},skincare:{morning:['unwanted']}})).toEqual({haircare:{routine:['new']}});
    expect(()=>healthRegenerationFields('constructor')).toThrow();
    expect(()=>scopedHealthPatch('gym',{training:{}})).toThrow('Missing generated Health field');
  });
  it('requests only meditation fields and does not copy unrelated AI output into the save patch',async()=>{
    const service=Object.create(HealthPlannerService.prototype) as any;
    service.planInstructions=()=> 'Full plan instructions';
    service.aiUsage={assertBudget:jest.fn(),record:jest.fn(),isBudgetExceeded:()=>false};
    const meditation={type:'breathing',durationMinutes:10,when:'evening',intention:'rest'};
    service.aiService={generateStructuredResponse:jest.fn().mockResolvedValue({data:{days:[{dateKey:'2026-12-16',meditation,training:{title:'not requested'}}]}})};
    const result=await service.generateScopedPatch('meditation','2026-12-16',{training:{title:'original'}},{}, {}, [],'test');
    expect(result).toEqual({meditation});
    const request=service.aiService.generateStructuredResponse.mock.calls[0][0];
    expect(request.schema.properties.days.items.required).toEqual(['dateKey','meditation']);
    assertStrictObjectSchemas(request.schema);
  });
  it('supplement refresh uses configured schedule without calling AI',async()=>{
    const service=Object.create(HealthPlannerService.prototype) as any;
    service.configuredSupplementSummary=jest.fn().mockReturnValue(['configured dose']);
    expect(await service.generateScopedPatch('supplements','2026-12-16',{}, {configuredSupplements:[{name:'configured'}]}, {}, [],'test')).toEqual({supplementSchedule:['configured dose']});
  });
});


describe('scoped persistence',()=>{
  it('updates only allowed module fields and uses version and lock checks in MongoDB',async()=>{
    const service=Object.create(HealthPlannerService.prototype) as any;
    const original={dateKey:'2026-12-16',version:3,status:'planned',training:{title:'existing training'},nutrition:{meals:['existing meal']},meditation:{type:'old'}};
    const window={coverage:{today:'2026-12-16'},days:[original]};
    service.getWindowReadiness=jest.fn().mockResolvedValue({readiness:{planReady:true},strategy:{}});
    service.getWindow=jest.fn().mockResolvedValue(window);
    service.getIstDateKey=(date?:Date)=>date ? (HealthPlannerService.prototype as any).getIstDateKey.call(service,date) : '2026-12-16';
    service.runtimeLeases={acquire:jest.fn().mockResolvedValue({}),release:jest.fn()};
    const next={type:'breathing',durationMinutes:5,when:'evening',intention:'reset'};
    const findOneAndUpdate=jest.fn().mockReturnValue({exec:jest.fn().mockResolvedValue({...original,meditation:next,version:4})});
    service.planModel={find:()=>({sort:()=>({lean:()=>({exec:async()=>[original]})})}),findOneAndUpdate};
    service.buildPlanningContext=jest.fn().mockResolvedValue({previousPlanDays:[]});
    service.enrichOwnedCareLabels=jest.fn();
    service.generateScopedPatch=jest.fn().mockResolvedValue({meditation:next});
    service.generatePlanDayBatches=jest.fn();
    service.healthProgressService={syncPlanTasksForDates:jest.fn().mockResolvedValue(undefined)};
    service.logger={error:jest.fn(),warn:jest.fn()};
    const result=await service.ensureRollingWindow({aheadDays:7,onlyDateKey:'2026-12-16',forceRefresh:true,scope:'meditation',reason:'test'});
    expect(result.generation.generated).toBe(1);
    expect(service.generatePlanDayBatches).not.toHaveBeenCalled();
    expect(findOneAndUpdate).toHaveBeenCalledWith({dateKey:original.dateKey,isActive:true,status:'planned',lockedByOwner:{$ne:true},version:3},{$set:{meditation:next,generationReason:'test',generatedAt:expect.any(Date)},$inc:{version:1}},{new:true,runValidators:true});
  });
});

describe('skincare AI budget fallback',()=>{
  it('refreshes valid saved care locally when the internal hard cap blocks AI; never changes gym or diet',async()=>{
    const service=Object.create(HealthPlannerService.prototype) as any;
    service.aiUsage={assertBudget:jest.fn().mockRejectedValue(new Error('HSAKAA AI hard daily budget has been reached.')),record:jest.fn(),isBudgetExceeded:()=>true};
    service.aiService={generateStructuredResponse:jest.fn()};
    const names=['CeraVe Face Wash','Neutrogena Hydro Boost Gel','Minimalist Light Fluid SPF 50','Minimalist Niacinamide 10%','The Ordinary Caffeine 5% + EGCG'];
    const context={today:'2026-12-16',productInventory:{products:names.map(name=>({name,category:'skincare',routineEligible:true,availability:'owned',status:'in_use',ingredients:[]}))},recentOwnerUpdates:[{domain:'skincare',update:'Skin routine status: face calm; tolerated: Minimalist Niacinamide 10%, The Ordinary Caffeine 5% + EGCG; untested: ; paused: ; stable: 4+ weeks'}]};
    const current={skincare:{morning:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise','[OWNED] Minimalist Light Fluid SPF 50 - sunscreen'],evening:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise'],other:[],improvementFocus:'Follow regimen'},bodyCare:{morning:['[DO] Rinse body'],evening:['[DO] Change clothes'],other:[],improvementFocus:'Gentle care'},training:{title:'unchanged'},nutrition:{meals:['unchanged']}};
    const patch=await service.generateScopedPatch('skincare','2026-12-16',current,context,{},[],'test');
    expect(Object.keys(patch).sort()).toEqual(['bodyCare','skincare']);expect(patch.skincare.evening.join(' ')).toContain('Niacinamide 10%');expect(patch.skincare.morning.join(' ')).toContain('Caffeine');expect(patch.skincare.other.join(' ')).toContain('AI budget exhausted');expect(service.aiService.generateStructuredResponse).not.toHaveBeenCalled();
  });
});


describe('automatic evidence refresh',()=>{
  function service(){const s=Object.create(HealthPlannerService.prototype) as any;s.getWindow=jest.fn().mockResolvedValue({setup:{planReady:true},coverage:{today:'2026-12-16'},days:[{dateKey:'2026-12-16',status:'planned'},{dateKey:'2026-12-17',status:'planned'},{dateKey:'2026-12-18',status:'completed'},{dateKey:'2026-12-19',status:'planned',lockedByOwner:true}]});s.evidenceSettingsModel={findOne:()=>({lean:()=>({exec:async()=>null})})};s.queueAutomaticDay=jest.fn().mockResolvedValue(undefined);return s;}
  it('queues only future unlocked dates for the matching photo scope',async()=>{
    const s=service(); await s.queueEvidenceRefresh('haircare','photo:abc:1');
    expect(s.queueAutomaticDay).toHaveBeenCalledTimes(1);
    expect(s.queueAutomaticDay).toHaveBeenCalledWith('2026-12-17',true,'evidence_refresh',2,'evidence:photo:abc:1:haircare:2026-12-17','haircare');
  });
  it('queues one advisory strategy job for a report instead of starting or editing supplements',async()=>{
    const s=service();await s.queueEvidenceRefresh('evidence_strategy','report:abc:1');
    expect(s.queueAutomaticDay).toHaveBeenCalledTimes(1);
    expect(s.queueAutomaticDay).toHaveBeenCalledWith('2026-12-16',true,'evidence_strategy',1,'evidence:report:abc:1:strategy','evidence_strategy');
  });
  it('respects locked automation settings',async()=>{
    const s=service();s.evidenceSettingsModel={findOne:()=>({lean:()=>({exec:async()=>({autonomy:{skincareRoutine:'locked'}})})})};await s.queueEvidenceRefresh('skincare','photo:abc:1');expect(s.queueAutomaticDay).not.toHaveBeenCalled();
  });
});

describe('full window rebuild and persisted owner rotation',()=>{
  it('queues today, missing dates and all future unlocked dates in a single durable request',async()=>{
    const service=Object.create(HealthPlannerService.prototype) as any;
    service.getWindow=jest.fn().mockResolvedValue({setup:{planReady:true},coverage:{today:'2026-12-16',missingDateKeys:['2026-12-18']},days:[{dateKey:'2026-12-16',status:'planned'},{dateKey:'2026-12-17',status:'completed'},{dateKey:'2026-12-19',status:'planned',lockedByOwner:true}]});
    const insertOne=jest.fn().mockResolvedValue({});
    service.generationJobs=()=>({findOne:jest.fn().mockResolvedValue(null),insertOne});
    service.processGenerationJobs=jest.fn().mockResolvedValue(undefined);
    const result=await service.queueFullWindowRebuild();
    expect(result.protectedDates).toEqual(['2026-12-17','2026-12-19']);
    expect(result.jobs.map((j:any)=>j.dateKey)).toEqual(['2026-12-18','2026-12-16','2026-12-20','2026-12-21','2026-12-22']);
    expect(insertOne).toHaveBeenCalledTimes(5);
    expect(insertOne).toHaveBeenCalledWith(expect.objectContaining({scope:'general',force:true,reason:'owner_full_rebuild'}));
  });
  it('records treatment history and queues local repair even when the caller disables AI refresh',async()=>{
    const service=Object.create(HealthPlannerService.prototype) as any;
    service.ownerUpdateModel={create:jest.fn().mockResolvedValue({toObject:()=>({update:'Skin routine status: face calm;'})})};
    const insertOne=jest.fn().mockResolvedValue({});service.generationJobs=()=>({insertOne});service.processGenerationJobs=jest.fn().mockResolvedValue(undefined);
    service.getIstDateKey=()=> '2026-12-16';
    service.getWindow=async()=>({days:[]});
    service.repairSavedCareWindow=jest.fn().mockRejectedValue(new ConflictException('busy'));
    const result=await service.createOwnerUpdate({domain:'skincare',update:'Skin routine status: face calm;',refreshPlan:false});
    expect(result.generation.queued).toBe(1);
    expect(insertOne).toHaveBeenCalledWith(expect.objectContaining({scope:'care_rotation',reason:'owner_care_rotation',priority:-1,state:'queued'}));
    expect(service.repairSavedCareWindow).toHaveBeenCalledTimes(1);
  });
});

it('repairs the actual seven-day stored skincare window using the newest saved owner report and persists only care fields without AI',async()=>{
  const service=Object.create(HealthPlannerService.prototype) as any;
  service.getIstDateKey=()=> '2026-12-16';
  const dates=['2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20','2026-12-21','2026-12-22'];
  const days=dates.map(dateKey=>({dateKey,version:8,status:'planned',training:{title:'unchanged'},skincare:{morning:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise','[OWNED] Minimalist Light Fluid SPF 50 - sunscreen'],evening:['[OWNED] CeraVe Face Wash - cleanse','[OWNED] Neutrogena Hydro Boost Gel - moisturise'],improvementFocus:'Repair, not retinol. Hold facial niacinamide, vitamin C and retinol while readiness is unknown.',other:['[REVIEW] The previous test was planned, not confirmed. Record whether this test was done and its result before facial use; do not infer tolerance.','[REVIEW] Seek assessment if the neck rash persists.']},bodyCare:{morning:['[DO] Rinse'],evening:['[DO] Change clothes'],improvementFocus:'Basic care',other:[]}}));
  const report={domain:'skincare',effectiveAt:'2026-12-16T09:36:00Z',update:'Skin routine status: face calm; tolerated: Nivea Men Deep Impact Underarm, Chemist at Play Underarm Roll-on, Minimalist Azelaic Acid, Minimalist Salicylic Acid, Minimalist Niacinamide 10%, Minimalist Retinol 0.3%, Minimalist Vitamin C 10%; untested: ; paused: ; stable: 4+ weeks'};
  const names=['CeraVe Face Wash','Neutrogena Hydro Boost Gel','Minimalist Light Fluid SPF 50','Minimalist Niacinamide 10%','Minimalist Retinol 0.3%','Minimalist Vitamin C 10%','Minimalist Salicylic Acid','Minimalist Azelaic Acid'];
  service.productsService={findHealthPlanningProducts:async()=>({products:names.map(name=>({name,category:'skincare',status:'in_use'}))})};
  service.skincareService={findProducts:async()=>[],getLogs:async()=>[]};service.haircareService={findProducts:async()=>[]};
  service.listOwnerUpdates=async()=>[{domain:'skincare',effectiveAt:'2026-12-16T08:00:00Z',update:'Skin routine status: face calm; tolerated: ; untested: Minimalist Retinol 0.3%; paused: ; stable: '}];
  service.ownerUpdateModel={findOne:()=>({sort:()=>({lean:()=>({exec:async()=>report})})})};
  service.marketResearchService={getCachedCareLabels:()=>[]};
  service.runtimeLeases={acquire:async()=>({}),release:async()=>undefined};
  service.getWindow=async()=>({days});service.healthProgressService={syncPlanTasksForDates:async()=>undefined};
  const findOneAndUpdate=jest.fn().mockImplementation((q:any,patch:any)=>({exec:async()=>{const d=days.find(x=>x.dateKey===q.dateKey)!;Object.assign(d,patch.$set,{version:d.version+1});return d;}}));
  service.planModel={find:(q:any)=>({sort:()=>({lean:()=>({exec:async()=>days})}),select:()=>({sort:()=>({lean:()=>({exec:async()=>[]})})})}),findOneAndUpdate};
  const result=await service.repairSavedCareWindow('skincare');
  expect(result.repair.changedDates).toEqual(dates);
  expect(days[0].skincare.evening[1]).toContain('Niacinamide 10%');
  expect(days[1].skincare.evening[1]).toContain('Retinol 0.3%');
  expect(days[3].skincare.evening).toHaveLength(2);
  expect(days[5].skincare.evening[1]).toContain('Retinol 0.3%');
  for(const day of days)expect(day.skincare.morning[1]).toContain('Vitamin C 10%');
  expect(findOneAndUpdate.mock.calls.every(([,patch])=>Object.keys(patch.$set).every(k=>['skincare','bodyCare'].includes(k)))).toBe(true);
  expect(days.every(d=>d.training.title==='unchanged')).toBe(true);
});

 describe('observable queue and renewable leases',()=>{
  it('renews an active lease and stops heartbeat after release',async()=>{
    jest.useFakeTimers();
    try{
      const service=Object.create(HealthPlannerService.prototype) as any;
      service.runtimeLeases={renew:jest.fn().mockResolvedValue(true),isHeld:jest.fn().mockResolvedValue(true)};
      service.logger={warn:jest.fn()};const tick=jest.fn().mockResolvedValue(undefined);
      const lease={key:'health-planner:generation-worker'};
      const heartbeat=service.keepHealthLease(lease,120000,tick);
      await jest.advanceTimersByTimeAsync(25000);
      expect(service.runtimeLeases.renew).toHaveBeenCalledWith(lease,120000);expect(tick).toHaveBeenCalledTimes(1);
      await heartbeat.assert();heartbeat.stop();await jest.advanceTimersByTimeAsync(50000);expect(tick).toHaveBeenCalledTimes(1);
    }finally{jest.useRealTimers();}
  });
  it('rejects a lost lease before persistence',async()=>{
    const service=Object.create(HealthPlannerService.prototype) as any;service.runtimeLeases={isHeld:jest.fn().mockResolvedValue(false)};
    const h=service.keepHealthLease({key:'rolling'},120000);try{await expect(h.assert()).rejects.toThrow('lease expired');}finally{h.stop();}
  });
  it('reuses a queued day rather than generating another duplicate on repeated click',async()=>{
    const s=Object.create(HealthPlannerService.prototype) as any;
    s.getWindow=async()=>({setup:{planReady:true},coverage:{today:'2026-12-16',throughDateKey:'2026-12-22'},days:[{dateKey:'2026-12-16',status:'planned'}]});
    const insertOne=jest.fn();s.generationJobs=()=>({findOne:async()=>({_id:'existing-job',state:'queued'}),insertOne});s.processGenerationJobs=async()=>undefined;
    const result=await s.queueGeneration('2026-12-16',true,'skincare');expect(result.jobId).toBe('existing-job');expect(insertOne).not.toHaveBeenCalled();
  });
  it('reports a queued rebuild with zero running jobs and an active old worker lease',async()=>{
    const s=Object.create(HealthPlannerService.prototype) as any;s.getIstDateKey=()=> '2026-12-16';
    const id='ae84bea9-e862-4e1f-b0a9-b74c05104042';const job={_id:id,dateKey:'2026-12-16',state:'queued',scope:'general'};
    const cursor={toArray:async()=>[job],sort:()=>cursor,limit:()=>cursor,next:async()=>job};
    s.generationJobs=()=>({find:()=>cursor,countDocuments:async(q:any)=>q.state==='queued'?12:0});
    s.runtimeLeases={getActiveLeases:async()=>[{key:'health-planner:generation-worker',acquiredAt:new Date(),expiresAt:new Date(Date.now()+35*60000),ownerToken:'private'}]};
    const status=await s.getGenerationStatus(id);expect(status.queued).toBe(12);expect(status.running).toBe(0);expect(status.jobs[0].jobId).toBe(id);expect(status.leases[0].key).toBe('health-planner:generation-worker');expect(status.leases[0]).not.toHaveProperty('ownerToken');
  });
 });


describe('product confirmation local repair contention',()=>{
  function serviceForRepair(){
    const service=Object.create(HealthPlannerService.prototype) as any;
    service.ownerUpdateModel={create:jest.fn().mockResolvedValue({toObject:()=>({update:'Skin routine status: face calm; tolerated: The Ordinary Caffeine Solution 5% + EGCG;'})})};
    const insertOne=jest.fn().mockResolvedValue({});service.generationJobs=()=>({insertOne});service.processGenerationJobs=jest.fn().mockResolvedValue(undefined);
    service.getIstDateKey=()=> '2026-12-16';service.getWindow=async()=>({days:[]});
    return {service,insertOne};
  }
  it('uses exactly one local repair immediately when free, without dispatching a competing job',async()=>{
    const {service,insertOne}=serviceForRepair();
    service.repairSavedCareWindow=jest.fn().mockResolvedValue({days:[],repair:{changedDates:['2026-12-16'],conflictDates:[]}});
    const result=await service.createOwnerUpdate({domain:'skincare',update:'Skin routine status: face calm; tolerated: The Ordinary Caffeine Solution 5% + EGCG;',refreshPlan:false});
    expect(result.generation).toEqual({generated:1,queued:0,dateKeys:['2026-12-16']});
    expect(service.repairSavedCareWindow).toHaveBeenCalledTimes(1);expect(insertOne).not.toHaveBeenCalled();expect(service.processGenerationJobs).not.toHaveBeenCalled();
    expect(result.repair.changedDates).toEqual(['2026-12-16']);
  });
  it('queues manual scoped repair instead of returning a 409 during a full rebuild',async()=>{
    const {service,insertOne}=serviceForRepair();
    service.repairSavedCareWindow=jest.fn().mockRejectedValue(new ConflictException('busy'));
    const result=await service.requestSavedCareRepair('haircare');
    expect(result.generation).toMatchObject({generated:0,queued:1,reason:'waiting_for_planner_lease'});
    expect(insertOne).toHaveBeenCalledWith(expect.objectContaining({scope:'care_rotation',reason:'owner_care_rotation:haircare',priority:-1}));
    expect(service.processGenerationJobs).toHaveBeenCalledTimes(1);
  });
  it('does not disguise a genuine repair error as contention',async()=>{
    const {service,insertOne}=serviceForRepair();
    service.repairSavedCareWindow=jest.fn().mockRejectedValue(new Error('database unavailable'));
    await expect(service.requestSavedCareRepair('skincare')).rejects.toThrow('database unavailable');
    expect(insertOne).not.toHaveBeenCalled();
  });
  it('executes queued care repair locally and retries when saved versions conflict',async()=>{
    const {service}=serviceForRepair();
    const job={_id:'job',dateKey:'2026-12-16',scope:'care_rotation',reason:'owner_care_rotation:haircare'};
    const updateOne=jest.fn().mockResolvedValue({});
    service.generationJobs=()=>({findOneAndUpdate:jest.fn().mockResolvedValue(job),updateOne});
    service.runtimeLeases={acquire:jest.fn().mockResolvedValue({}),release:jest.fn().mockResolvedValue(undefined)};
    service.processGenerationJobs=HealthPlannerService.prototype.processGenerationJobs.bind(service);
    service.repairSavedCareWindow=jest.fn().mockResolvedValue({repair:{conflictDates:['2026-12-16']}});
    service.ensureRollingWindow=jest.fn();
    await service.processGenerationJobs();
    expect(service.repairSavedCareWindow).toHaveBeenCalledWith('haircare');
    expect(service.ensureRollingWindow).not.toHaveBeenCalled();
    expect(updateOne).toHaveBeenCalledWith(expect.any(Object),{$set:expect.objectContaining({state:'queued'})});
    service.repairSavedCareWindow.mockResolvedValue({repair:{conflictDates:[]}});
    await service.processGenerationJobs();
    expect(updateOne).toHaveBeenCalledWith(expect.any(Object),{$set:expect.objectContaining({state:'completed'})});
  });
});
