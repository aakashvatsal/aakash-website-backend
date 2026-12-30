/* eslint-disable @typescript-eslint/require-await -- async Mongo and AI doubles deliberately resolve immediately. */
import {
  computeEconomics,
  DEFAULT_OPPORTUNITY_SETTINGS,
  istDay,
  LEGACY_PROVIDER_FAILURE,
  LEGACY_QUALITY_FAILURE,
  opportunityLane,
  type OpportunityMarketResult,
  type OpportunityExecutionPlan,
  OPPORTUNITY_MARKET_SCHEMA,
  OPPORTUNITY_EXECUTION_SCHEMA,
  OPPORTUNITY_EXPLANATION_SCHEMA,
  validateExplanation,
  type OpportunityExplanation,
  manualAttemptLimit,
  OPPORTUNITY_PLAN_SCHEMA,
  researchGate,
  validatePlan,
  validateSettings,
  validateSourcePacket,
  type OpportunityPlan,
  type OpportunityState,
  type OpportunityIdea,
  type ResearchSource,
} from './opportunity-core';

function fromSchema(s: Record<string, unknown>): unknown {
  if (s.enum) return (s.enum as string[])[0];
  if (s.type === 'string')
    return 'Detailed synthetic fixture; not real market research.';
  if (s.type === 'number' || s.type === 'integer') return 1;
  if (s.type === 'object')
    return Object.fromEntries(
      Object.entries(
        s.properties as Record<string, Record<string, unknown>>,
      ).map(([key, value]) => [key, fromSchema(value)]),
    );
  if (s.type === 'array')
    return Array.from({ length: Number(s.minItems) }, () =>
      fromSchema(s.items as Record<string, unknown>),
    );
}
export const sampleSources: ResearchSource[] = [
  {
    id: 'S01',
    title: 'Example Alpha',
    url: 'https://alpha.example.com/pricing',
    excerpt: 'Example Alpha documents an option starting at $20 per month.',
    retrievedAt: '2026-12-27T00:00:00Z',
  },
  {
    id: 'S02',
    title: 'Example Beta',
    url: 'https://beta.example.org/product',
    excerpt: 'Example Beta offers the alternative product.',
    retrievedAt: '2026-12-27T00:00:00Z',
  },
  {
    id: 'S03',
    title: 'Example trade report',
    url: 'https://market.example.net/research',
    excerpt: 'Synthetic market evidence.',
    retrievedAt: '2026-12-27T00:00:00Z',
  },
];
export function samplePlan(): OpportunityPlan {
  const p = fromSchema(OPPORTUNITY_PLAN_SCHEMA) as OpportunityPlan;
  p.title = 'Synthetic opportunity';
  p.conceptKey = 'sample synthetic automation business';
  p.competitors[0] = {
    ...p.competitors[0],
    name: 'Example Alpha',
    pricing: '$20 monthly',
    sourceIds: ['S01'],
  };
  p.competitors[1] = {
    ...p.competitors[1],
    name: 'Example Beta',
    pricing: 'Unknown',
    sourceIds: ['S02'],
  };
  p.demandSignals[0].sourceIds = ['S01'];
  p.demandSignals[1].sourceIds = ['S03'];
  p.roadmap.forEach((r, i) => {
    r.phase = ['days_1_7', 'days_8_30', 'days_31_60', 'days_61_90'][i];
  });
  p.economics = {
    ...p.economics,
    validationBudgetInr: 5000,
    setupBudgetInr: 15000,
    avgMonthlyRevenuePerCustomerInr: 1500,
    variableCostPerCustomerInr: 500,
    fixedMonthlyInr: 4000,
    operatorMonthlyInr: 6000,
    lowCustomers: 5,
    baseCustomers: 20,
    highCustomers: 40,
  };
  p.operations = {
    ...p.operations,
    mode: 'operator_run',
    ownerSetupHours: 20,
    ownerHoursPerWeek: 2,
    operatorHoursPerWeek: 8,
  };
  return p;
}
function sampleExplanation(): OpportunityExplanation {
  // Distinct synthetic paragraphs populate the contract; semantic content is tested by
  // the prompt fixtures and live editorial review rather than asserting real facts.
  let n = 0;
  const explain = (schema: Record<string, unknown>): unknown => {
    if (schema.enum) return (schema.enum as string[])[0];
    if (schema.type === 'string')
      return (
        'Synthetic explanatory paragraph for distinct field ' +
        ++n +
        ' describing a customer action, specific output and measurable test.'
      );
    if (schema.type === 'object')
      return Object.fromEntries(
        Object.entries(
          schema.properties as Record<string, Record<string, unknown>>,
        ).map(([k, v]) => [k, explain(v)]),
      );
    if (schema.type === 'array')
      return Array.from({ length: Number(schema.minItems) }, () =>
        explain(schema.items as Record<string, unknown>),
      );
  };
  const out = explain(OPPORTUNITY_EXPLANATION_SCHEMA) as OpportunityExplanation;
  out.examples.forEach((example, i) => {
    example.kind = (
      ['normal_delivery', 'exception_handling', 'first_sale'] as const
    )[i];
  });
  return out;
}
const settings = { ...DEFAULT_OPPORTUNITY_SETTINGS };
const now = new Date('2026-12-27T05:00:00.000Z');
const state = (): OpportunityState => ({
  _id: 'owner',
  revision: 0,
  settings,
  current: null,
  run: null,
  lastAttemptDay: '',
  attemptsToday: 0,
});
const idea = (status: OpportunityIdea['status']): OpportunityIdea => ({
  id: 'id',
  status,
  researchDate: '2026-12-27',
  createdAt: now.toISOString(),
  plan: samplePlan(),
  sources: sampleSources,
  economics: computeEconomics(samplePlan().economics),
  settingsSnapshot: settings,
  fingerprint: 'sample',
  titleKey: 'sample',
});
const check = (plan: OpportunityPlan) =>
  validatePlan(
    { viable: true, reason: 'Synthetic test only', plan },
    sampleSources,
    settings,
  );
