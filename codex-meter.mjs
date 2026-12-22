import { createReadStream } from 'node:fs';
import { opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

async function* rollouts(dir, depth = 0) {
  if (depth > 32) throw new Error('directory depth');
  for await (const entry of await opendir(dir)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* rollouts(path, depth + 1);
    else if (entry.isFile() && /^rollout-.*\.jsonl(?:\.zst)?$/.test(entry.name)) yield path;
  }
}

async function* lines(stream) {
  let parts = [], size = 0;
  for await (const chunk of stream) {
    let start = 0;
    while (start < chunk.length) {
      const end = chunk.indexOf(10, start);
      const part = chunk.subarray(start, end < 0 ? chunk.length : end);
      size += part.length;
      if (size > 16 * 1024 * 1024) throw new Error('oversized line');
      parts.push(part);
      if (end < 0) break;
      yield Buffer.concat(parts, size).toString();
      size = 0;
      parts = [];
      start = end + 1;
    }
  }
  if (size) yield Buffer.concat(parts, size).toString();
}

async function scan(path, year) {
  let child, done, id, prev = 0, lastTime = -Infinity, total = 0, records = 0;
  const hash = createHash('sha256');
  let bad = false, seen = false, ambiguousId=false, created, partial=false;
  try {
    if (path.endsWith('.zst')) {
      child = spawn('zstd', ['-dc', '--', path], { stdio: ['ignore', 'pipe', 'ignore'] });
      done = new Promise(resolve => {
        child.once('error', () => resolve(false));
        child.once('close', code => resolve(code === 0));
      });
    }
    for await (const line of lines(child ? child.stdout : createReadStream(path))) {
      if (!line.trim()) continue;
      const { type, payload: p, timestamp } = JSON.parse(line);
      if (type === 'session_meta') {
        if(id && p?.id!==id) ambiguousId=true;
        if (typeof p?.id !== 'string' || !p.id || p.id.length > 256 ||
            (id && p.id !== id) || p.forked_from_id || p.forked_from_session_id ||
            p.source?.subagent?.thread_spawn) bad = true;
        else {id = p.id; created??=Date.parse(p.timestamp??timestamp);}
      }
      if (type !== 'event_msg' || p?.type !== 'token_count') continue;
      if (p.info == null) continue; // rate-limit-only update
      const count = p.info.total_token_usage?.total_tokens;
      const time = Date.parse(timestamp);
      if (!id || !Number.isSafeInteger(count) || count < prev ||
          typeof timestamp !== 'string' || !/(?:Z|[+-]\d\d:\d\d)$/i.test(timestamp) ||
          !Number.isFinite(time)) { bad = true; continue; }
      if (seen && count === prev) continue;
      if (time < lastTime) { bad = true; continue; }
      const first=!seen;
      seen = true;
      lastTime = time;
      hash.update(`${time}:${count}\n`);
      if (new Date(time).getFullYear() === Number(year)) {
        if(first && Number.isFinite(created) && new Date(created).getFullYear()<+year &&
            p.info.last_token_usage?.total_tokens!==count) partial=true;
        else {total += count - prev; records++;}
      }
      prev = count;
    }
  } catch { bad = true; }
  finally {
    if (child) {
      if (bad) child.kill();
      if (!await done) bad = true;
    }
  }
  return { id:ambiguousId?null:id, bad: bad || !id, partial, digest: hash.digest('hex'), total, records };
}

export async function codexMeter({ root, year }) {
  const sessions = new Map();
  let partial = false;
  search: for (const name of ['sessions', 'archived_sessions']) {
    const dir = join(root, name);
    try {
      for await (const path of rollouts(dir)) {
        const s = await scan(path, year);
        if (s.bad || s.partial) partial = true;
        if (!s.id) continue;
        const prior = sessions.get(s.id);
        if (prior && prior.digest !== s.digest) partial = s.bad = true;
        if (!prior && sessions.size >= 100000) {
          // Remaining copies could contradict any previously accepted session.
          sessions.clear();
          partial = true;
          break search;
        }
        if (!prior?.bad) sessions.set(s.id, s);
      }
    } catch (err) {
      if (err.code !== 'ENOENT' || err.path !== dir) partial = true;
    }
  }
  let total = 0, records = 0;
  for (const s of sessions.values()) {
    if (s.bad) continue;
    if (!Number.isSafeInteger(total + s.total)) { partial = true; continue; }
    total += s.total;
    records += s.records;
  }
  return { total:records?total:null, status: partial ? 'partial' : records ? 'recorded' : 'unavailable', records };
}
