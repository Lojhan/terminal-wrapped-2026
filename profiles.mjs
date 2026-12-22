// Declaration order breaks persona ties. A signature tool earns 3 points
// per mention; a routine one earns 1. All rendered labels come from this table.
const groups = [
  ['Branch Manager', 'History is a team sport.', 'git gh glab git-lfs patch diff', '', 'keeps the revisions in line'],
  ['Sieve Operator', 'No stray row survives.', 'grep egrep fgrep rg ag fd find cut awk sed sort uniq wc xargs tr tee jq yq parallel perl', 'cat head tail less more', 'works the sorting desk'],
  ['Build Whisperer', 'Some assembly preferred.', 'make cmake ninja gcc clang go rustc cargo java mvn gradle python python3 pip pip3 uv pytest ruby gem bundle rails node npm npx pnpm yarn bun deno tsc eslint prettier xcodebuild swift swiftlint', '', 'takes the workshop shift'],
  ['Dock Master', 'Your other desk is a cluster.', 'docker podman kubectl helm terraform adb launchctl systemctl brew apt apt-get', '', 'keeps the fleet moving'],
  ['Parcel Pilot', 'Even the bytes get a boarding pass.', 'curl wget ssh scp rsync tar gzip zip unzip shasum sha256sum', '', 'staffs the parcel counter'],
  ['Desk Jockey', 'Home row is home turf.', 'code zed vim nvim nano tmux claude codex opencode pbcopy pbpaste clipboard', 'clear open', 'claims the corner desk'],
  ['Trail Scout', 'Every directory gets a pin.', 'tree bat file realpath basename dirname df du', 'cd pwd ls dir touch mkdir rmdir rm cp mv ln', 'marks the trail'],
  ['Shell Steward', 'The prompt runs a tight ship.', 'chmod chown kill pkill ps top defaults', 'echo printf sudo env command time bash sh zsh fish source . export set unset test [ true false exit return sleep date which whoami read', 'keeps the prompt ticking'],
];
const labels = new Map();
for (const [name,, signature, routine, line] of groups) {
  for (const [words, weight] of [[signature, 3], [routine, 1]]) {
    for (const word of words.split(' ').filter(Boolean)) labels.set(word, {name, weight, line});
  }
}
const solo = {
  git: 'git: the past is still under review.', rg: 'rg: hide and seek, undefeated.',
  jq: 'jq: braces go in, answers come out.', awk: 'awk: every column has a number.',
  sed: 'sed: edits without opening the book.', docker: 'docker: lunch comes containerized.',
  kubectl: 'kubectl: roll call for pods.', npm: 'npm: the package desk is open.',
  cargo: 'cargo: precious crates aboard.', make: 'make: dependencies form a queue.',
  vim: 'vim: Escape is a home key.', tmux: 'tmux: a room for every prompt.',
  curl: 'curl: another byte delivery.', cd: 'cd: never in one place for long.',
  ls: 'ls: taking attendance again.', sort: 'sort: everyone in line.',
  grep: 'grep: the needle has requested witness protection.',
  cut: 'cut: your favorite column got a solo album.',
  head: 'head: you read the preview and skipped the novel.',
  python3: 'python3: one quick script became a recurring character.',
  echo: 'echo: finally, a colleague who repeats the brief.',
};
const duos = {
  'curl | jq': 'curl | jq: unpacking JSON at arrivals.',
  'sort | uniq': 'sort | uniq: twins meet, one leaves.',
  'rg | wc': 'rg | wc: found it, counted it.',
  'git | less': 'git | less: history, one page at a time.',
  'find | xargs': 'find | xargs: a job for every match.',
  'ps | grep': 'ps | grep: faces in the process lineup.',
  'make && make': 'make && make: the encore has prerequisites.',
  'npm && node': 'npm && node: packages in, curtain up.',
  'test || echo': 'test || echo: complaints desk on standby.',
  'cd && ls': 'cd && ls: arrive, then take inventory.',
  'grep | cut': 'grep | cut: found the needle. Kept one column.',
  'grep | head': 'grep | head: all those matches, just to read the trailer.',
  'git | grep': 'git | grep: cross-examining the commit history.',
  'cd && git': 'cd && git: every room gets a history lesson.',
  'git && git': 'git && git: the sequel also has branches.',
};
const ops = new Set(['|', '&&', '||']);
const valid = n => Number.isSafeInteger(n) && n > 0;
const leads = (key, n, best, count) => n > count || (n === count && key < best);

export function profileFor(totals) {
  const scores = Object.fromEntries(groups.map(([name]) => [name, 0]));
  let topCommand = null, topCombo = null, commandCount = 0, comboCount = 0;
  for (const [key, n] of Object.entries(totals.commands ?? {})) {
    const tool = labels.get(key);
    if (!tool || !valid(n)) continue;
    scores[tool.name] += tool.weight * n;
    if (leads(key, n, topCommand, commandCount)) { topCommand = key; commandCount = n; }
  }
  for (const [key, n] of Object.entries(totals.combos ?? {})) {
    const [a, op, b, ...extra] = key.split(' ');
    if (extra.length || !labels.has(a) || !labels.has(b) || !ops.has(op) || !valid(n)) continue;
    // Credit both the producer and the next stage; the consumer gets
    // the larger share. Same-family handoffs collect both bonuses.
    scores[labels.get(a).name] += n * 2;
    scores[labels.get(b).name] += n * 4;
    if (leads(key, n, topCombo, comboCount)) { topCombo = key; comboCount = n; }
  }
  const winner = groups.reduce((best, g) => scores[g[0]] > scores[best[0]] ? g : best);
  const [name, tagline] = scores[winner[0]] ? winner : ['Mystery Guest', 'The prompt keeps your secrets.'];
  const commandLine = !topCommand ? 'No familiar face at the prompt.' :
    solo[topCommand] ?? `${topCommand} ${labels.get(topCommand).line}.`;
  let comboLine = 'No recognizable double act.';
  if (topCombo) {
    const [, op, b] = topCombo.split(' ');
    const cue = op === '|' ? 'fed by pipe' : op === '&&' ? 'on success' : 'on rescue duty';
    comboLine = duos[topCombo] ?? `${topCombo}: ${cue}, ${b} ${labels.get(b).line}.`;
  }
  return {name, tagline, commandLine, comboLine, topCommand, topCombo, scores};
}