describe('Opportunity Studio quality and decision gate', () => {
  it.each(['pending', 'proceed'] as const)(
    'blocks both triggers while idea is %s',
    (status) => {
      const s = { ...state(), current: idea(status) };
      expect(researchGate(s, 'manual', now).allowed).toBe(false);
      expect(researchGate(s, 'scheduled', now).allowed).toBe(false);
    },
  );
  it('only a rejection releases the queue, subject to the daily caps', () => {
    const s = {
      ...state(),
      current: idea('rejected'),
      attemptsToday: 1,
      lastAttemptDay: istDay(now),
    };
    expect(researchGate(s, 'scheduled', now).allowed).toBe(false);
    expect(researchGate(s, 'manual', now).allowed).toBe(true);
    expect(
      researchGate({ ...s, attemptsToday: 2 }, 'manual', now).allowed,
    ).toBe(false);
    expect(
      researchGate(s, 'scheduled', new Date('2026-12-27T18:30:00Z')).allowed,
    ).toBe(true);
    expect(istDay(new Date('2026-12-27T18:29:59Z'))).toBe('2026-12-27');
    expect(istDay(new Date('2026-12-27T18:30:00Z'))).toBe('2026-12-28');
  });
  it('blocks an active claim but permits recovery of an expired claim', () => {
    const run = {
      id: 'run',
      day: istDay(now),
      status: 'running' as const,
      stage: 'research' as const,
      startedAt: now,
      expiresAt: new Date(+now + 2000),
      settingsSnapshot: settings,
      trigger: 'manual' as const,
    };
    expect(researchGate({ ...state(), run }, 'manual', now).allowed).toBe(
      false,
    );
    expect(
      researchGate({ ...state(), run }, 'manual', new Date(+now + 2001))
        .allowed,
    ).toBe(true);
  });
  it('accepts a complete cited report and calculates profit and break-even deterministically', () => {
    expect(validateSourcePacket(sampleSources)).toHaveLength(3);
    const { economics, sources } = check(samplePlan());
    expect(sources).toHaveLength(3);
    expect(economics.breakEvenCustomers).toBe(10);
    expect(economics.upfrontBudgetInr).toBe(20000);
    expect(
      economics.scenarios.map((s) => s.estimatedOperatingProfitInr),
    ).toEqual([-5000, 10000, 30000]);
  });
  it('rejects nonexistent citation, competitor, and unsupported numerical pricing', () => {
    const p = samplePlan();
    p.demandSignals[0].sourceIds = ['S99'];
    expect(() => check(p)).toThrow();
    const q = samplePlan();
    q.competitors[0].name = 'Invented competitor';
    expect(() => check(q)).toThrow();
    const r = samplePlan();
    r.competitors[0].pricing = '$999 monthly';
    expect(() => check(r)).toThrow();
  });
  it('rejects weak and non-distinct cited sources', () => {
    expect(() => validateSourcePacket(sampleSources.slice(0, 2))).toThrow();
    expect(() =>
      validateSourcePacket(
        sampleSources.map((s, i) => ({
          ...s,
          url: 'https://sub' + i + '.example.com/page',
        })),
      ),
    ).toThrow();
    expect(() =>
      validateSourcePacket(
        sampleSources.map((s, i) =>
          i === 0 ? { ...s, url: 'javascript:alert(1)' } : s,
        ),
      ),
    ).toThrow();
  });
  it('does not allow budgets, time, or unpaid operator work beyond preferences', () => {
    const p = samplePlan();
    p.operations.ownerHoursPerWeek = 10;
    expect(() => check(p)).toThrow();
    const q = samplePlan();
    q.economics.setupBudgetInr = 100000;
    expect(() => check(q)).toThrow();
    const r = samplePlan();
    r.economics.operatorMonthlyInr = 0;
    expect(() => check(r)).toThrow();
    expect(() =>
      validateSettings({ ...settings, launchBudgetInr: NaN }),
    ).toThrow();
  });
  it('rejects incomplete, nonviable, and unsorted financial scenarios', () => {
    expect(() =>
      validatePlan(
        { viable: false, reason: 'Insufficient research', plan: null },
        sampleSources,
        settings,
      ),
    ).toThrow();
    const p = samplePlan();
    p.roadmap.pop();
    expect(() => check(p)).toThrow();
    const q = samplePlan();
    q.economics.highCustomers = 2;
    expect(() => check(q)).toThrow();
  });
});

