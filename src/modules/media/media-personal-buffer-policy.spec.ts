import { personalMetrics, personalPromotion, personalLearning, personalRanks, personalCorporateChannelIds, PersonalHistory } from './media-personal-buffer-policy';
const now=Date.parse('2026-12-10T12:00:00Z');
const fixture=(i:number,over:Partial<PersonalHistory>={}):PersonalHistory=>({
  _id:String(i),postId:String(i),organizationId:'org',channelId:'personal',platform:'instagram',format:'reel',
  sentAt:new Date(now-4*86400000).toISOString(),text:`Original ${i}`,
  metrics:{shares:i===4?40:10,reach:1000},
  metricsUpdatedAt:new Date(now-86400000).toISOString(),observedAt:new Date(now).toISOString(),...over,
});
describe('personal Buffer recommendations',()=>{
  it('preserves missing vs zero and rejects invalid metrics',()=>{
    expect(personalMetrics([{type:'reach',value:100},{type:'likes',value:0},{type:'views',value:-1},{type:'unknown',value:3}])).toEqual({reach:100,likes:0});
  });
  it('requires five comparable observations and recommends an outperformer',()=>{
    const rows=Array.from({length:5},(_,i)=>fixture(i));
    expect(personalPromotion(rows.slice(0,4),now)).toHaveLength(0);
    expect(personalPromotion(rows,now)[0]).toMatchObject({postId:'4',ratio:4,sample:5});
  });
  it('does not mix channels or formats or measurement windows',()=>{
    const rows=Array.from({length:4},(_,i)=>fixture(i));
    expect(personalRanks([...rows,fixture(4,{channelId:'other'})])).toHaveLength(0);
    expect(personalRanks([...rows,fixture(4,{format:'story'})])).toHaveLength(0);
    expect(personalRanks([...rows,fixture(4,{metricsUpdatedAt:new Date(now-4*86400000+3600000).toISOString()})])).toHaveLength(0);
  });
  it('does not treat zero or missing metrics as poor results',()=>{
    const rows=Array.from({length:4},(_,i)=>fixture(i));
    expect(personalRanks([...rows,fixture(4,{metrics:{shares:0,reach:1000}})])).toHaveLength(0);
  });
  it('gives only same-format writing examples',()=>{
    const rows=Array.from({length:5},(_,i)=>fixture(i));
    expect(personalLearning(rows,'instagram','reel').high[0].excerpt).toBe('Original 4');
    expect(personalLearning(rows,'instagram','carousel').high).toHaveLength(0);
  });
  it('recommends recreating expired stories rather than boosting the expired post',()=>{
    const rows=Array.from({length:5},(_,i)=>fixture(i,{format:'story',metricsUpdatedAt:new Date(now-4*86400000+3600000).toISOString()}));
    expect(personalPromotion(rows,now)[0].action).toMatch(/Recreate/);
  });
  it('excludes configured corporate channels',()=>{
    const key='HSAKAA_CORPORATE_8LETE_BUFFER_INSTAGRAM_CHANNEL_ID';
    const old=process.env[key];
    try{process.env[key]='company-channel';expect(personalCorporateChannelIds().has('company-channel')).toBe(true);}
    finally{if(old===undefined)delete process.env[key];else process.env[key]=old;}
  });

});
