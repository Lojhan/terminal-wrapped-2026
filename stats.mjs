import { parse, BinCmdOperator as Op } from 'sh-syntax';

// Never turn arbitrary history tokens (paths, typos, secrets) into report labels.
const names = new Set(`git gh glab cd pwd ls dir echo printf cat head tail grep egrep fgrep rg ag fd find cut awk sed sort uniq wc xargs tr tee jq yq less more diff patch git-lfs curl wget ssh scp rsync tar gzip zip unzip make cmake ninja gcc clang go rustc cargo java mvn gradle python python3 pip pip3 uv pytest ruby gem bundle rails node npm npx pnpm yarn bun deno tsc eslint prettier docker podman kubectl helm terraform brew apt apt-get sudo env command time bash sh zsh fish source . export set unset test [ true false exit return sleep date touch mkdir rmdir rm cp mv ln chmod chown clear open code zed vim nvim nano tmux kill pkill ps top df du which whoami pbcopy pbpaste clipboard bat tree file read realpath basename dirname shasum sha256sum parallel perl xcodebuild swift swiftlint adb defaults launchctl systemctl claude codex opencode`.split(/\s+/));
const gitVerbs = new Set(`add am apply archive bisect blame branch bundle cat-file check-attr check-ignore checkout cherry cherry-pick clean clone commit config describe diff diff-tree fetch for-each-ref format-patch fsck gc grep init log ls-files ls-remote ls-tree merge merge-base mv notes pull push range-diff rebase reflog remote reset restore rev-list rev-parse revert rm shortlog show show-ref sparse-checkout stash status submodule switch symbolic-ref tag update-index update-ref worktree`.split(' '));
const argOptions = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--config-env', '--exec-path', '--super-prefix', '--attr-source']);
const bump = (m, k, n = 1) => { m[k] = (m[k] || 0) + n; };
const counts = () => Object.create(null);
function literal(word, double=false) {
  let s = '';
  for (const p of word?.parts ?? []) {
    const v = p.dollar ? null : p.type === 'DblQuoted' ? literal(p,true) :
      p.type === 'SglQuoted' ? p.value : p.type === 'Lit' ?
      p.value.replace(double ? /\\([$`"\\\n])/g : /\\([\s\S])/g,(_,c)=>c==='\n'?'':c) : null;
    if (v == null) return null;
    s += v;
  }
  return s;
}
function label(n) {
  const value = literal(n.args[0])?.split('/').pop();
  return names.has(value) ? value : '(other)';
}
function gitVerb(args) {
  for (let i = 1; i < args.length; i++) {
    const a = literal(args[i]);
    if (argOptions.has(a)) { i++; continue; }
    if (a == null) break;
    if (a.startsWith('-')) continue;
    return gitVerbs.has(a) ? a : '(other)';
  }
  return '(other)';
}
const pipe = n => n?.type === 'BinaryCmd' && [Op.Pipe, Op.PipeAll].includes(n.op);
function edge(n, side) {
  while (pipe(n)) n = n[side].cmd;
  return n?.type === 'CallExpr' && n.args.length ? label(n) : '(group)';
}
// Adjacent in written shell syntax, not necessarily executed in sequence.
function chainEdge(n, side) {
  while (n?.type === 'BinaryCmd') n = n[side].cmd;
  return n?.type === 'CallExpr' && n.args.length ? label(n) : '(group)';
}
export function summary() {
  return {entries:0, skipped:0, mentions:0, combined:0, piped:0, pipes:0, and:0, or:0, nestedSkipped:0,
    commands:counts(), git:counts(), pairs:counts(), combos:counts(), destinations:counts()};
}
export async function analyze(text) {
  const r = summary(); r.entries++;
  async function scan(src, depth) {
    let root;
    try { if (src.length > 262144) return false; root = await parse(src); }
    catch { return false; }
    const stack = [root];
    while (stack.length) {
      const n = stack.pop();
      if(n.type==='BinaryCmd'){
        const op=pipe(n)?'|':n.op===Op.AndStmt?'&&':n.op===Op.OrStmt?'||':null;
        if(op) bump(r.combos,`${chainEdge(n.x.cmd,'y')} ${op} ${chainEdge(n.y.cmd,'x')}`);
      }
      if (pipe(n)) {
        const a = edge(n.x.cmd,'y'), b = edge(n.y.cmd,'x');
        r.pipes++; bump(r.pairs, `${a} | ${b}`); bump(r.destinations,b);
      } else if (n.type === 'BinaryCmd') {
        if (n.op === Op.AndStmt) r.and++;
        if (n.op === Op.OrStmt) r.or++;
      } else if (n.type === 'CallExpr' && n.args.length) {
        const name = label(n); bump(r.commands,name); r.mentions++;
        if (name === 'git') bump(r.git,gitVerb(n.args));
        if (['bash','sh','zsh'].includes(name) && depth < 2) {
          for (let i=1;i<n.args.length-1;i++) {
            const flag = literal(n.args[i]);
            if (!flag?.startsWith('-')) break;
            if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(flag)) {
              const body = literal(n.args[i+1]);
              if (body == null || !await scan(body,depth+1)) r.nestedSkipped++;
              break;
            }
          }
        }
      }
      for (const child of Object.values(n)) {
        if (Array.isArray(child)) { for (const el of child) if (el?.type) stack.push(el); }
        else if (child?.type) stack.push(child);
      }
    }
    return true;
  }
  if (!await scan(text,0)) r.skipped++;
  r.combined = Number(r.mentions > 1); r.piped = Number(r.pipes > 0);
  return r;
}
export function merge(total, r) {
  for (const [k,v] of Object.entries(r)) {
    if (typeof v === 'number') total[k] += v;
    else for (const [label,count] of Object.entries(v)) bump(total[k],label,count);
  }
}
