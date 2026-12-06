import { MediaStudioService, studioAttemptSettings } from './media-studio.service';
import { studioAddDays, studioLocalDate } from './media-studio-policy';

describe('Studio weekly generation coordinator',()=>{
  const create=()=>new MediaStudioService({} as any,{} as any,{} as any,{} as any,{} as any,{} as any,{} as any,{} as any);
  const wait=()=>new Promise<void>(resolve=>setImmediate(resolve));
  it('increases output tokens after truncation and stays within AI service caps',()=>{
    expect(studioAttemptSettings('story',0)).toEqual({maxOutputTokens:4000,reasoningEffort:'low'});
    expect(studioAttemptSettings('story',1).maxOutputTokens).toBe(6000);
    expect(studioAttemptSettings('story',2).maxOutputTokens).toBe(8000);
    expect(studioAttemptSettings('long_video',2)).toEqual({maxOutputTokens:12000,reasoningEffort:'low'});
  });
  it('runs exactly seven dates sequentially, forwards rewrite, and reports failures',async()=>{
    const service=create();const today=studioLocalDate();
    const generate=jest.spyOn(service,'generateDate').mockImplementation(async(date)=>{
      if(date===studioAddDays(today,1))throw new Error('upstream unavailable');
      return {date,status:'complete',total:1,ready:1,written:1,unfinished:0};
    });
    expect(service.generationStatus()).toEqual({job:null});
    const job=service.startGeneration(undefined,true);
    expect(job.status).toBe('running');
    expect(()=>service.startGeneration()).toThrow('already running');
    await wait();
    expect(job.status).toBe('finished');
    expect(job.dates).toEqual(Array.from({length:7},(_,i)=>studioAddDays(today,i)));
    expect(generate.mock.calls).toEqual(job.dates.map(date=>[date,true]));
    expect(job.results[1]).toMatchObject({status:'error',error:'upstream unavailable'});
    expect(job.results).toHaveLength(7);
    expect(service.generationStatus().job?.id).toBe(job.id);
  });
  it('generates only the selected date in fill or rewrite mode',async()=>{
    const service=create();const date=studioAddDays(studioLocalDate(),2);
    const generate=jest.spyOn(service,'generateDate').mockResolvedValue({date,status:'complete'});
    const job=service.startGeneration(date,false);await wait();
    expect(job.dates).toEqual([date]);expect(generate).toHaveBeenCalledWith(date,false);
    service.startGeneration(date,true);await wait();
    expect(generate).toHaveBeenLastCalledWith(date,true);expect(generate).toHaveBeenCalledTimes(2);
  });
});