import { ConfigService } from '@nestjs/config';
import { Connection } from 'mongoose';
import { AiService } from '../ai/ai.service';
import { HsakaaAiUsageService } from '../hsakaa-observability/hsakaa-ai-usage.service';
import { OpportunityResearchProvider } from './opportunity-research.provider';
import { OpportunityService } from './opportunity.service';

// Lightweight Mongo doubles exercise compare-and-set and the actual asynchronous
// service pipeline without an external database, scheduler, or billable API call.
type Query = Record<string, unknown>;
const get = (target: unknown, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === 'object' ? (value as Query)[key] : undefined,
      target,
    );
const put = (target: unknown, path: string, value: unknown) => {
  const segments = path.split('.');
  const parent =
    segments.length === 1
      ? target
      : get(target, segments.slice(0, -1).join('.'));
  (parent as Query)[segments[segments.length - 1]] = structuredClone(value);
};
const matches = (target: unknown, query: Query): boolean =>
  Object.entries(query).every(([k, v]) => {
    if (k === '$or') return (v as Query[]).some((q) => matches(target, q));
    const actual = get(target, k);
    if (v && typeof v === 'object' && '$gt' in (v as Query))
      return +new Date(actual as Date) > +new Date((v as Query).$gt as Date);
    return actual === v;
  });
