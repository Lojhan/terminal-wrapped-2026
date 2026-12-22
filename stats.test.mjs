import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze} from './stats.mjs';

test('combos follow adjacent shell stages, not quoted separator characters',async()=>{
  const r=await analyze(`cd src && git diff | grep 'x || y' || echo no`);
  assert.deepEqual({...r.combos},{'cd && git':1,'git | grep':1,'grep || echo':1});
});

test('escaped quotes inside shell scripts preserve literal pipes',async()=>{
  const r=await analyze(String.raw`sh -c "echo \"a | b\""; \git status`);
  assert.equal(r.pipes,0); assert.equal(r.git.status,1);
});

test('counts both chain branches, pipe stages, global Git options, not quoted operators',async()=>{
  const r = await analyze(`cd dir && git -C dir -c key=value log | grep 'a|b && c' | head; git status || true`);
  assert.deepEqual([r.mentions,r.and,r.or,r.pipes,r.combined],[6,1,1,2,1]);
  assert.deepEqual({...r.git},{log:1,status:1});
  assert.deepEqual({...r.pairs},{'git | grep':1,'grep | head':1});
});
test('literal inner scripts and command substitutions, never arbitrary labels or heredoc text',async()=>{
  const r = await analyze("sh -lc 'git diff | cat'; echo $(git status); secret-name secret-value; cat <<'EOF'\ngit push | secret\nEOF");
  assert.equal(r.mentions,7);
  assert.deepEqual({...r.git},{diff:1,status:1});
  assert.doesNotMatch(JSON.stringify(r),/secret/);
  assert.equal((await analyze("git commit '")).skipped,1);
});
