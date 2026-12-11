import { MediaStudioService } from './media-studio.service';
import { streamHistory } from './media-brand-intelligence';
import { StudioSlot } from './media-studio-policy';
describe('World A to Z cited research and shared topic memory',()=>{
  const slot:StudioSlot={id:'2026-12-10:instagram:carousel:1',date:'2026-12-10',platform:'instagram',format:'carousel',seriesKey:'world-a-to-z',seriesName:'World A to Z',countryEpisode:{number:2,country:'Albania',part:2}};
  it('researches the assigned country and part, shares prior topics and accounts usage',async()=>{
    const text='Documentary example only: an official reference supports this specific everyday cultural practice.';
    const searchCorporateResearch=jest.fn().mockResolvedValue({passages:[{text,citations:[{url:'https://example.org/source',title:'Test reference',start:55,end:75}]}],usage:{input_tokens:10,output_tokens:20}});
    const service=Object.create(MediaStudioService.prototype);service.ai={searchCorporateResearch};
    const reserve=jest.fn(),account=jest.fn();
    const result=await service.worldResearch(slot,[{seriesKey:'world-a-to-z',platform:'youtube',title:'Earlier episode'}],reserve,account);
    expect(reserve).toHaveBeenCalledTimes(1);expect(account).toHaveBeenCalledWith({input_tokens:10,output_tokens:20});
    expect(JSON.parse(searchCorporateResearch.mock.calls[0][0])).toMatchObject({country:'Albania',part:2,excludePreviouslyCoveredTopics:[{title:'Earlier episode'}]});
    expect(searchCorporateResearch.mock.calls[0][1]).toBe('world');expect(result).toEqual([{title:'Test reference',url:'https://example.org/source',facts:text}]);
  });
  it('fails closed with no usable citations',async()=>{
    const service=Object.create(MediaStudioService.prototype);service.ai={searchCorporateResearch:jest.fn().mockResolvedValue({passages:[],usage:null})};
    await expect(service.worldResearch(slot,[],()=>{},()=>{})).rejects.toThrow('no usable cited facts');
  });
  it('shares country history across platforms but keeps other series platform-specific',()=>{
    const history=[{seriesKey:'world-a-to-z',platform:'youtube',title:'Other platform country'},{seriesKey:'world-a-z',platform:'instagram',title:'Alias'},{seriesKey:'other',platform:'youtube',title:'Different series'}];
    expect(streamHistory(slot,history).map(h=>h.title)).toEqual(['Other platform country','Alias']);
    expect(streamHistory({...slot,seriesKey:'other'},history)).toEqual([]);
  });
});

it('retries missing citations once when budget permits and never substitutes uncited facts',async()=>{
  const service=Object.create(MediaStudioService.prototype);
  const text='A cited source describes a specific documented everyday cultural practice.';
  service.ai={searchCorporateResearch:jest.fn().mockRejectedValueOnce(new Error('No cited HTTPS source found')).mockResolvedValueOnce({passages:[{text,citations:[{url:'https://example.org/facts',title:'Reference',start:0,end:text.length}]}],usage:null})};
  const reserve=jest.fn();
  const result=await service.worldResearch({countryEpisode:{number:1,country:'Afghanistan',part:2},seriesKey:'world-a-to-z',platform:'instagram'},[],reserve,()=>{},()=>true);
  expect(reserve).toHaveBeenCalledTimes(2);
  expect(result).toEqual([{title:'Reference',url:'https://example.org/facts',facts:text}]);
  expect(JSON.parse(service.ai.searchCorporateResearch.mock.calls[1][0]).retryInstruction).toContain('actual URL citation');
});
