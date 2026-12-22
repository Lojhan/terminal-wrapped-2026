import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {execFileSync} from 'node:child_process';
import { codexMeter } from './codex-meter.mjs';

const meta = (id, extra) => ({ type: 'session_meta', payload: { id, ...extra } });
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
  const rows = [meta('a'), event(new Date(2026,0,1,0,0,-1).toISOString(), 80),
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
