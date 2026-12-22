import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inputs } from './sources.mjs';

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'wrapped-input-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

async function collect(options) {
  const commands = [], reasons = [];
  for await (const command of inputs({ ...options, onSkip: reason => reasons.push(reason) })) {
    commands.push(command);
  }
  return { commands, reasons };
}

test('default sources: local years, Meta bytes, multiline and tool id deduplication', async t => {
  const home = await fixture(t);
  const date = new Date(2026, 0, 1);
  const seconds = +date / 1000;
  await writeFile(join(home, '.zsh_history'), Buffer.concat([
    Buffer.from(`: ${seconds}:1;echo `), Buffer.from([0xc4, 0x83, 0xa0]),
    Buffer.from('\\\nnext\n: 1:0;old\nz-unknown\n'),
  ]));
  await writeFile(join(home, '.bash_history'), `b-unknown\n#${seconds}\n b-one\nb-two\n#1\nold\n`);
  const dir = join(home, '.claude/projects/p/sub');
  await mkdir(dir, { recursive: true });
  const row = (name, id) => JSON.stringify({ timestamp: date.toISOString(), message: {
    content: [{ type: 'tool_use', name, id, input: { command: id } }],
  } });
  await writeFile(join(dir, 'a.jsonl'), [row('Bash', 'one'), row('Read', 'ignore'), '{'].join('\n'));
  await writeFile(join(dir, 'b.jsonl'), [row('Bash', 'one'), row('mcp__opencode__shell', 'two')].join('\n'));
  const { commands, reasons } = await collect({ home, year: 2026 });
  assert.deepEqual(commands.sort(), ['echo Ā\nnext', 'z-unknown', 'b-unknown', ' b-one\nb-two', 'one', 'two'].sort());
  assert.deepEqual(reasons.sort(), ['invalid-json', 'undated', 'undated']);
});

test('explicit shell histories bypass defaults and distinguish missing and unreadable', async t => {
  const home = await fixture(t);
  const path = join(home, 'export');
  await writeFile(path, '  keep spaces  \n');
  assert.deepEqual(await collect({ home, files: [path, join(home, 'absent'), home] }), {
    commands: ['  keep spaces  '], reasons: ['undated', 'missing', 'read-error'],
  });
});
