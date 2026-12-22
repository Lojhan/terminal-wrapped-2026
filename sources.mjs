import { createReadStream } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';

function report(error, notify) {
  notify(error.code === 'ENOENT' ? 'missing' : 'read-error');
}

async function* lines(path, notify, encoding = 'utf8') {
  const stream = createReadStream(path, { encoding });
  const reader = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    yield* reader;
  } catch (error) {
    report(error, notify);
  } finally {
    reader.close();
    stream.destroy();
  }
}

async function* projects(dir, notify) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    report(error, notify);
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* projects(path, notify);
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) yield path;
  }
}

function unmeta(line) {
  const bytes = Buffer.from(line, 'latin1');
  let out = 0;
  for (let i = 0; i < bytes.length; i++) {
    bytes[out++] = bytes[i] === 0x83 && i + 1 < bytes.length
      ? bytes[++i] ^ 32 : bytes[i];
  }
  return bytes.subarray(0, out).toString('utf8');
}

async function* history(path, notify) {
  // Unknown filenames are sniffed per record. Keep original bytes until
  // the history dialect is known: zsh quotes some bytes with Meta (0x83).
  let zsh = basename(path).includes('zsh');
  let pending = null, date = NaN, bashStamped = false, continued = false;
  for await (const raw of lines(path, notify, 'latin1')) {
    const extended = !basename(path).includes('bash') && !continued && /^: (\d+):\d+;/.exec(raw);
    if (extended) zsh = true;
    let line = zsh ? unmeta(raw) : Buffer.from(raw, 'latin1').toString('utf8');
    if (!zsh && /^#\d+$/.test(line) && (bashStamped || line.length>=10)) {
      if (pending !== null) yield [pending, date];
      pending = null;
      date = Number(line.slice(1)) * 1000;
      bashStamped = true;
    } else if (zsh) {
      if (!continued) date = extended ? Number(extended[1]) * 1000 : NaN;
      if (extended) line = line.slice(extended[0].length);
      continued = line.endsWith('\\');
      pending = (pending === null ? '' : pending + '\n') +
        (continued ? line.slice(0, -1) : line);
      if (!continued) {
        yield [pending, date];
        pending = null;
      }
    } else if (bashStamped) {
      pending = pending === null ? line : pending + '\n' + line;
    } else {
      yield [line, NaN];
    }
  }
  if (pending !== null) yield [pending, date];
}

async function* claude(dir, notify, onRecord) {
  const seen = new Set();
  for await (const path of projects(dir, notify)) {
    for await (const line of lines(path, notify)) {
      if (!line.trim()) continue;
      let record;
      try { record = JSON.parse(line); }
      catch { notify('invalid-json'); continue; }
      onRecord?.(record);
      const content = record?.message?.content;
      if (!Array.isArray(content)) continue;
      for (const tool of content) {
        if (tool?.type !== 'tool_use' ||
            !['Bash', 'mcp__opencode__shell'].includes(tool.name) ||
            typeof tool.input?.command !== 'string') continue;
        if (tool.id && seen.has(tool.id)) continue;
        if (tool.id) seen.add(tool.id);
        yield [tool.input.command, Date.parse(record.timestamp)];
      }
    }
  }
}

export async function* inputs({ home = homedir(), files, year, onSkip = () => {},onClaudeSkip,onClaudeRecord,claudeRoot=join(home,'.claude') } = {}) {
  const sources = (files ?? [join(home, '.zsh_history'), join(home, '.bash_history')])
    .map(path => history(path, onSkip));
  if (files == null) sources.push(claude(join(claudeRoot, 'projects'), reason=>{onSkip(reason);onClaudeSkip?.(reason);},onClaudeRecord));
  for (const source of sources) {
    for await (const [command, timestamp] of source) {
      if (!command.trim()) continue;
      const localYear = new Date(timestamp).getFullYear();
      if (Number.isNaN(localYear)) onSkip('undated');
      else if (year != null && localYear !== Number(year)) continue;
      yield command;
    }
  }
}
