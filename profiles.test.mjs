import test from 'node:test';
import assert from 'node:assert/strict';
import { profileFor } from './profiles.mjs';

test('persona ties use declaration order; label ties use lexical order', () => {
  const combos = {'git || jq':1, 'jq && git':1, 'git && jq':1, 'jq || git':1};
  const a = profileFor({commands:{jq:1, git:1}, combos});
  assert.equal(a.name, 'Branch Manager');
  assert.equal(a.topCommand, 'git');
  assert.equal(a.topCombo, 'git && jq');
  assert.deepEqual(profileFor({commands:{git:1, jq:1}, combos:Object.fromEntries(Object.entries(combos).reverse())}), a);
});

test('signature tools outweigh boilerplate; a pipe can flip the outcome', () => {
  const commands = {cd:5, git:2, curl:1, jq:1};
  assert.equal(profileFor({commands}).name, 'Branch Manager');
  const p = profileFor({commands, combos:{'curl | jq':1}});
  assert.equal(p.name, 'Sieve Operator');
  assert.equal(p.scores[p.name], 7);
  assert.equal(p.topCommand, 'cd');
});

test('no placeholder, path or unrecognized command is printed or scored', () => {
  const p = profileFor({commands:{'(other)':50, '/secret':4}, combos:{'(group) | jq':1,'git && /secret':1}});
  assert.equal(p.name, 'Mystery Guest');
  assert.equal(p.topCombo, null);
  assert.equal(p.topCommand, null);
  assert.doesNotMatch(JSON.stringify(p), /secret(?!s\.)|\(other\)|\(group\)/);
});

test('copy tracks the winning labels, not just their family', () => {
  const a = profileFor({commands:{awk:3}, combos:{'rg | wc':1}});
  const b = profileFor({commands:{sed:3}, combos:{'sort | uniq':1}});
  assert.equal(a.name, b.name);
  assert.notEqual(a.commandLine, b.commandLine);
  assert.notEqual(a.comboLine, b.comboLine);
  assert.match(a.comboLine, /counted/);
  assert.match(b.comboLine, /twins/);
});
