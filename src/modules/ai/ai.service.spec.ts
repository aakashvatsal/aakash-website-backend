import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { AiService } from './ai.service';

describe('AiService', () => {
  let service: AiService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [AiService],
    })
      .useMocker((token) =>
        token === ConfigService
          ? {
              getOrThrow: jest.fn(() => 'test-openai-key'),
              get: jest.fn(() => undefined),
            }
          : { get: jest.fn() },
      )
      .compile();

    service = module.get<AiService>(AiService);
  });

  it('requests one bounded PNG image and rejects non-PNG provider results',async()=>{
    const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.alloc(24)]);
    const generate=jest.fn().mockResolvedValue({data:[{b64_json:png.toString('base64')}]});
    const client=(service as unknown as {openai:{images:{generate:typeof generate}}}).openai;
    client.images.generate=generate;
    const result=await service.generateCorporateImage('Public approved illustration','1536x1024');
    expect(result.bytes).toEqual(png);
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({model:'gpt-image-2.5-flare',n:1,size:'1536x1024',output_format:'png',quality:'medium'}),{maxRetries:0,timeout:180000});
    generate.mockResolvedValueOnce({data:[{b64_json:Buffer.from('not png').toString('base64')}]});
    await expect(service.generateCorporateImage('Test','1024x1024')).rejects.toThrow('PNG');
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('supports structured-response token and reasoning overrides', async () => {
    const create = jest.fn().mockResolvedValue({
      id: 'resp-1',
      model: 'gpt-test',
      status: 'completed',
      output_text: '{"ok":true}',
      incomplete_details: null,
      error: null,
      usage: null,
    });
    const openai = (
      service as unknown as {
        openai: { responses: { create: typeof create } };
      }
    ).openai;
    openai.responses.create = create;

    const result = await service.generateStructuredResponse<{ ok: boolean }>({
      name: 'test_schema',
      schema: {
        type: 'object',
        properties: { ok: { type: 'boolean' } },
        required: ['ok'],
        additionalProperties: false,
      },
      instructions: 'Return the test object.',
      input: '{}',
      reasoningEffort: 'low',
      maxOutputTokens: 12000,
    });

    expect(result.data).toEqual({ ok: true });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        reasoning: { effort: 'low' },
        max_output_tokens: 12000,
      }),
    );
  });

  it('reports incomplete structured output before attempting JSON parsing', async () => {
    const create = jest.fn().mockResolvedValue({
      id: 'resp-truncated',
      model: 'gpt-test',
      status: 'incomplete',
      output_text: '{"candidates":[{',
      incomplete_details: { reason: 'max_output_tokens' },
      error: null,
      usage: {
        input_tokens: 100,
        output_tokens: 2400,
        total_tokens: 2500,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 500 },
      },
    });
    const openai = (
      service as unknown as {
        openai: { responses: { create: typeof create } };
      }
    ).openai;
    openai.responses.create = create;

    await expect(
      service.generateStructuredResponse({
        name: 'test_schema',
        schema: { type: 'object' },
        instructions: 'Return JSON.',
        input: '{}',
      }),
    ).rejects.toThrow(
      'AI structured response did not complete: max_output_tokens.',
    );
  });
  it('grounds public chat in Aakash first-person voice and eligible read-book evidence', () => {
    const instructions = service['buildInstructions']({
      message: 'What did this book teach you?',
      mode: 'Library',
      scope: 'public',
      contextSections: ['PUBLIC READ BOOK EVIDENCE'],
    });

    expect(instructions).toContain("Speak in Aakash's first-person voice");
    expect(instructions).toContain('BOOK GROUNDING IS STRICT');
    expect(instructions).toContain('READING or COMPLETED');
    expect(instructions).toContain('Never invent a quote');
    expect(instructions).toContain('Do not refer to yourself as HSAKAA');
  });
  it('runs bounded public corporate research and retains only real HTTPS citations', async()=>{
    const create=jest.fn().mockResolvedValue({id:'research-1',model:'gpt-5-mini',status:'completed',output:[{type:'web_search_call',status:'completed'},{type:'message',content:[{type:'output_text',text:'A public finding.',annotations:[{type:'url_citation',url:'https://example.org/report',title:'Report',start_index:0,end_index:17},{type:'url_citation',url:'http://example.org/unsafe',title:'Unsafe',start_index:0,end_index:17}]}]}]});
    (service as any).openai.responses.create=create;
    const result=await service.searchCorporateResearch('{"brand":"8lete"}');
    expect(result.passages[0].citations).toEqual([{url:'https://example.org/report',title:'Report',start:0,end:17}]);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({tool_choice:'required',max_tool_calls:2,store:false}),{maxRetries:0,timeout:60000});
  });
  it('rejects uncited or incomplete research rather than approving model knowledge',async()=>{
    const create=jest.fn().mockResolvedValue({id:'r',status:'completed',output:[{type:'web_search_call',status:'completed'},{type:'message',content:[{type:'output_text',text:'An unsupported claim.',annotations:[]}]}]});
    (service as any).openai.responses.create=create;
    await expect(service.searchCorporateResearch('{}')).rejects.toThrow('No cited HTTPS source');
  });
});
