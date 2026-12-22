import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {execFileSync} from 'node:child_process';
import { codexMeter } from './codex-meter.mjs';

const meta = (id, extra) => ({ type: 'session_meta', timestamp: jan, payload: { id, timestamp: jan, ...extra } });
const event = (timestamp, total_tokens) => ({
  timestamp, type: 'event_msg', payload: { type: 'token_count', info: {
    total_token_usage: { total_tokens, input_tokens: 9 },
    last_token_usage: { total_tokens: 500 },
  } },
});
const jan = new Date(2026,0,1).toISOString();

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'codex-meter-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return {
    meter: () => codexMeter({ root, year: 2026 }),
    async put(dir, name, rows) {
      await mkdir(join(root, dir), { recursive: true });
      await writeFile(join(root, dir, `rollout-${name}.jsonl`),
        rows.map(row => JSON.stringify(row)).join('\n'));
    },
  };
}

test('Local-year deltas use prior-year baseline and collapse repeated snapshots and copies', async t => {
  const f = await fixture(t);
  const before = new Date(2026,0,1,0,0,-1).toISOString();
  const rows = [{ ...meta('a', {timestamp:before}), timestamp:before }, event(before, 80),
    event(jan, 100), event(jan, 100), event(new Date(2027,0,1).toISOString(), 120)];
  await f.put('sessions/2026/01', 'a', rows);
  await f.put('archived_sessions', 'copy', rows);
  assert.deepEqual(await f.meter(), { total: 20, status: 'recorded', records: 1 });
});

test('forked history and contradictory copies do not inflate independent usage', async t => {
  const f = await fixture(t);
  await f.put('sessions', 'a', [meta('a'), event(jan, 60)]);
  await f.put('sessions', 'fork', [meta('b', { forked_from_id: 'a' }), event(jan, 65)]);
  await f.put('sessions', 'c', [meta('c'), event(jan, 5)]);
  await f.put('archived_sessions', 'c', [meta('c'), event(jan, 10)]);
  assert.deepEqual(await f.meter(), { total: 60, status: 'partial', records: 1 });
});

test('absent logs are unavailable; counter resets and missing totals are partial', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.meter(), { total: null, status: 'unavailable', records: 0 });
  await f.put('sessions', 'a', [meta('a'), event(jan, 20), event(jan, 5)]);
  await f.put('sessions', 'b', [meta('b'), event(jan, undefined)]);
  assert.deepEqual(await f.meter(), { total: null, status: 'partial', records: 0 });
});

test('creation uses qualified payload then envelope; unknown creation needs a baseline or exact increment', async t => {
  const f = await fixture(t);
  const unknown = id => ({ ...meta(id, {timestamp:'2026-01-01'}), timestamp:undefined });
  await f.put('sessions','fallback',[meta('a',{timestamp:'invalid'}),event(jan,12)]);
  await f.put('sessions','unknown',[unknown('b'),event(jan,10),event(jan,14)]);
  await f.put('sessions','exact',[unknown('c'),event(jan,500)]);
  await f.put('sessions','baseline',[unknown('d'),event(jan,0),event(jan,6)]);
  assert.deepEqual(await f.meter(),{total:522,records:4,status:'partial'});
});

for (const reverse of [false,true]) test(`attribution conflicts exclude both copies (reverse=${reverse})`, async t => {
  const f = await fixture(t);
  const rows = [meta('a'),{...meta('a',{timestamp:undefined}),timestamp:undefined}];
  if (reverse) rows.reverse();
  await f.put('sessions','a',[rows[0],event(jan,3)]);
  await f.put('archived_sessions','a',[rows[1],event(jan,3)]);
  assert.deepEqual(await f.meter(),{total:null,records:0,status:'partial'});
});

test('complete prior-year fork does not taint parent; initial zero is not usage', async t => {
  const f = await fixture(t);
  const old = new Date(2025,11,1).toISOString();
  const oldMeta = id => ({...meta(id,{timestamp:old}),timestamp:old});
  await f.put('sessions','parent',[oldMeta('a'),event(old,5),event(jan,12)]);
  const child = oldMeta('b');
  child.payload.forked_from_id = 'a';
  await f.put('sessions','fork',[oldMeta('a'),event(old,5),child]);
  await f.put('sessions','zero',[meta('z'),event(jan,0)]);
  assert.deepEqual(await f.meter(),{total:7,records:1,status:'recorded'});
});

test('depth failure does not discard sibling subtrees', async t => {
  const f = await fixture(t);
  await f.put('sessions'+'/a'.repeat(33),'deep',[meta('deep'),event(jan,20)]);
  await f.put('sessions/b','ok',[meta('ok'),event(jan,7)]);
  assert.deepEqual(await f.meter(),{total:7,records:1,status:'partial'});
});

test('compressed archive and a missing optional decoder',async t=>{
  const root=await mkdtemp(join(tmpdir(),'codex-zst-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  let data;
  try {data=execFileSync('zstd',['-qc'],{input:[meta('a'),event(jan,42)].map(r=>JSON.stringify(r)).join('\n')});}
  catch {t.skip('zstd unavailable');return;}
  await mkdir(join(root,'archived_sessions'));
  await writeFile(join(root,'archived_sessions','rollout-one.jsonl.zst'),data);
  assert.deepEqual(await codexMeter({root,year:2026}),{status:'recorded',records:1,total:42});
  const saved=process.env.PATH;
  try {process.env.PATH=root;assert.equal((await codexMeter({root,year:2026})).status,'partial');}
  finally {process.env.PATH=saved;}
});
