import {execFile} from 'node:child_process';
import {createReadStream} from 'node:fs';
import {access} from 'node:fs/promises';
import {createInterface} from 'node:readline';
import {promisify} from 'node:util';
import {resolve} from 'node:path';

const run=promisify(execFile);
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const unavailable=reason=>({total:null,records:0,status:'unavailable',reason});
function localYear(stamp) {
  if(typeof stamp!=='string')return NaN;
  if(/^\d{4}-\d\d-\d\d$/.test(stamp)&& Number.isFinite(Date.parse(stamp)))return +stamp.slice(0,4);
  return /T.*(?:Z|[+-]\d\d:\d\d)$/i.test(stamp)?new Date(stamp).getFullYear():NaN;
}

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
      const y=localYear(r.timestamp);
      if(!Number.isFinite(y)){skipped++;return;}
      if(y!==+year)return;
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
  const jan=y=>{const d=new Date(2000,0,1);return d.setFullYear(y);};
  const start=jan(+year),end=jan(+year+1);
  if(!Number.isFinite(start)||!Number.isFinite(end))return unavailable('invalid year');
  // Only aggregate assistant messages, never session rollups or message parts.
  const sql=`WITH safe AS (
    SELECT id,session_id,time_created,CASE WHEN json_valid(data) THEN data ELSE '{}' END AS d FROM message
  ), rows AS (
    SELECT *, d->>'$.tokens.total' AS raw, d->>'$.modelID' AS model,
      CASE WHEN typeof(d->>'$.time.created') IN ('integer','real') AND d->>'$.time.created'>0
        THEN d->>'$.time.created' ELSE time_created END AS stamp
    FROM safe WHERE d='{}' OR d->>'$.role'='assistant'
  ), per_session AS (
    SELECT CASE WHEN d->>'$.time.completed'>0 AND d->>'$.time.created'>0
      THEN json_remove(d,'$.id','$.sessionID','$.parentID') ELSE id END AS identity,
      session_id,model,CASE WHEN typeof(raw) IN ('real','integer') AND raw>=0 AND raw=cast(raw AS integer)
        THEN cast(raw AS integer) END AS n,count(*) AS copies
    FROM rows WHERE stamp>=${start} AND stamp<${end} GROUP BY identity,session_id,model,n
  ), dedup AS (
    SELECT model,n,max(copies) AS copies FROM per_session GROUP BY identity,model,n
  ) SELECT coalesce(sum(copies),0) AS all_rows,coalesce(sum(CASE WHEN n IS NOT NULL THEN copies END),0) AS records,
    sum(n*copies) AS total,sum(CASE WHEN lower(model) LIKE 'grok-%' OR lower(model) LIKE '%/grok-%' THEN n*copies END) AS grok FROM dedup`;
  try{
    const {stdout}=await run('sqlite3',['-init','/dev/null','-readonly','-json',resolve(db),sql],{timeout:30000,maxBuffer:65536});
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
  const seen=new Map();let skipped=0,undated=0,failedFiles=0;
  for(const path of files){
    try {
      const stream=createReadStream(path,{encoding:'utf8'});
      for await(const line of createInterface({input:stream,crlfDelay:Infinity})){
        if(!line.trim())continue;
        let r;try{r=JSON.parse(line);}catch{skipped++;continue;}
        if(r?.type!=='usage')continue;
        let y=null;
        if(Object.hasOwn(r,'timestamp')) {
          y=localYear(r.timestamp);
          if(!Number.isFinite(y)){skipped++;continue;}
        }
        const n=buckets(r.usage);
        if(!r.messageId||typeof r.messageId!=='string'||n===null){skipped++;continue;}
        const old=seen.get(r.messageId);
        const conflict=old?.conflict || (y!==null && old?.year!=null && old.year!==y);
        seen.set(r.messageId,{n:Math.max(n,old?.n??0),year:y??old?.year??null,conflict});
      }
    }catch{failedFiles++;skipped++;}
  }
  let total=0,records=0;for(const row of seen.values()){
    if(row.conflict){skipped++;continue;}
    if(row.year!==null && row.year!==+year)continue;
    if(row.year===null)undated++;
    total+=row.n;records++;
  }
  if(!records&&!skipped)return unavailable('no eligible usage events in selected year');
  return {total:records?total:null,records,undated,status:skipped?'partial':'recorded',...(failedFiles?{failedFiles}:{})};
}
