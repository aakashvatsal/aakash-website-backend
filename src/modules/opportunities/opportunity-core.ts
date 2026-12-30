/** Opportunity Studio V1 — decision gate, source contract and deterministic economics. */
export type OpportunitySettings = {
  autoResearch: boolean;
  launchBudgetInr: number;
  founderHoursPerWeek: number;
  founderSetupHours: number;
  market: 'india' | 'global' | 'both';
  focus: string;
};
export const DEFAULT_OPPORTUNITY_SETTINGS: OpportunitySettings = {
  autoResearch: true,
  launchBudgetInr: 100000,
  founderHoursPerWeek: 4,
  founderSetupHours: 50,
  market: 'both',
  focus:
    'Prefer innovative software, automation, digital products and operator-run businesses with repeatable delivery. Avoid high-touch agencies, inventory-heavy businesses, and direct conflicts with existing startups.',
};
export type ResearchSource = {
  id: string;
  title: string;
  url: string;
  excerpt: string;
  retrievedAt: string;
};
export type OpportunityPlan = {
  title: string;
  conceptKey: string;
  category: string;
  oneLiner: string;
  executiveCase: {
    problem: string;
    buyer: string;
    solution: string;
    whyNow: string;
    founderFit: string;
    geography: string;
    businessModel: string;
    whyThisOverAlternatives: string;
  };
  demandSignals: {
    finding: string;
    implication: string;
    sourceIds: string[];
  }[];
  competitors: {
    name: string;
    type: 'direct' | 'indirect';
    offer: string;
    pricing: string;
    strength: string;
    gapHypothesis: string;
    sourceIds: string[];
  }[];
  differentiation: {
    advantage: string;
    customerBenefit: string;
    howToBuild: string;
    validation: string;
  }[];
  marketSizing: {
    beachhead: string;
    bottomUpMethod: string;
    assumptions: string;
    limitations: string;
  };
  product: {
    mvp: string;
    userJourney: string;
    architecture: string;
    notInMvp: string;
    defensibility: string;
  };
  goToMarket: {
    positioning: string;
    channels: { channel: string; experiment: string; successGate: string }[];
    salesProcess: string;
    retention: string;
  };
  economics: {
    validationBudgetInr: number;
    setupBudgetInr: number;
    avgMonthlyRevenuePerCustomerInr: number;
    variableCostPerCustomerInr: number;
    fixedMonthlyInr: number;
    operatorMonthlyInr: number;
    lowCustomers: number;
    baseCustomers: number;
    highCustomers: number;
    assumptions: string;
    cashFlowRisks: string;
  };
  operations: {
    mode: 'automation_first' | 'operator_run';
    ownerSetupHours: number;
    ownerHoursPerWeek: number;
    operatorHoursPerWeek: number;
    coverageExplanation: string;
    workflows: {
      process: string;
      automation: string;
      humanResponsibility: string;
      sop: string;
      exceptionHandling: string;
    }[];
    operatorProfile: string;
    handoverChecklist: string[];
    monitoring: string;
    vendorDependencies: string;
  };
  roadmap: {
    phase: string;
    actions: string;
    deliverable: string;
    owner: string;
    successGate: string;
    stopGate: string;
  }[];
  northStar: {
    metric: string;
    definition: string;
    formula: string;
    measurementSource: string;
    frequency: string;
    day30Target: string;
    day90Target: string;
    guardrails: string[];
  };
  risks: { risk: string; mitigation: string; verification: string }[];
  decision: {
    recommendation: string;
    firstExperiment: string;
    validationQuestions: string[];
    proceedCriteria: string[];
    rejectCriteria: string[];
    nextAction: string;
  };
};
export type Scenario = {
  label: 'conservative' | 'base' | 'upside';
  customers: number;
  revenueInr: number;
  variableCostInr: number;
  fixedCostInr: number;
  estimatedOperatingProfitInr: number;
};
export type OpportunityEconomics = {
  upfrontBudgetInr: number;
  monthlyFixedInr: number;
  contributionPerCustomerInr: number;
  breakEvenCustomers: number;
  scenarios: Scenario[];
};
/** Plain-language expansion, separate from source-backed market plan and deterministic economics.
 * Existing ideas may not have this field until expanded by the owner. */
