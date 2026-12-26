import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import {
  opportunityModel,
  describeOpportunityFailure,
} from './opportunity-provider-errors';
import { OpportunityResearchProvider } from './opportunity-research.provider';

jest.mock('openai', () => ({ __esModule: true, default: jest.fn() }));

describe('Opportunity Studio provider migration and diagnostics', () => {
  it('uses Terra for both stages and migrates stale GPT-5 mini aliases without changing global configuration', () => {
    const config = new ConfigService({
      OPENAI_MODEL: 'unrelated-global-model',
      HSAKAA_OPPORTUNITY_RESEARCH_MODEL: 'gpt-5-mini',
      HSAKAA_OPPORTUNITY_PLAN_MODEL: 'gpt-5-mini-2025-08-07',
    });
    expect(opportunityModel(config, 'research')).toBe('gpt-6.1-terra');
    expect(opportunityModel(config, 'planning')).toBe('gpt-6.1-terra');
    expect(config.get('OPENAI_MODEL')).toBe('unrelated-global-model');
    expect(
      opportunityModel(
        new ConfigService({ HSAKAA_OPPORTUNITY_PLAN_MODEL: 'gpt-6.2-sol' }),
        'planning',
      ),
    ).toBe('gpt-6.2-sol');
  });
  it('calls the replacement model with mandatory public web search and retains actual citation annotations', async () => {
    const text = 'A synthetic source documents buyer demand.';
    const create = jest.fn().mockResolvedValue({
      status: 'completed',
      id: 'resp_fixture',
      model: 'gpt-6.1-terra',
      usage: { total_tokens: 100 },
      output: [
        { type: 'web_search_call', status: 'completed' },
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text,
              annotations: [
                {
                  type: 'url_citation',
                  url: 'https://example.org/report',
                  title: 'Synthetic evidence',
                  start_index: 0,
                  end_index: text.length,
                },
              ],
            },
          ],
        },
      ],
    });
    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({
      responses: { create },
    }));
    const provider = new OpportunityResearchProvider(
      new ConfigService({
        OPENAI_API_KEY: 'test-only',
        HSAKAA_OPPORTUNITY_RESEARCH_MODEL: 'gpt-5-mini',
      }),
    );
    const result = await provider.research('Synthetic test');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-6.1-terra',
        tools: [{ type: 'web_search', search_context_size: 'medium' }],
        tool_choice: 'required',
        store: false,
      }),
      { timeout: 120000, maxRetries: 0 },
    );
    expect(result.completed).toBe(true);
    expect(result.sources).toEqual([
      expect.objectContaining({
        id: 'S01',
        url: 'https://example.org/report',
        excerpt: text,
      }),
    ]);
  });
  it('keeps evidence from separate cited passages of the same public URL without inflating the source count', async () => {
    const first = 'Source documents a buyer problem.';
    const second = 'Source also documents a named alternative and its price.';
    const text = first + ' '.repeat(1500) + second;
    const annotation = (start_index: number, end_index: number) => ({
      type: 'url_citation',
      url: 'https://example.org/report',
      title: 'Synthetic report',
      start_index,
      end_index,
    });
    const create = jest.fn().mockResolvedValue({
      status: 'completed',
      id: 'resp_test',
      model: 'gpt-6.1-terra',
      output: [
        { type: 'web_search_call', status: 'completed' },
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text,
              annotations: [
                annotation(0, first.length),
                annotation(text.length - second.length, text.length),
              ],
            },
          ],
        },
      ],
    });
    (OpenAI as unknown as jest.Mock).mockImplementation(() => ({
      responses: { create },
    }));
    const provider = new OpportunityResearchProvider(
      new ConfigService({ OPENAI_API_KEY: 'test-only' }),
    );
    const result = await provider.research('Synthetic research');
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].excerpt).toContain(first);
    expect(result.sources[0].excerpt).toContain(second);
  });
  it('retains safe status, model, request ID and stage for unavailable models but not the raw provider error', () => {
    const exception = Object.assign(
      new Error('Invalid model. private data: sk-test-secret'),
      { status: 404, code: 'model_not_found', request_id: 'req_fixture' },
    );
    const failure = describeOpportunityFailure(
      exception,
      'research',
      'gpt-6.1-terra',
    );
    expect(failure).toMatchObject({
      stage: 'research',
      model: 'gpt-6.1-terra',
      status: 404,
      code: 'model_unavailable',
      requestId: 'req_fixture',
      retryable: false,
    });
    expect(JSON.stringify(failure)).not.toContain('sk-test-secret');
  });
  it.each([
    [401, 'invalid_api_key', 'authentication_failed'],
    [403, null, 'permission_denied'],
    [429, 'insufficient_quota', 'provider_quota'],
    [429, 'credit_balance_exhausted', 'provider_quota'],
    [429, 'rate_limit_exceeded', 'rate_limited'],
    [400, 'invalid_json_schema', 'invalid_provider_request'],
    [503, null, 'provider_unavailable'],
  ])('classifies HTTP %s / %s', (status, code, expected) => {
    expect(
      describeOpportunityFailure(
        Object.assign(new Error('private content'), { status, code }),
        'planning',
        'gpt-6.1-terra',
      ),
    ).toMatchObject({ stage: 'planning', code: expected, status });
  });
  it('classifies timeouts, output limits, internal persistence and hard budget separately', () => {
    expect(
      describeOpportunityFailure(new Error('Request timed out'), 'research')
        .code,
    ).toBe('provider_timeout');
    expect(
      describeOpportunityFailure(
        new Error(
          'AI structured response did not complete: max_output_tokens. responseId=resp_fixture',
        ),
        'planning',
      ),
    ).toMatchObject({ code: 'output_limit', responseId: 'resp_fixture' });
    expect(
      describeOpportunityFailure(new Error('database problem'), 'saving').code,
    ).toBe('internal_failure');
    expect(
      describeOpportunityFailure(
        new Error('budget'),
        'research',
        undefined,
        true,
      ).code,
    ).toBe('ai_budget_reached');
  });
});
