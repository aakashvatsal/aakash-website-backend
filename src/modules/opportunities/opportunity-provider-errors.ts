import { ConfigService } from '@nestjs/config';
import {
  OpportunityQualityError,
  OpportunityResearchExhaustedError,
  type OpportunityFailure,
  type OpportunityFailureStage,
} from './opportunity-core';

/**
 * GPT-5 mini was shut down on 2026-12-11. Terra is its documented replacement
 * and supports both hosted web search and structured outputs.
 * Keep this migration local to Opportunity Studio, including stale env overrides.
 */
export const OPPORTUNITY_DEFAULT_MODEL = 'gpt-6.1-terra';
export function opportunityModel(
  config: ConfigService,
  stage: 'research' | 'planning',
): string {
  const key =
    stage === 'research'
      ? 'HSAKAA_OPPORTUNITY_RESEARCH_MODEL'
      : 'HSAKAA_OPPORTUNITY_PLAN_MODEL';
  const configured = config.get<string>(key)?.trim();
  if (!configured || /^gpt-5-mini(?:-2025-08-07)?$/i.test(configured))
    return OPPORTUNITY_DEFAULT_MODEL;
  return configured;
}

const safeIdentifier = (value: unknown): string | undefined =>
  typeof value === 'string' &&
  !/^sk[-_]/i.test(value) &&
  /^[a-zA-Z0-9_.:-]{1,150}$/.test(value)
    ? value
    : undefined;

/**
 * Never persist or display arbitrary upstream messages. They can contain API
 * credentials, private prompts, or generated content. Classify the actual
 * SDK status/code/parameter, keeping a safe request ID for support.
 */
export function describeOpportunityFailure(
  error: unknown,
  stage: OpportunityFailureStage,
  model?: string,
  budgetExceeded = false,
): OpportunityFailure {
  const properties =
    error && typeof error === 'object'
      ? (error as Record<string, unknown>)
      : {};
  const body =
    properties.error && typeof properties.error === 'object'
      ? (properties.error as Record<string, unknown>)
      : {};
  const upstreamCode = safeIdentifier(properties.code ?? body.code);
  const param = safeIdentifier(properties.param ?? body.param);
  const status =
    typeof properties.status === 'number' &&
    Number.isInteger(properties.status) &&
    properties.status >= 100 &&
    properties.status <= 599
      ? properties.status
      : undefined;
  const requestId = safeIdentifier(
    properties.request_id ?? properties.requestId,
  );
  // Only use raw text internally for matching known errors, never for display.
  const message = error instanceof Error ? error.message : '';
  const name = typeof properties.name === 'string' ? properties.name : '';
  const stageName = (
    {
      preparation: 'research preparation',
      research: 'public market research',
      planning: 'business plan generation',
      validation: 'business plan validation',
      saving: 'saving the research report',
    } as const
  )[stage];
  const base = {
    stage,
    model: safeIdentifier(model),
    status,
    requestId,
    providerCode: upstreamCode,
    parameter: param,
  };
  const result = (
    code: string,
    details: string,
    retryable: boolean,
  ): OpportunityFailure => ({
    ...base,
    code,
    message: details,
    retryable,
  });
  if (budgetExceeded)
    return result(
      'ai_budget_reached',
      'HSAKAA AI hard daily budget has been reached. Research paused.',
      false,
    );
  if (error instanceof OpportunityResearchExhaustedError)
    return result('no_candidate', error.message, true);
  if (error instanceof OpportunityQualityError)
    return result('quality_gate', error.message, true);
  if (stage === 'research' || stage === 'planning') {
    if (
      upstreamCode === 'model_not_found' ||
      upstreamCode === 'model_not_available' ||
      (status === 404 && /model/i.test(message))
    ) {
      const key =
        stage === 'research'
          ? 'HSAKAA_OPPORTUNITY_RESEARCH_MODEL'
          : 'HSAKAA_OPPORTUNITY_PLAN_MODEL';
      return result(
        'model_unavailable',
        `OpenAI model ${base.model ?? '(configured model)'} is unavailable for ${stageName}. Check project model access or set ${key} to a supported model available to this API key.`,
        false,
      );
    }
    if (status === 401)
      return result(
        'authentication_failed',
        'OpenAI authentication failed. Check the backend OPENAI_API_KEY and its project. Do not share your API key.',
        false,
      );
    if (status === 403)
      return result(
        'permission_denied',
        `OpenAI denied access during ${stageName}. Check the model, project permissions and API key restrictions.`,
        false,
      );
    if (
      [
        'insufficient_quota',
        'credit_balance_exhausted',
        'billing_hard_limit_reached',
        'billing_not_active',
      ].includes(upstreamCode ?? '')
    )
      return result(
        'provider_quota',
        'OpenAI reports an exhausted quota or billing limit. Check the API key’s billing project before retrying.',
        false,
      );
    if (status === 429)
      return result(
        'rate_limited',
        `OpenAI rate-limited ${stageName}. Wait for the rate limit to reset, then retry when eligible.`,
        true,
      );
    if (
      status === 408 ||
      status === 504 ||
      /timeout|timed out/i.test(name + ' ' + message)
    )
      return result(
        'provider_timeout',
        `OpenAI timed out during ${stageName}. No idea was published. Retry when eligible.`,
        true,
      );
    if (status !== undefined && status >= 500)
      return result(
        'provider_unavailable',
        `OpenAI returned HTTP ${status} during ${stageName}. Retry when the provider is available.`,
        true,
      );
    if (status === 400 || status === 422)
      return result(
        'invalid_provider_request',
        `OpenAI rejected the ${stageName} request${param ? ` (parameter: ${param})` : ''}. Check model compatibility and server diagnostics.`,
        false,
      );
    if (/Public market research did not complete/i.test(message))
      return result(
        'incomplete_response',
        'The research provider returned an incomplete response. No idea was published.',
        true,
      );
    if (/AI structured response did not complete/i.test(message)) {
      const responseId = safeIdentifier(
        message.match(/responseId=([a-zA-Z0-9_.:-]+)/)?.[1],
      );
      const incomplete = /max_output_tokens/.test(message);
      return {
        ...result(
          incomplete ? 'output_limit' : 'incomplete_response',
          incomplete
            ? 'The business plan exceeded the output token limit. No incomplete plan was saved. Retry when eligible.'
            : 'OpenAI returned an incomplete business plan. No incomplete plan was saved.',
          true,
        ),
        responseId,
      };
    }
    if (/AI structured response was (empty|not valid JSON)/i.test(message))
      return result(
        'invalid_plan_response',
        'The AI did not return a usable structured business plan. No incomplete plan was saved.',
        true,
      );
    if (
      /connection/i.test(name) ||
      ['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT'].includes(
        upstreamCode ?? '',
      )
    )
      return result(
        'provider_connection',
        `Could not connect to OpenAI during ${stageName}. Check backend network connectivity.`,
        true,
      );
    return result(
      'provider_request_failed',
      `The provider request failed during ${stageName}. See the diagnostic code and run ID in your backend logs.`,
      true,
    );
  }
  return result(
    'internal_failure',
    `Opportunity Studio failed while ${stageName}. Check MongoDB connectivity and the backend diagnostic log. No new idea was published.`,
    true,
  );
}