export type OpportunityExplanation = {
  problem: {
    customer: string;
    trigger: string;
    currentProcess: string;
    painAndCost: string;
    willingnessToPay: string;
    evidenceAndUnknowns: string;
  };
  solution: {
    offer: string;
    beforeAndAfter: string;
    deliveryMechanism: string;
    boundaries: string;
    steps: { step: string; customer: string; system: string; result: string }[];
  };
  examples: {
    kind: 'normal_delivery' | 'exception_handling' | 'first_sale';
    title: string;
    scenario: string;
    input: string;
    oldWay: string;
    newWay: string;
    output: string;
    outcomeToMeasure: string;
    assumption: string;
  }[];
  execution: {
    offerAndBilling: string;
    firstTenCustomers: string;
    mvpBuildOrder: string;
    firstWeek: {
      task: string;
      who: string;
      deliverable: string;
      passGate: string;
    }[];
    dayToDay: string;
    handoverExample: string;
    failureResponse: string;
    validationDecision: string;
  };
};
export type OpportunityIdea = {
  id: string;
  status: 'pending' | 'proceed' | 'rejected';
  researchDate: string;
  createdAt: string;
  plan: OpportunityPlan;
  explanation?: OpportunityExplanation;
  explanationUpdatedAt?: string;
  sources: ResearchSource[];
  economics: OpportunityEconomics;
  settingsSnapshot: OpportunitySettings;
  fingerprint: string;
  titleKey: string;
  decisionNote?: string;
  decidedAt?: string;
};
export type OpportunityFailureStage =
  'preparation' | 'research' | 'planning' | 'validation' | 'saving';
export type OpportunityFailure = {
  stage: OpportunityFailureStage;
  code: string;
  message: string;
  retryable: boolean;
  model?: string;
  status?: number;
  requestId?: string;
  responseId?: string;
  providerCode?: string;
  parameter?: string;
};
/** Bounded screening results, not published ideas. */
export type OpportunityScreening = {
  round: number;
  lane: string;
  stage: 'research' | 'validation';
  reason: string;
  detail?: string;
};
export const MAX_RESEARCH_ROUNDS = 2;
export type OpportunityRun = {
  id: string;
  day: string;
  status: 'running' | 'completed' | 'failed';
  stage: 'research' | 'planning' | 'validation' | 'completed' | 'failed';
  planningVersion?: number;
  planSection?: 'market' | 'execution' | 'explanation';
  kind?: 'research' | 'explanation';
  round?: number;
  maxRounds?: number;
  attemptNumber?: number;
  lane?: string;
  screenings?: OpportunityScreening[];
  startedAt: Date;
  expiresAt: Date;
  finishedAt?: Date;
  error?: string;
  failure?: OpportunityFailure;
  ideaId?: string;
  settingsSnapshot: OpportunitySettings;
  trigger: 'scheduled' | 'manual';
};
export type OpportunityState = {
  _id: 'owner';
  revision: number;
  settings: OpportunitySettings;
  current: OpportunityIdea | null;
  run: OpportunityRun | null;
  lastAttemptDay: string;
  attemptsToday: number;
};