type HistoryDoc = OpportunityIdea & { _id: string };
function harness(initial: OpportunityState = state()) {
  const stored = structuredClone(initial);
  const archived: HistoryDoc[] = [];
  const apply = (update: Query) => {
    Object.entries((update.$set ?? {}) as Query).forEach(([k, v]) =>
      put(stored, k, v),
    );
    Object.entries((update.$inc ?? {}) as Query).forEach(([k, v]) =>
      put(stored, k, Number(get(stored, k)) + Number(v)),
    );
  };
  const sc = {
    findOne: jest.fn(async () => structuredClone(stored)),
    updateOne: jest.fn(async (q: Query, u: Query) => {
      if (!matches(stored, q)) return { matchedCount: 0 };
      apply(u);
      return { matchedCount: 1 };
    }),
    findOneAndUpdate: jest.fn(async (q: Query, u: Query) => {
      if (!matches(stored, q)) return null;
      apply(u);
      return structuredClone(stored);
    }),
  };
  const hc = {
    updateOne: jest.fn(async (q: Query, u: Query) => {
      if (!archived.some((a) => matches(a, q)))
        archived.push(structuredClone(u.$setOnInsert as HistoryDoc));
      return { matchedCount: 1 };
    }),
    findOne: jest.fn(async (q: Query) =>
      structuredClone(archived.find((a) => matches(a, q)) ?? null),
    ),
    find: jest.fn(() => {
      const chain = {
        sort: () => chain,
        limit: () => chain,
        toArray: async () => structuredClone(archived),
      };
      return chain;
    }),
  };
  const research = jest.fn(async () => ({
    completed: true,
    text: 'Synthetic research',
    sources: sampleSources,
    model: 'test',
    responseId: 'research',
    usage: null,
  }));
  const plan = samplePlan();
  const writer = jest.fn(
    async (request: {
      name: string;
    }): Promise<{
      data:
        | OpportunityMarketResult
        | OpportunityExecutionPlan
        | OpportunityExplanation;
      model: string;
      responseId: string;
      usage: null;
    }> => {
      if (request.name.includes('explanation'))
        return {
          data: sampleExplanation(),
          model: 'test',
          responseId: 'explanation',
          usage: null,
        };
      const keys = request.name.includes('execution')
        ? Object.keys(OPPORTUNITY_EXECUTION_SCHEMA.properties as object)
        : Object.keys(
            (
              OPPORTUNITY_MARKET_SCHEMA.properties as Record<
                string,
                { anyOf: Record<string, unknown>[] }
              >
            ).plan.anyOf[0].properties as object,
          );
      const section = Object.fromEntries(
        keys.map((key) => [key, plan[key as keyof OpportunityPlan]]),
      );
      return {
        data: request.name.includes('execution')
          ? (section as OpportunityExecutionPlan)
          : {
              viable: true,
              reason: 'Synthetic only',
              plan: section as OpportunityMarketResult['plan'],
            },
        model: 'test',
        responseId: 'plan',
        usage: null,
      };
    },
  );
  const usage = {
    assertBudget: jest.fn(async () => {}),
    record: jest.fn(async () => {}),
    isBudgetExceeded: jest.fn(() => false),
  };
  const connection = {
    db: {
      collection: (name: string) =>
        name === 'opportunity_studio_state' ? sc : hc,
    },
  };
  const service = new OpportunityService(
    connection as unknown as Connection,
    new ConfigService({}),
    { generateStructuredResponse: writer } as unknown as AiService,
    { research } as unknown as OpportunityResearchProvider,
    usage as unknown as HsakaaAiUsageService,
  );
  const settle = async () => {
    for (let i = 0; i < 100; i++) {
      if (stored.run?.status !== 'running') return;
      await new Promise((r) => setTimeout(r, 2));
    }
    throw new Error('Test job did not settle');
  };
  return {
    service,
    sc,
    hc,
    usage,
    research,
    writer,
    archived,
    settle,
    state: () => structuredClone(stored),
  };
}
describe('Opportunity Studio persistence and asynchronous workflow', () => {
  it('screens a declined candidate, investigates a different lane, and publishes only one accepted plan within the same run', async () => {
    const h = harness();
    h.writer.mockResolvedValueOnce({
      data: {
        viable: false,
        reason: 'Evidence did not establish an existing paid substitute.',
        plan: null,
      },
      model: 'test',
      responseId: 'plan_declined',
      usage: null,
    });
    const result = await h.service.startResearch();
    await h.settle();
    expect(h.state().run?.id).toBe(result.runId);
    expect(h.state().run?.round).toBe(2);
    expect(h.state().attemptsToday).toBe(1);
    expect(h.state().current?.status).toBe('pending');
    expect(h.state().run?.status).toBe('completed');
    expect(h.state().run?.screenings).toEqual([
      expect.objectContaining({
        round: 1,
        stage: 'validation',
        detail: 'Evidence did not establish an existing paid substitute.',
      }),
    ]);
    expect(h.research).toHaveBeenCalledTimes(2);
    expect(h.writer).toHaveBeenCalledTimes(4);
    expect(h.usage.assertBudget).toHaveBeenCalledTimes(6);
    const first = opportunityLane(h.state().run!.day, 1, 1);
    const second = opportunityLane(h.state().run!.day, 1, 2);
    expect(first).not.toBe(second);
    expect(h.research).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining(first),
    );
    expect(h.research).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining(second),
    );
    expect(h.research).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining(
        'Evidence did not establish an existing paid substitute.',
      ),
    );
    await expect(h.service.startResearch()).rejects.toThrow();
  });
  it('retains both screening explanations and stops when neither candidate qualifies', async () => {
    const h = harness();
    h.writer.mockResolvedValue({
      data: {
        viable: false,
        reason:
          'Buyer evidence missing; token sk-test-secret should not be displayed.',
        plan: null,
      },
      model: 'test',
      responseId: 'plan_declined',
      usage: null,
    });
    await h.service.startResearch();
    await h.settle();
    expect(h.state().current).toBeNull();
    expect(h.state().attemptsToday).toBe(1);
    expect(h.state().run?.failure).toMatchObject({
      code: 'no_candidate',
      stage: 'validation',
    });
    expect(h.state().run?.screenings).toHaveLength(2);
    expect(h.state().run?.screenings?.[0].detail).toContain(
      'Buyer evidence missing',
    );
    expect(JSON.stringify(h.state().run?.screenings)).not.toContain(
      'sk-test-secret',
    );
    expect(h.research).toHaveBeenCalledTimes(2);
    expect(h.writer).toHaveBeenCalledTimes(2);
  });
  it('recovers from insufficient citations by researching a second lane without asking the planner to fabricate evidence', async () => {
    const h = harness();
    h.research.mockResolvedValueOnce({
      completed: true,
      text: 'No source evidence',
      sources: [],
      model: 'test',
      responseId: 'weak',
      usage: null,
    });
    await h.service.startResearch();
    await h.settle();
    expect(h.research).toHaveBeenCalledTimes(2);
    expect(h.writer).toHaveBeenCalledTimes(3);
    expect(h.state().current?.status).toBe('pending');
    expect(h.state().run?.screenings?.[0]).toMatchObject({
      stage: 'research',
      round: 1,
    });
    expect(h.state().run?.screenings?.[0].reason).toMatch(/Insufficient cited/);
  });
  it('rechecks the hard daily AI budget before the alternate round and never calls the provider if blocked', async () => {
    const h = harness();
    h.writer.mockResolvedValueOnce({
      data: { viable: false, reason: 'Missing buyer evidence', plan: null },
      model: 'test',
      responseId: 'declined',
      usage: null,
    });
    h.usage.assertBudget
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Budget'));
    h.usage.isBudgetExceeded.mockReturnValue(true);
    await h.service.startResearch();
    await h.settle();
    expect(h.research).toHaveBeenCalledTimes(1);
    expect(h.writer).toHaveBeenCalledTimes(1);
    expect(h.state().run?.failure?.code).toBe('ai_budget_reached');
    expect(h.state().run?.screenings).toHaveLength(1);
    expect(h.state().current).toBeNull();
  });
  it('only unlocks one explicit recovery for the exact previously capped V2 quality gate error', async () => {
    const initial = state();
    const now = new Date();
    initial.lastAttemptDay = istDay(now);
    initial.attemptsToday = 3;
    initial.run = {
      id: 'old-v2',
      day: initial.lastAttemptDay,
      status: 'failed',
      stage: 'failed',
      startedAt: now,
      expiresAt: now,
      finishedAt: now,
      error: LEGACY_QUALITY_FAILURE,
      failure: {
        stage: 'validation',
        code: 'quality_gate',
        message: LEGACY_QUALITY_FAILURE,
        retryable: true,
      },
      settingsSnapshot: initial.settings,
      trigger: 'manual',
    };
    expect(manualAttemptLimit(initial)).toBe(4);
    expect(researchGate(initial, 'scheduled').allowed).toBe(false);
    expect(researchGate(initial, 'manual').allowed).toBe(true);
    const h = harness(initial);
    h.writer.mockResolvedValue({
      data: { viable: false, reason: 'Insufficient evidence', plan: null },
      model: 'test',
      responseId: 'declined',
      usage: null,
    });
    await h.service.startResearch();
    await h.settle();
    expect(h.state().attemptsToday).toBe(4);
    expect(h.state().run?.failure?.code).toBe('no_candidate');
    expect((await h.service.overview()).canResearch).toBe(false);
    await expect(h.service.startResearch()).rejects.toThrow();
  });

  it('makes one explicit compatibility retry available only to a capped legacy failure', async () => {
    const initial = state();
    const now = new Date();
    initial.lastAttemptDay = istDay(now);
    initial.attemptsToday = 2;
    initial.run = {
      id: 'legacy-run',
      day: initial.lastAttemptDay,
      status: 'failed',
      stage: 'failed',
      startedAt: now,
      expiresAt: now,
      finishedAt: now,
      error: LEGACY_PROVIDER_FAILURE,
      settingsSnapshot: initial.settings,
      trigger: 'manual',
    };
    expect(manualAttemptLimit(initial)).toBe(3);
    expect(researchGate(initial, 'manual').allowed).toBe(true);
    expect(researchGate(initial, 'scheduled').allowed).toBe(false);
    const h = harness(initial);
    expect((await h.service.overview()).manualAttemptLimit).toBe(3);
    h.research.mockRejectedValueOnce(
      Object.assign(new Error('raw private upstream message'), {
        status: 404,
        code: 'model_not_found',
        request_id: 'req_fixture',
      }),
    );
    await h.service.startResearch();
    await h.settle();
    expect(h.state().attemptsToday).toBe(3);
    expect(h.state().run?.failure).toMatchObject({
      stage: 'research',
      code: 'model_unavailable',
      status: 404,
      requestId: 'req_fixture',
      model: 'gpt-6.1-terra',
    });
    expect(h.state().run?.error).not.toContain('raw private upstream message');
    expect((await h.service.overview()).canResearch).toBe(false);
    await expect(h.service.startResearch()).rejects.toThrow();
    expect(h.writer).not.toHaveBeenCalled();
  });
  it('uses a dedicated current planning model and distinguishes a planning provider failure from research failure', async () => {
    const h = harness();
    h.writer.mockRejectedValueOnce(
      Object.assign(new Error('invalid schema'), {
        status: 400,
        code: 'invalid_json_schema',
        param: 'text.format.schema',
      }),
    );
    await h.service.startResearch();
    await h.settle();
    expect(h.writer).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-6.1-terra',
        maxOutputTokens: 9000,
      }),
    );
    expect(h.state().run?.failure).toMatchObject({
      stage: 'planning',
      code: 'invalid_provider_request',
      parameter: 'text.format.schema',
      status: 400,
    });
    expect(h.state().current).toBeNull();
  });

  it('retries only the truncated execution section and publishes a complete validated plan', async () => {
    const h = harness(),
      original = h.writer.getMockImplementation()!;
    let executionCalls = 0;
    h.writer.mockImplementation(async (request) => {
      if (request.name.includes('execution') && executionCalls++ === 0)
        throw Object.assign(
          new Error(
            'AI structured response did not complete: max_output_tokens. responseId=resp_limit',
          ),
          {
            usage: { inputTokens: 100, outputTokens: 9000, totalTokens: 9100 },
          },
        );
      return original(request);
    });
    await h.service.startResearch();
    await h.settle();
    expect(h.research).toHaveBeenCalledTimes(1);
    expect(h.writer).toHaveBeenCalledTimes(4);
    expect(h.writer).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        name: 'opportunity_plan_execution_v2',
        maxOutputTokens: 12000,
      }),
    );
    expect(h.usage.record).toHaveBeenCalledWith(
      expect.objectContaining({
        responseId: 'resp_limit',
        usage: { inputTokens: 100, outputTokens: 9000, totalTokens: 9100 },
      }),
    );
    expect(
      h.state().current?.plan.operations.workflows.length,
    ).toBeGreaterThanOrEqual(5);
    expect(h.state().run?.status).toBe('completed');
  });
  it('does not save a partial plan if the compact retry is also truncated', async () => {
    const h = harness(),
      original = h.writer.getMockImplementation()!;
    h.writer.mockImplementation((request) =>
      request.name.includes('execution')
        ? Promise.reject(
            new Error(
              'AI structured response did not complete: max_output_tokens. responseId=resp_limit',
            ),
          )
        : original(request),
    );
    await h.service.startResearch();
    await h.settle();
    expect(h.writer).toHaveBeenCalledTimes(3);
    expect(h.state().current).toBeNull();
    expect(h.state().run?.failure?.code).toBe('output_limit');
    expect(h.state().run?.planningVersion).toBe(3);
  });
  it('permits one extra manual attempt for a pre-upgrade output-limit failure, never for a new sectioned run', () => {
    const initial = state();
    const now = new Date();
    initial.lastAttemptDay = istDay(now);
    initial.attemptsToday = 2;
    initial.run = {
      id: 'old',
      day: initial.lastAttemptDay,
      status: 'failed',
      stage: 'failed',
      startedAt: now,
      expiresAt: now,
      settingsSnapshot: initial.settings,
      trigger: 'manual',
      failure: {
        stage: 'planning',
        code: 'output_limit',
        message: 'Truncated',
        retryable: true,
      },
    };
    expect(manualAttemptLimit(initial)).toBe(3);
    expect(researchGate(initial, 'manual').allowed).toBe(true);
    expect(researchGate(initial, 'scheduled').allowed).toBe(false);
    initial.run.planningVersion = 2;
    expect(manualAttemptLimit(initial)).toBe(2);
    expect(researchGate(initial, 'manual').allowed).toBe(false);
  });
  it('does not automatically research unless the global automation flag is enabled', async () => {
    const h = harness();
    expect((await h.service.overview()).autoResearchEnabled).toBe(false);
    expect(await h.service.startResearch('scheduled')).toEqual({
      started: false,
      reason: 'Scheduled research is disabled.',
    });
    expect(h.research).not.toHaveBeenCalled();
  });
  it('claims one job across simultaneous requests, saves a plan, and stays locked after Proceed', async () => {
    const h = harness();
    const results = await Promise.allSettled([
      h.service.startResearch(),
      h.service.startResearch(),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await h.settle();
    const current = h.state().current!;
    expect(current.status).toBe('pending');
    expect(h.research).toHaveBeenCalledTimes(1);
    expect(h.writer).toHaveBeenCalledTimes(3);
    expect(h.usage.assertBudget).toHaveBeenCalledTimes(4);
    await expect(h.service.startResearch()).rejects.toThrow();
    await h.service.decide(current.id, {
      decision: 'proceed',
      note: 'Validate with customers',
    });
    expect(h.state().current?.status).toBe('proceed');
    expect((await h.service.overview()).canResearch).toBe(false);
    await expect(h.service.startResearch()).rejects.toThrow();
    expect(h.research).toHaveBeenCalledTimes(1);
    await h.service.decide(current.id, {
      decision: 'rejected',
      note: 'Too much support',
    });
    expect(h.archived[0].id).toBe(current.id);
    expect((await h.service.overview()).canResearch).toBe(true);
    expect((await h.service.getHistory(current.id)).decisionNote).toBe(
      'Too much support',
    );
    await h.service.startResearch();
    await h.settle();
    expect(h.state().run?.status).toBe('failed');
    expect(h.state().run?.failure?.code).toBe('no_candidate');
    expect(h.state().run?.screenings?.map((s) => s.reason)).toEqual([
      expect.stringMatching(/repeated/),
      expect.stringMatching(/repeated/),
    ]);
    expect(h.state().current?.status).toBe('rejected');
    expect((await h.service.overview()).canResearch).toBe(false);
  });
  it('never publishes an idea if the research provider supplies insufficient evidence', async () => {
    const h = harness();
    h.research.mockResolvedValue({
      completed: true,
      text: 'No citations',
      sources: [],
      model: 'test',
      responseId: 'research',
      usage: null,
    });
    await h.service.startResearch();
    await h.settle();
    expect(h.state().current).toBeNull();
    expect(h.state().run?.status).toBe('failed');
    expect(h.writer).not.toHaveBeenCalled();
    expect(h.research).toHaveBeenCalledTimes(2);
    expect(h.state().run?.screenings).toHaveLength(2);
  });
  it('honors the hard-budget guard before the first provider call', async () => {
    const h = harness();
    h.usage.assertBudget.mockRejectedValueOnce(new Error('Budget'));
    h.usage.isBudgetExceeded.mockReturnValue(true);
    await h.service.startResearch();
    await h.settle();
    expect(h.research).not.toHaveBeenCalled();
    expect(h.state().current).toBeNull();
    expect(h.state().run?.error).toMatch(/hard daily budget/);
  });
});

