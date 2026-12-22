import { createReadStream } from 'node:fs';
import { opendir } from 'node:fs/promises';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

async function* rollouts(dir, depth = 0) {
  if (depth > 32) throw new Error('directory depth');
  for await (const entry of await opendir(dir)) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      try { yield* rollouts(path, depth + 1); }
      catch { yield null; } // An unreadable subtree doesn't hide its siblings.
    }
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

function isoTime(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return;
  const time = Date.parse(value);
  if (Number.isFinite(time)) return time;
}

async function scan(path, year) {
  let child, done, id, prev = 0, lastTime = -Infinity, total = 0, records = 0;
  const hash = createHash('sha256');
  let bad = false, seen = false, ambiguousId=false, created, partial=false;
  let fork = false, outside = true;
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
        const forkMeta = !!(p?.forked_from_id || p?.forked_from_session_id ||
          p?.source?.subagent?.thread_spawn);
        fork ||= forkMeta;
        const metaTime = isoTime(p?.timestamp) ?? isoTime(timestamp);
        if (metaTime === undefined || new Date(metaTime).getFullYear() === +year) outside = false;
        if(id && p?.id!==id && !forkMeta) ambiguousId=true;
        if (typeof p?.id !== 'string' || !p.id || p.id.length > 256 ||
            ambiguousId) bad = true;
        else {id = p.id; created??=metaTime;}
      }
      if (type !== 'event_msg' || p?.type !== 'token_count') continue;
      if (p.info == null) continue; // rate-limit-only update
      const count = p.info.total_token_usage?.total_tokens;
      const time = isoTime(timestamp);
      if (!id || !Number.isSafeInteger(count) || count < prev ||
          !Number.isFinite(time)) { bad = true; continue; }
      if (new Date(time).getFullYear() === +year) outside = false;
      if (seen && count === prev) continue;
      if (time < lastTime) { bad = true; continue; }
      const first=!seen;
      const baselineTime = first ? created : lastTime;
      seen = true;
      lastTime = time;
      hash.update(`${time}:${count}\n`);
      if (!count) continue; // Baseline, not evidence of usage.
      if (new Date(time).getFullYear() > +year &&
          !(baselineTime <= time && new Date(baselineTime).getFullYear() > +year) &&
          !(first && p.info.last_token_usage?.total_tokens === count)) outside = false;
      if (new Date(time).getFullYear() === Number(year)) {
        if(first && !(created <= time && new Date(created).getFullYear() === +year) &&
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
  hash.update(`${total}:${records}:${partial}`);
  if (fork) return { id:null, bad:bad || !seen || !outside };
  return { id:ambiguousId?null:id, bad: bad || !id, partial, digest: hash.digest('hex'), total, records };
}

export async function codexMeter({ root, year }) {
  const sessions = new Map();
  let partial = false;
  search: for (const name of ['sessions', 'archived_sessions']) {
    const dir = join(root, name);
    try {
       for await (const path of rollouts(dir)) {
        if (!path) { partial = true; continue; }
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