export class OpportunityQualityError extends Error {
  constructor(
    message: string,
    readonly screeningDetail?: string,
  ) {
    super(message);
  }
}
export class OpportunityResearchExhaustedError extends OpportunityQualityError {}
export class OpportunityRunExpiredError extends OpportunityQualityError {}
/** The planner's explanation is untrusted output: keep it bounded and plain. */
export function cleanScreeningReason(reason: string): string {
  return reason
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\bsk-[A-Za-z0-9_-]+/gi, '[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}
const RESEARCH_LANES = [
  'Narrow buyer workflow automation (self-serve B2B tool)',
  'Licensed data, monitoring, or API products',
  'Operator-run standardized business with repeatable delivery',
  'Specialized reusable digital products with self-serve fulfilment',
  'Subscription alerts, verification, or integration utilities',
  'Automation for underserved independent professionals or small teams',
] as const;
/** Rotate lanes by day and manual run; an alternate round never reuses the first lane. */
export function opportunityLane(
  day: string,
  attempt: number,
  round: number,
): string {
  const dateIndex = Math.max(
    0,
    Math.floor(Date.parse(day + 'T00:00:00Z') / 86400000) || 0,
  );
  return RESEARCH_LANES[
    (dateIndex +
      (Math.max(1, attempt) - 1) * MAX_RESEARCH_ROUNDS +
      Math.max(0, round - 1)) %
      RESEARCH_LANES.length
  ];
}
const fail = (message: string): never => {
  throw new OpportunityQualityError(message);
};
export const istDay = (date = new Date()) =>
  new Date(+date + 330 * 60_000).toISOString().slice(0, 10);
export const istMinutes = (date = new Date()) => {
  const d = new Date(+date + 330 * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
export const normalizeKey = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
export const isOpen = (idea: OpportunityIdea | null | undefined) =>
  !!idea && idea.status !== 'rejected';
export const isRunning = (
  run: OpportunityRun | null | undefined,
  now = new Date(),
) => !!run && run.status === 'running' && +new Date(run.expiresAt) > +now;
// Old V1 swallowed all provider errors. Permit one explicit repair run after the
// default model migration, but never reset counters or bypass the owner decision gate.
export const LEGACY_PROVIDER_FAILURE =
  'Research could not complete. Check the AI provider and retry when eligible.';
export const LEGACY_QUALITY_FAILURE =
  'No sufficiently supported, low-touch opportunity passed the research gate. Try another research run later.';
export function manualAttemptLimit(
  state: OpportunityState,
  now = new Date(),
): number {
  const used = state.lastAttemptDay === istDay(now) ? state.attemptsToday : 0;
  const run = state.run;
  const todayFailed = run?.day === istDay(now) && run.status === 'failed';
  const legacyProvider =
    todayFailed && !run.failure && run.error === LEGACY_PROVIDER_FAILURE;
  const legacyQuality =
    todayFailed &&
    !run.round &&
    run.failure?.stage === 'validation' &&
    run.failure.code === 'quality_gate' &&
    run.error === LEGACY_QUALITY_FAILURE;
  // One explicit migration recovery for the exact V2 failure, even if a V1
  // compatibility recovery was already used. V3 runs can never unlock it.
  if (used === 2 && legacyProvider) return 3;
  if (used >= 2 && used < 4 && legacyQuality) return used + 1;
  // One manual upgrade recovery from the pre-section planner's token-limit failure.
  // New runs carry planningVersion and cannot repeatedly unlock extra attempts.
  if (
    used >= 2 &&
    used < 5 &&
    todayFailed &&
    !run.planningVersion &&
    run.failure?.stage === 'planning' &&
    run.failure.code === 'output_limit'
  )
    return used + 1;
  return Math.max(2, Math.min(used, 4));
}
/** Scheduled: one attempt on an IST day. Manual: two, plus bounded legacy recovery. */
export function researchGate(
  state: OpportunityState,
  trigger: 'scheduled' | 'manual',
  now = new Date(),
) {
  if (isOpen(state.current))
    return {
      allowed: false,
      reason:
        state.current?.status === 'proceed'
          ? 'Proceeding with this idea. Reject it to resume research.'
          : 'Review and reject the current idea before researching another.',
    };
  if (isRunning(state.run, now))
    return { allowed: false, reason: 'A research run is already active.' };
  const used = state.lastAttemptDay === istDay(now) ? state.attemptsToday : 0;
  if (used >= (trigger === 'scheduled' ? 1 : manualAttemptLimit(state, now)))
    return {
      allowed: false,
      reason:
        trigger === 'scheduled'
          ? 'Today’s scheduled research has already been attempted.'
          : 'Today’s research limit has been reached. Try tomorrow.',
    };
  return { allowed: true, reason: '' };
}
export function validateSettings(input: unknown): OpportunitySettings {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    fail('Enter valid research preferences.');
  const o = input as Record<string, unknown>;
  const numeric = (v: unknown, min: number, max: number, field: string) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
      fail(`${field} must be between ${min} and ${max}.`);
    return Math.round(v as number);
  };
  if (
    typeof o.autoResearch !== 'boolean' ||
    !['india', 'global', 'both'].includes(String(o.market)) ||
    typeof o.focus !== 'string' ||
    o.focus.length > 800
  )
    fail('Invalid automation, geography, or research preferences.');
  return {
    autoResearch: o.autoResearch as boolean,
    launchBudgetInr: numeric(
      o.launchBudgetInr,
      5000,
      10000000,
      'Launch budget',
    ),
    founderHoursPerWeek: numeric(
      o.founderHoursPerWeek,
      1,
      20,
      'Founder weekly hours',
    ),
    founderSetupHours: numeric(
      o.founderSetupHours,
      5,
      300,
      'Founder setup hours',
    ),
    market: o.market as OpportunitySettings['market'],
    focus: (o.focus as string).trim(),
  };
}
// Strict response schema. All text fields are required; unsupported factual claims must say unknown.
type JsonSchema = Record<string, unknown>;
const str: JsonSchema = { type: 'string' };
const int: JsonSchema = { type: 'integer' };
const num: JsonSchema = { type: 'number' };
const en = (...values: string[]): JsonSchema => ({
  type: 'string',
  enum: values,
});
const arr = (items: JsonSchema, min: number, max: number): JsonSchema => ({
  type: 'array',
  items,
  minItems: min,
  maxItems: max,
});
const obj = (properties: Record<string, JsonSchema>): JsonSchema => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const identifiers = arr(str, 1, 5);
export const OPPORTUNITY_PLAN_SCHEMA = obj({
  title: str,
  conceptKey: str,
  category: str,
  oneLiner: str,
  executiveCase: obj({
    problem: str,
    buyer: str,
    solution: str,
    whyNow: str,
    founderFit: str,
    geography: str,
    businessModel: str,
    whyThisOverAlternatives: str,
  }),
  demandSignals: arr(
    obj({ finding: str, implication: str, sourceIds: identifiers }),
    2,
    5,
  ),
  competitors: arr(
    obj({
      name: str,
      type: en('direct', 'indirect'),
      offer: str,
      pricing: str,
      strength: str,
      gapHypothesis: str,
      sourceIds: identifiers,
    }),
    2,
    5,
  ),
  differentiation: arr(
    obj({
      advantage: str,
      customerBenefit: str,
      howToBuild: str,
      validation: str,
    }),
    3,
    5,
  ),
  marketSizing: obj({
    beachhead: str,
    bottomUpMethod: str,
    assumptions: str,
    limitations: str,
  }),
  product: obj({
    mvp: str,
    userJourney: str,
    architecture: str,
    notInMvp: str,
    defensibility: str,
  }),
  goToMarket: obj({
    positioning: str,
    channels: arr(
      obj({ channel: str, experiment: str, successGate: str }),
      3,
      5,
    ),
    salesProcess: str,
    retention: str,
  }),
  economics: obj({
    validationBudgetInr: int,
    setupBudgetInr: int,
    avgMonthlyRevenuePerCustomerInr: int,
    variableCostPerCustomerInr: int,
    fixedMonthlyInr: int,
    operatorMonthlyInr: int,
    lowCustomers: int,
    baseCustomers: int,
    highCustomers: int,
    assumptions: str,
    cashFlowRisks: str,
  }),
  operations: obj({
    mode: en('automation_first', 'operator_run'),
    ownerSetupHours: num,
    ownerHoursPerWeek: num,
    operatorHoursPerWeek: num,
    coverageExplanation: str,
    workflows: arr(
      obj({
        process: str,
        automation: str,
        humanResponsibility: str,
        sop: str,
        exceptionHandling: str,
      }),
      5,
      9,
    ),
    operatorProfile: str,
    handoverChecklist: arr(str, 4, 10),
    monitoring: str,
    vendorDependencies: str,
  }),
  roadmap: arr(
    obj({
      phase: en('days_1_7', 'days_8_30', 'days_31_60', 'days_61_90'),
      actions: str,
      deliverable: str,
      owner: str,
      successGate: str,
      stopGate: str,
    }),
    4,
    4,
  ),
  northStar: obj({
    metric: str,
    definition: str,
    formula: str,
    measurementSource: str,
    frequency: str,
    day30Target: str,
    day90Target: str,
    guardrails: arr(str, 3, 6),
  }),
  risks: arr(obj({ risk: str, mitigation: str, verification: str }), 4, 8),
  decision: obj({
    recommendation: str,
    firstExperiment: str,
    validationQuestions: arr(str, 4, 8),
    proceedCriteria: arr(str, 3, 6),
    rejectCriteria: arr(str, 3, 6),
    nextAction: str,
  }),
});
export const OPPORTUNITY_EXPLANATION_SCHEMA = obj({
  problem: obj({
    customer: str,
    trigger: str,
    currentProcess: str,
    painAndCost: str,
    willingnessToPay: str,
    evidenceAndUnknowns: str,
  }),
  solution: obj({
    offer: str,
    beforeAndAfter: str,
    deliveryMechanism: str,
    boundaries: str,
    steps: arr(
      obj({ step: str, customer: str, system: str, result: str }),
      4,
      6,
    ),
  }),
  examples: arr(
    obj({
      kind: en('normal_delivery', 'exception_handling', 'first_sale'),
      title: str,
      scenario: str,
      input: str,
      oldWay: str,
      newWay: str,
      output: str,
      outcomeToMeasure: str,
      assumption: str,
    }),
    3,
    3,
  ),
  execution: obj({
    offerAndBilling: str,
    firstTenCustomers: str,
    mvpBuildOrder: str,
    firstWeek: arr(
      obj({ task: str, who: str, deliverable: str, passGate: str }),
      3,
      5,
    ),
    dayToDay: str,
    handoverExample: str,
    failureResponse: str,
    validationDecision: str,
  }),
});
/** Require distinct, worked examples and actual explanatory prose, not headings or placeholder text. */
export function validateExplanation(value: unknown): OpportunityExplanation {
  checkShape(value, OPPORTUNITY_EXPLANATION_SCHEMA, 'business explanation');
  const report = value as OpportunityExplanation;
  if (new Set(report.examples.map((e) => e.kind)).size !== 3)
    fail(
      'Provide all three distinct example types: delivery, exception and first sale.',
    );
  if (
    new Set(report.examples.map((e) => normalizeKey(e.title))).size !== 3 ||
    new Set(report.examples.map((e) => normalizeKey(e.scenario))).size !== 3 ||
    new Set(report.examples.map((e) => normalizeKey(e.newWay))).size !== 3
  )
    fail('Examples must describe three distinct situations.');
  if (
    new Set(report.solution.steps.map((e) => normalizeKey(e.step))).size !==
    report.solution.steps.length
  )
    fail('Solution stages must be distinct.');
  if (
    new Set(report.execution.firstWeek.map((e) => normalizeKey(e.task)))
      .size !== report.execution.firstWeek.length
  )
    fail('First-week tasks must be distinct.');
  const paragraphs = [
    ...Object.values(report.problem),
    report.solution.offer,
    report.solution.beforeAndAfter,
    report.solution.deliveryMechanism,
    report.solution.boundaries,
    ...report.examples.flatMap((e) => [
      e.scenario,
      e.input,
      e.oldWay,
      e.newWay,
      e.output,
      e.outcomeToMeasure,
      e.assumption,
    ]),
    report.execution.offerAndBilling,
    report.execution.firstTenCustomers,
    report.execution.mvpBuildOrder,
    report.execution.dayToDay,
    report.execution.handoverExample,
    report.execution.failureResponse,
    report.execution.validationDecision,
  ];
  if (
    paragraphs.some(
      (v) =>
        v.trim().split(/\s+/).length < 8 ||
        /^(?:n\/a|tbd|to be determined|not applicable|unknown)$/i.test(
          v.trim(),
        ),
    )
  )
    fail(
      'Explain the problem, solution, examples, and plan in complete practical prose, not placeholders.',
    );
  if (new Set(paragraphs.map(normalizeKey)).size < paragraphs.length * 0.8)
    fail(
      'Business explanation repeats generic text rather than explaining each section.',
    );
  if (JSON.stringify(report).length > 35000)
    fail('Business explanation is too long; keep each field focused.');
  return report;
}

export const OPPORTUNITY_RESPONSE_SCHEMA = obj({
  viable: { type: 'boolean' },
  reason: str,
  plan: { anyOf: [OPPORTUNITY_PLAN_SCHEMA, { type: 'null' }] },
});
// Separate strict schemas keep each provider response well below the 12k hard cap.
const MARKET_KEYS = [
  'title',
  'conceptKey',
  'category',
  'oneLiner',
  'executiveCase',
  'demandSignals',
  'competitors',
  'differentiation',
  'marketSizing',
  'product',
  'goToMarket',
  'economics',
] as const;
const EXECUTION_KEYS = [
  'operations',
  'roadmap',
  'northStar',
  'risks',
  'decision',
] as const;
export type OpportunityMarketPlan = Pick<
  OpportunityPlan,
  (typeof MARKET_KEYS)[number]
>;
export type OpportunityExecutionPlan = Pick<
  OpportunityPlan,
  (typeof EXECUTION_KEYS)[number]
>;
export type OpportunityMarketResult = {
  viable: boolean;
  reason: string;
  plan: OpportunityMarketPlan | null;
};
const sectionSchema = (keys: readonly (keyof OpportunityPlan)[]) =>
  obj(
    Object.fromEntries(
      keys.map((key) => [
        key,
        (OPPORTUNITY_PLAN_SCHEMA.properties as Record<string, JsonSchema>)[key],
      ]),
    ),
  );
export const OPPORTUNITY_MARKET_SCHEMA = obj({
  viable: { type: 'boolean' },
  reason: str,
  plan: { anyOf: [sectionSchema(MARKET_KEYS), { type: 'null' }] },
});
export const OPPORTUNITY_EXECUTION_SCHEMA = sectionSchema(EXECUTION_KEYS);
export function validateMarketSection(value: OpportunityMarketResult) {
  checkShape(value, OPPORTUNITY_MARKET_SCHEMA, 'market section');
  return value;
}
export function validateExecutionSection(value: OpportunityExecutionPlan) {
  checkShape(value, OPPORTUNITY_EXECUTION_SCHEMA, 'execution section');
  return value;
}
export type OpportunityAiResult = {
  viable: boolean;
  reason: string;
  plan: OpportunityPlan | null;
};
function checkShape(value: unknown, s: JsonSchema, path = 'plan'): void {
  if (Array.isArray(s.anyOf)) {
    // Preserve the precise field error in the known nullable plan union instead
    // of masking it with a generic "Invalid research result.plan".
    const options = s.anyOf as JsonSchema[];
    const matchingType =
      value === null
        ? 'null'
        : typeof value === 'object' && !Array.isArray(value)
          ? 'object'
          : undefined;
    const matchingOptions = options.filter(
      (option) => option.type === matchingType,
    );
    if (matchingType && matchingOptions.length === 1)
      return checkShape(value, matchingOptions[0], path);
    for (const option of options) {
      try {
        checkShape(value, option, path);
        return;
      } catch {
        /* try the next allowed shape */
      }
    }
    fail(`Invalid ${path}.`);
  }
  switch (s.type) {
    case 'null':
      if (value !== null) fail(`Invalid ${path}.`);
      return;
    case 'boolean':
      if (typeof value !== 'boolean') fail(`Invalid ${path}.`);
      return;
    case 'string':
      if (
        typeof value !== 'string' ||
        !value.trim() ||
        value.length > 3500 ||
        (Array.isArray(s.enum) && !s.enum.includes(value))
      )
        fail(`Missing or invalid ${path}.`);
      return;
    case 'number':
    case 'integer':
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (s.type === 'integer' && !Number.isInteger(value)) ||
        value < 0 ||
        value > 100000000
      )
        fail(`Invalid numeric assumption: ${path}.`);
      return;
    case 'array': {
      if (
        !Array.isArray(value) ||
        value.length < Number(s.minItems ?? 0) ||
        value.length > Number(s.maxItems ?? 100)
      )
        fail(`Incomplete ${path}.`);
      (value as unknown[]).forEach((v, i) =>
        checkShape(v, s.items as JsonSchema, `${path}[${i}]`),
      );
      return;
    }
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value))
        fail(`Missing ${path}.`);
      const fields = s.properties as Record<string, JsonSchema>,
        v = value as Record<string, unknown>;
      if (Object.keys(v).some((key) => !(key in fields)))
        fail(`Unrecognized field in ${path}.`);
      for (const [key, item] of Object.entries(fields))
        checkShape(v[key], item, `${path}.${key}`);
      return;
    }
    default:
      fail('Unknown schema field.');
  }
}
export function safeSourceURL(value: string): string | null {
  try {
    const u = new URL(value);
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.href.length > 1500 ||
      !u.hostname.includes('.')
    )
      return null;
    return u.href;
  } catch {
    return null;
  }
}
function domain(url: string) {
  const labels = new URL(url).hostname.toLowerCase().split('.');
  // Count common country-code second-level domains as a single organization domain.
  const suffix = labels.slice(-2).join('.');
  return labels
    .slice(
      [
        'co.in',
        'co.uk',
        'com.au',
        'co.nz',
        'com.br',
        'co.za',
        'com.sg',
        'com.mx',
        'co.jp',
        'com.cn',
        'com.hk',
        'com.tr',
        'co.id',
        'com.ar',
      ].includes(suffix)
        ? -3
        : -2,
    )
    .join('.');
}
export function validateSourcePacket(sources: ResearchSource[]) {
  const seen = new Set<string>(),
    urls = new Set<string>();
  const valid = sources.filter((s) => {
    const url = safeSourceURL(s.url);
    if (
      !url ||
      !/^S\d{2}$/.test(s.id) ||
      seen.has(s.id) ||
      urls.has(url) ||
      !s.title ||
      !s.excerpt.trim()
    )
      return false;
    seen.add(s.id);
    urls.add(url);
    return true;
  });
  if (valid.length < 3 || new Set(valid.map((s) => domain(s.url))).size < 3)
    fail(
      'Insufficient cited public evidence from three distinct source domains. No new idea was saved.',
    );
  return valid;
}
export function computeEconomics(
  e: OpportunityPlan['economics'],
): OpportunityEconomics {
  const fixed = e.fixedMonthlyInr + e.operatorMonthlyInr,
    contribution =
      e.avgMonthlyRevenuePerCustomerInr - e.variableCostPerCustomerInr;
  if (contribution <= 0)
    fail('The proposed per-customer contribution is not positive.');
  if (
    !(e.lowCustomers <= e.baseCustomers && e.baseCustomers < e.highCustomers) ||
    e.baseCustomers < 1
  )
    fail('Scenario counts must be ordered and base/upside must be positive.');
  const scenarios = (['conservative', 'base', 'upside'] as const).map(
    (label, i) => {
      const customers = [e.lowCustomers, e.baseCustomers, e.highCustomers][i];
      const revenueInr = customers * e.avgMonthlyRevenuePerCustomerInr,
        variableCostInr = customers * e.variableCostPerCustomerInr;
      return {
        label,
        customers,
        revenueInr,
        variableCostInr,
        fixedCostInr: fixed,
        estimatedOperatingProfitInr: revenueInr - variableCostInr - fixed,
      };
    },
  );
  return {
    upfrontBudgetInr: e.validationBudgetInr + e.setupBudgetInr,
    monthlyFixedInr: fixed,
    contributionPerCustomerInr: contribution,
    breakEvenCustomers: Math.ceil(fixed / contribution),
    scenarios,
  };
}
export function validatePlan(
  result: unknown,
  sources: ResearchSource[],
  settings: OpportunitySettings,
) {
  checkShape(result, OPPORTUNITY_RESPONSE_SCHEMA, 'research result');
  const r = result as OpportunityAiResult;
  if (!r.viable)
    throw new OpportunityQualityError(
      'The planner declined this candidate after reviewing its evidence and feasibility.',
      cleanScreeningReason(r.reason),
    );
  if (!r.plan)
    fail('The planner reported a viable candidate without a business plan.');
  const plan = r.plan!;
  if (
    plan.title.length > 160 ||
    plan.conceptKey.length > 220 ||
    !normalizeKey(plan.title) ||
    !normalizeKey(plan.conceptKey)
  )
    fail('Invalid business idea identity.');
  const ids = new Map(sources.map((s) => [s.id, s]));
  for (const item of [...plan.demandSignals, ...plan.competitors]) {
    if (item.sourceIds.some((id) => !ids.has(id)))
      fail('A factual claim references a source not returned by web research.');
  }
  const signals = new Set(plan.demandSignals.flatMap((x) => x.sourceIds));
  if (signals.size < 2)
    fail('Demand requires at least two cited public sources.');
  const competitorDomains = new Set(
    plan.competitors.flatMap((x) =>
      x.sourceIds.map((id) => domain(ids.get(id)!.url)),
    ),
  );
  if (
    new Set(plan.competitors.map((x) => normalizeKey(x.name))).size !==
      plan.competitors.length ||
    competitorDomains.size < 2
  )
    fail(
      'Competition needs distinct named alternatives and cited distinct source domains.',
    );
  for (const competitor of plan.competitors) {
    const name = normalizeKey(competitor.name);
    if (
      !name ||
      !competitor.sourceIds.some((id) => {
        const s = ids.get(id)!;
        return normalizeKey(s.title + ' ' + s.excerpt + ' ' + s.url).includes(
          name,
        );
      })
    )
      fail('A named competitor is not identifiable in its cited research.');
    // A numeric published price must at least appear in the cited evidence.
    // This is a lightweight consistency gate, not independent verification.
    const numericPrices =
      competitor.pricing
        .replace(/,(?=\d{3}\b)/g, '')
        .match(/(?:USD|INR|EUR|GBP|[₹$€£])\s*\d+(?:\.\d+)?/gi) ?? [];
    const evidence = competitor.sourceIds
      .map((id) => ids.get(id)!.excerpt.replace(/,(?=\d{3}\b)/g, ''))
      .join(' ');
    for (const price of numericPrices) {
      const amount = price.match(/\d+(?:\.\d+)?/)?.[0] ?? '';
      if (!amount || !evidence.includes(amount))
        fail(
          'A published competitor price is missing from its cited research.',
        );
    }
  }
  const econ = computeEconomics(plan.economics);
  if (econ.upfrontBudgetInr > settings.launchBudgetInr)
    fail('This idea exceeds your configured launch budget.');
  if (
    plan.operations.ownerSetupHours > settings.founderSetupHours ||
    plan.operations.ownerHoursPerWeek > settings.founderHoursPerWeek
  )
    fail('This idea exceeds your configured founder time limit.');
  if (
    plan.operations.ownerSetupHours < 1 ||
    plan.operations.ownerHoursPerWeek <= 0
  )
    fail(
      'An owner oversight and setup plan is required; zero-effort businesses are not assumed.',
    );
  if (
    plan.operations.mode === 'operator_run' &&
    (plan.operations.operatorHoursPerWeek <= 0 ||
      plan.economics.operatorMonthlyInr <= 0)
  )
    fail('Operator-run plans must budget real operator time and pay.');
  if (
    plan.operations.operatorHoursPerWeek > 0 &&
    plan.economics.operatorMonthlyInr <= 0
  )
    fail('Human handover requires a nonzero operator cost.');
  if (plan.economics.validationBudgetInr <= 0)
    fail('Include a small, explicit validation budget.');
  if (new Set(plan.roadmap.map((x) => x.phase)).size !== 4)
    fail('The plan must contain all four 90-day phases exactly once.');
  const usedIds = new Set(
    [...plan.demandSignals, ...plan.competitors].flatMap((x) => x.sourceIds),
  );
  if (new Set([...usedIds].map((id) => domain(ids.get(id)!.url))).size < 3)
    fail('The saved report must cite at least three distinct source domains.');
  return {
    plan,
    economics: econ,
    fingerprint: normalizeKey(plan.conceptKey),
    titleKey: normalizeKey(plan.title),
    sources: sources.filter((s) => usedIds.has(s.id)),
  };
}