describe('Opportunity Studio detailed business explanation', () => {
  it('requires three different worked examples and complete explanatory text', () => {
    const detail = sampleExplanation();
    expect(validateExplanation(detail)).toEqual(detail);
    expect(() =>
      validateExplanation({ ...detail, examples: detail.examples.slice(0, 2) }),
    ).toThrow();
    expect(() =>
      validateExplanation({
        ...detail,
        problem: { ...detail.problem, painAndCost: 'TBD' },
      }),
    ).toThrow('complete practical prose');
    const repeated = sampleExplanation();
    repeated.examples[1].kind = repeated.examples[0].kind;
    expect(() => validateExplanation(repeated)).toThrow('three distinct');
  });
  it('new ideas are not published without a detailed explanation; retries only the explanation', async () => {
    const h = harness(),
      original = h.writer.getMockImplementation()!;
    let failed = false;
    h.writer.mockImplementation(async (request) => {
      if (request.name.includes('explanation') && !failed) {
        failed = true;
        throw new Error(
          'AI structured response did not complete: max_output_tokens. responseId=resp_explain',
        );
      }
      return original(request);
    });
    await h.service.startResearch();
    await h.settle();
    expect(h.state().run?.status).toBe('completed');
    expect(h.state().current?.explanation?.examples).toHaveLength(3);
    expect(h.research).toHaveBeenCalledTimes(1);
    expect(h.writer).toHaveBeenCalledTimes(4);
    expect(h.writer.mock.calls[3][0]).toMatchObject({
      name: 'opportunity_plan_explanation_v3',
      maxOutputTokens: 9000,
    });
  });
  it('expands the current idea in place, without another research attempt or changing decision and economics', async () => {
    const current = idea('proceed'),
      initial = {
        ...state(),
        current,
        attemptsToday: 2,
        lastAttemptDay: istDay(),
      };
    const h = harness(initial);
    expect((await h.service.overview()).canExplain).toBe(true);
    const claims = await Promise.allSettled([
      h.service.startExplanation(current.id),
      h.service.startExplanation(current.id),
    ]);
    expect(claims.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    await h.settle();
    expect(h.state().current).toMatchObject({
      id: current.id,
      status: 'proceed',
      plan: current.plan,
      economics: current.economics,
      sources: current.sources,
      explanation: sampleExplanation(),
    });
    expect(h.state().attemptsToday).toBe(2);
    expect(h.research).not.toHaveBeenCalled();
    expect(h.writer).toHaveBeenCalledTimes(1);
    expect((await h.service.overview()).canExplain).toBe(false);
    await expect(h.service.startExplanation(current.id)).rejects.toThrow();
  });
  it('preserves the original current idea when explanation fails and limits manual attempts', async () => {
    const current = idea('pending'),
      h = harness({ ...state(), current });
    h.writer.mockRejectedValue(new Error('Provider unavailable'));
    await h.service.startExplanation(current.id);
    await h.settle();
    expect(h.state().current).toEqual(current);
    expect(h.state().run?.error).toContain('existing idea is unchanged');
    await h.service.startExplanation(current.id);
    await h.settle();
    expect((await h.service.overview()).canExplain).toBe(false);
    await expect(h.service.startExplanation(current.id)).rejects.toThrow(
      'Two explanation attempts',
    );
    expect(h.research).not.toHaveBeenCalled();
  });
  it('never publishes malformed or incomplete explanations after bounded quality retry', async () => {
    const h = harness(),
      original = h.writer.getMockImplementation()!;
    h.writer.mockImplementation(async (request) =>
      request.name.includes('explanation')
        ? {
            data: { ...sampleExplanation(), examples: [] },
            model: 'test',
            responseId: 'bad',
            usage: null,
          }
        : original(request),
    );
    await h.service.startResearch();
    await h.settle();
    expect(h.state().current).toBeNull();
    expect(h.state().run?.failure?.code).toBe('quality_gate');
    expect(h.writer).toHaveBeenCalledTimes(4);
    expect(h.research).toHaveBeenCalledTimes(1);
  });
});
