import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze} from './stats.mjs';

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
