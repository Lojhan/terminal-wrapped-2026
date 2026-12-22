import {execFile} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {access} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {promisify} from 'node:util';

const run=promisify(execFile);
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const unavailable=reason=>({total:null,records:0,status:'unavailable',reason});

// Anthropic-style disjoint buckets. Reasoning and cache TTL breakdowns are
// already represented in these counters and must not be added a second time.
function buckets(u) {
  if(!u || !valid(u.input_tokens)||!valid(u.output_tokens)) return null;
  const terms=[u.input_tokens,u.output_tokens,u.cache_read_input_tokens??0,u.cache_creation_input_tokens??0];
  return terms.every(valid)?terms.reduce((a,b)=>a+b,0):null;
}
export function claudeMeter(year) {
  const seen=new Map(); let skipped=0;
  return {
    record(r) {
      const m=r?.message;
      if(r?.type!=='assistant'||m?.role!=='assistant'||!m.usage||r.isApiErrorMessage||m.model==='<synthetic>')return;
      const date=new Date(r.timestamp);
      if(!Number.isFinite(+date)){skipped++;return;}
      if(date.getFullYear()!==+year)return;
      const n=buckets(m.usage);
      if(typeof m.id!=='string'||!m.id||n===null){skipped++;return;}
      seen.set(m.id,Math.max(seen.get(m.id)??0,n));
    },
    finish(incomplete=false) {
      if(!seen.size && !skipped && !incomplete)return unavailable('no dated response usage found');
      let total=0;for(const n of seen.values())total+=n;
      return {total:seen.size?total:null,records:seen.size,status:skipped||incomplete?'partial':'recorded'};
    }
  };
}

export async function openCodeMeter({db,year}){
  try{await access(db);}catch(e){return unavailable(e.code==='ENOENT'?'no local database':'database not readable');}
  const start=new Date(+year,0,1).getTime(),end=new Date(+year+1,0,1).getTime();
  if(!Number.isFinite(start)||!Number.isFinite(end))return unavailable('invalid year');
  // Only aggregate assistant messages, never session rollups or message parts.
  const sql=`WITH assistant AS (
    SELECT json_extract(data,'$.tokens.total') AS n,
      lower(coalesce(json_extract(data,'$.modelID'),'')) AS model
    FROM message WHERE json_extract(data,'$.role')='assistant'
      AND coalesce(json_extract(data,'$.time.created'),time_created) >= ${start}
      AND coalesce(json_extract(data,'$.time.created'),time_created) < ${end}
  ) SELECT count(*) AS all_rows,count(CASE WHEN typeof(n)='integer' AND n>=0 THEN 1 END) AS records,
    sum(CASE WHEN typeof(n)='integer' AND n>=0 THEN n ELSE 0 END) AS total,
    sum(CASE WHEN typeof(n)='integer' AND n>=0 AND (model LIKE 'grok-%' OR model LIKE '%/grok-%') THEN n ELSE 0 END) AS grok
    FROM assistant`;
  try{
    const {stdout}=await run('sqlite3',['-init','/dev/null','-readonly','-json',db,sql],{timeout:30000,maxBuffer:65536});
    const [r]=JSON.parse(stdout);
    if(!r.all_rows)return unavailable('no assistant records in year');
    return {total:r.records?r.total:null,records:r.records,status:r.records<r.all_rows?'partial':'recorded',
      withoutReportedTotal:r.all_rows-r.records,grokModelTokens:r.grok??0};
  }catch{return unavailable('sqlite3 missing or database schema unreadable');}
}

// Explicit opt-in: Grok's documented headless JSONL `usage` events. Files
// may also contain result/session totals; ignore them to avoid duplication.
export async function grokMeter({files=[],year}){
  if(!files.length)return unavailable('no standalone Grok usage export supplied');
  const seen=new Map();let skipped=0,undated=0;
  for(const path of files){
    try {
      const stream=createReadStream(path,{encoding:'utf8'});
      for await(const line of createInterface({input:stream,crlfDelay:Infinity})){
        if(!line.trim())continue;
        let r;try{r=JSON.parse(line);}catch{skipped++;continue;}
        if(r?.type!=='usage')continue;
        if(r.timestamp!=null) {
          const y=new Date(r.timestamp).getFullYear();
          if(!Number.isFinite(y)){skipped++;continue;}
          if(y!==+year)continue;
        }
        const n=buckets(r.usage);
        if(!r.messageId||typeof r.messageId!=='string'||n===null){skipped++;continue;}
        if(!seen.has(r.messageId)&&!r.timestamp)undated++;
        seen.set(r.messageId,Math.max(n,seen.get(r.messageId)??0));
      }
    }catch{skipped++;}
  }
  let total=0;for(const n of seen.values())total+=n;
  return {total:seen.size?total:null,records:seen.size,undated,status:skipped?'partial':seen.size?'recorded':'unavailable'};
}
