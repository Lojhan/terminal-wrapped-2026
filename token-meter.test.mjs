import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {claudeMeter,openCodeMeter,grokMeter} from './token-meter.mjs';

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'token-fixture-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));return dir;
}
const usage={input_tokens:100,cache_read_input_tokens:60,cache_creation_input_tokens:10,output_tokens:30,reasoning_tokens:20};
const stamp=new Date(2026,5,1).toISOString();
test('Claude counts disjoint buckets once per response, not transcript fragments',()=>{
  const meter=claudeMeter(2026);
  const row={type:'assistant',timestamp:stamp,message:{id:'response',role:'assistant',model:'example',usage}};
  meter.record({...row,message:{...row.message,usage:{...usage,output_tokens:1}}});
  meter.record(row);meter.record(row);
  meter.record({...row,message:{...row.message,id:'skip',model:'<synthetic>'}});
  meter.record({...row,timestamp:'2025-06-01',message:{...row.message,id:'old'}});
  meter.record({...row,isApiErrorMessage:true});
  assert.deepEqual(meter.finish(),{total:200,records:1,status:'recorded'});
});
test('Grok accepts only usage events, never doubles reasoning or result totals',async t=>{
  const dir=await fixture(t),path=join(dir,'grok.jsonl');
  const row={type:'usage',messageId:'resp_test',usage};
  await writeFile(path,[row,row,{...row,messageId:'old',timestamp:'2025-06-01'},
    {type:'result',usage},{...row,messageId:'new',timestamp:stamp}].map(r=>JSON.stringify(r)).join('\n'));
  assert.deepEqual(await grokMeter({files:[path,path],year:2026}),{total:400,records:2,status:'recorded',undated:1});
  assert.equal((await grokMeter({year:2026})).total,null);
});
test('OpenCode counts explicit message totals, not parts or subsets',async t=>{
  const dir=await fixture(t),db=join(dir,'example.db');
  try{execFileSync('sqlite3',['-version'],{stdio:'ignore'});}catch{t.skip('sqlite3 unavailable');return;}
  const ms=Date.parse(stamp);
  const rows=[
    [ms,{role:'assistant',tokens:{total:100,output:80,reasoning:20},modelID:'x-ai/grok-4'}],
    [ms,{role:'assistant',tokens:{input:20}}],
    [ms,{role:'user',tokens:{total:1000}}],
    [ms,{role:'assistant',time:{created:ms-366*86400000},tokens:{total:300}}]
  ];
  rows[0][1].time={created:ms,completed:ms+1};
  rows.push(rows[0]);
  execFileSync('sqlite3',[db,`CREATE TABLE message(id INTEGER PRIMARY KEY,session_id TEXT,time_created INTEGER,data TEXT);`+
    rows.map(([t,r],i)=>`INSERT INTO message VALUES(NULL,'s${i}',${t},'${JSON.stringify(r)}');`).join('')+
    `INSERT INTO message VALUES(NULL,'corrupt',${ms},'not-json');`]);
  assert.deepEqual(await openCodeMeter({db,year:2026}),{total:100,records:1,status:'partial',withoutReportedTotal:2,grokModelTokens:100});
});
test('date-only means calendar date, and dated Grok copies override an undated export',async t=>{
  const meter=claudeMeter(2026);
  for(const [i,timestamp] of ['2026-01-01','2027-01-01',null].entries())
    meter.record({type:'assistant',timestamp,message:{id:String(i),role:'assistant',usage}});
  assert.deepEqual(meter.finish(),{records:1,total:200,status:'partial'});
  const dir=await fixture(t),p=join(dir,'mixed.jsonl'),r={type:'usage',messageId:'x',usage};
  await writeFile(p,[r,{...r,timestamp:'2025-12-31'}].map(r=>JSON.stringify(r)).join('\n'));
  assert.equal((await grokMeter({files:[p],year:2026})).total,null);
});

test('CLI uses local meters once; explicit shell files bypass usage discovery',async t=>{
  const home=await fixture(t),root=join(home,'.claude'),dir=join(root,'projects','p');
  await mkdir(dir,{recursive:true});
  const message={type:'assistant',timestamp:stamp,message:{role:'assistant',id:'resp',usage,content:[]}};
  await writeFile(join(dir,'one.jsonl'),JSON.stringify(message));
  const history=join(home,'.bash_history');await writeFile(history,'git log\n');
  const env={...process.env,HOME:home,CLAUDE_CONFIG_DIR:root,CODEX_HOME:join(home,'.codex'),XDG_DATA_HOME:join(home,'data')};
  const cli=fileURLToPath(new URL('./cli.mjs',import.meta.url));
  const run=(...args)=>JSON.parse(execFileSync(process.execPath,[cli,'--json',...args],{env}));
  assert.equal(run().usage.total,200);
  assert.equal(run('--file',history).usage,undefined);
  assert.equal(run('--no-tokens').usage,undefined);
});
