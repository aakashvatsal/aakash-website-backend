/** Validate current membership separately from identity in the broker master. */
export type IndexMember={symbol:string;isin:string};
export type IndexSnapshot={at:number;symbols:string[];local?:boolean;provider?:string;sourceAt?:string|null;memberCount?:number;matchedCount?:number};
const obj=(x:unknown):Record<string,unknown>=>x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{};
export function validateIndexMembers(rows:IndexMember[],ids:Map<string,string>){
 if(![500,501].includes(rows.length)||new Set(rows.map(r=>r.symbol)).size!==rows.length||new Set(rows.map(r=>r.isin)).size!==rows.length||rows.some(r=>! /^[A-Z0-9][A-Z0-9&.-]{0,29}$/.test(r.symbol)||!/^INE[A-Z0-9]{9}$/.test(r.isin)))throw new Error('Expected 500 or 501 unique constituent identities');
 const symbols=rows.filter(r=>ids.get(r.symbol)===r.isin).map(r=>r.symbol);
 if(symbols.length<Math.ceil(rows.length*.9))throw new Error(`Incomplete index identity match (${symbols.length} of ${rows.length})`);
 return {symbols,memberCount:rows.length,matchedCount:symbols.length};
}
export function parseIndiaApiIndex(raw:unknown,now=Date.now()){
 const root=obj(raw),data=obj(root.data),source=obj(obj(root.meta).source);
 if(data.id!=='nifty-500'||!Array.isArray(data.members)||data.count!==data.members.length)throw new Error('Unexpected Nifty 500 API response');
 const date=typeof source.retrieved==='string'?source.retrieved:'';const age=now-Date.parse(date);
 if(!Number.isFinite(age)||age<0||age>14*86400000)throw new Error('Index API source date missing or stale (>14 days)');
 const rows=data.members.map(x=>{const m=obj(x);if(m.series!=='EQ'||typeof m.symbol!=='string'||typeof m.isin!=='string')throw new Error('Unexpected constituent identity');return {symbol:m.symbol,isin:m.isin};});
 return {rows,sourceAt:date};
}

/** DalalOS documented REST contract. Never mistake a 500-row truncation for a complete 501-member index. */
export function parseDalalOsIndex(raw:unknown,now=Date.now()){
 const root=obj(raw),data=obj(root.data),metadata=obj(data.membership_metadata);
 if(root.status!=='success'||root.stale!==false||root.source!=='niftyindices'||data.index!=='NIFTY 500'||!Array.isArray(data.constituents)||data.count!==data.constituents.length||metadata.publication_state!=='published'||metadata.published_member_count!==data.count||metadata.expected_member_count!==data.count||metadata.last_source_attempt_status!=='published')throw new Error('DalalOS membership incomplete, stale or not published');
 // The documented publication timestamp has no timezone; use its calendar date conservatively.
 const published=typeof metadata.published_at==='string'?metadata.published_at:'';
 const date=/^\d{4}-\d{2}-\d{2}(?:[ T]|$)/.test(published)?published.slice(0,10):'';
 const timestamp=Date.parse(date+'T00:00:00Z');
 const fetched=typeof root.cached_at==='string'?Date.parse(root.cached_at):NaN;
 if(!Number.isFinite(timestamp)||new Date(timestamp).toISOString().slice(0,10)!==date||timestamp>now||now-timestamp>14*86400000||!Number.isFinite(fetched)||fetched>now||now-fetched>14*86400000)throw new Error('DalalOS publication or cache date missing, future or stale (>14 days)');
 const rows=data.constituents.map(x=>{const m=obj(x);if(typeof m.nse_symbol!=='string'||typeof m.isin!=='string')throw new Error('DalalOS constituent identity missing');return {symbol:m.nse_symbol,isin:m.isin};});
 return {rows,sourceAt:date};
}
