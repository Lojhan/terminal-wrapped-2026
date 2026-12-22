#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {createHash} from 'node:crypto';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {claudeMeter,openCodeMeter,grokMeter} from './token-meter.mjs';
import {codexMeter} from './codex-meter.mjs';
import {inputs} from './sources.mjs';
import {profileFor} from './profiles.mjs';
import {summary, merge, analyze} from './stats.mjs';

const helpText = `Terminal Wrapped 2026
  curl -fsSL https://raw.githubusercontent.com/Lojhan/terminal-wrapped-2026/v0.5.1/run.sh | bash

  --year YYYY       Local calendar year (default: 2026; undated history included)
  --file PATH       Only use this shell history; repeat for multiple files
  --no-tokens       Skip all AI token meters (also skipped by --file)
  --grok-log PATH   Include a Grok headless JSONL usage export from this year
  --json            Emit aggregate counts as JSON
  --plain           Print the summary instead of opening the interactive story
  --no-motion       Keep the story cards, skip their animation
  --help            Show usage
`;
let options;
try {
  options = parseArgs({options:{year:{type:'string',default:'2026'},file:{type:'string',multiple:true},
    json:{type:'boolean'},plain:{type:'boolean'},'no-motion':{type:'boolean'},'no-tokens':{type:'boolean'},'grok-log':{type:'string',multiple:true},help:{type:'boolean'}}}).values;
  if (!/^\d{4}$/.test(options.year)) throw Error();
  if(options['grok-log'] && (options.file || options['no-tokens']))throw Error();
} catch { console.error(helpText); process.exit(2); }
if (options.help) { console.log(helpText); process.exit(0); }
const totals = summary(), notes = {}, cache = new Map();
const metering=!options.file && !options['no-tokens'];
const claude=claudeMeter(+options.year), home=homedir(), year=+options.year;
let lastUpdate = Date.now(), claudeIncomplete=false;
for await (const text of inputs({year, files:options.file,claudeRoot:process.env.CLAUDE_CONFIG_DIR||undefined,onClaudeRecord:metering?claude.record:undefined,
  onClaudeSkip:reason=>{if(reason!=='missing')claudeIncomplete=true;},
  onSkip:k => { notes[k] = (notes[k] || 0) + 1; }})) {
  const key = createHash('sha256').update(text).digest('hex');
  let result = cache.get(key);
  if (!result) {
    result = await analyze(text);
    if (cache.size >= 4096) cache.delete(cache.keys().next().value);
    cache.set(key,result);
  }
  merge(totals,result);
  if (process.stderr.isTTY && Date.now() - lastUpdate > 2500) {
    process.stderr.write(`\rScanning locally: ${totals.entries.toLocaleString('en-US')} entries…`);
    lastUpdate = Date.now();
  }
}
if (process.stderr.isTTY) process.stderr.write('\r\x1b[2K');
let usage;
if(metering){
  if(process.stderr.isTTY)process.stderr.write('Reading local token meters…');
  const [OpenCode,Codex,Grok]=await Promise.all([
    openCodeMeter({db:join(process.env.XDG_DATA_HOME||join(home,'.local','share'),'opencode','opencode.db'),year}),
    codexMeter({root:process.env.CODEX_HOME||join(home,'.codex'),year}),
    grokMeter({files:options['grok-log'],year})]);
  const sources={Claude:claude.finish(claudeIncomplete),OpenCode,Codex,Grok};
  if(Grok.failedFiles){console.error('Could not read one or more requested Grok usage exports.');process.exitCode=1;}
  const measured=Object.values(sources).filter(s=>Number.isFinite(s.total)&&s.records>0);
  usage={total:measured.length?measured.reduce((n,s)=>n+s.total,0):null,sources};
  if(process.stderr.isTTY)process.stderr.write('\r\x1b[2K');
}
const ranked = m => Object.entries(m).sort(([a,x],[b,y]) => y-x || a.localeCompare(b));
const num = n => n.toLocaleString('en-US');
function chart(title,m,limit) {
  const rows = ranked(m).slice(0,limit);
  if (!rows.length) return;
  console.log(`\n${title}`);
  for (const [name,count] of rows) console.log(`  ${name.padEnd(23)} ${num(count).padStart(7)}  ${'▰'.repeat(Math.ceil(12*count/rows[0][1]))}`);
}
const interactive = (totals.entries || usage?.total) && !options.json && !options.plain && !process.env.NO_COLOR &&
  process.env.TERM !== 'dumb' && process.stdin.isTTY && process.stdout.isTTY;
const profile=profileFor(totals);
if (options.json) console.log(JSON.stringify({year:+options.year,...totals,notes,profile,usage},null,2));
else if (interactive) {
  const {playStory} = await import('./story.mjs');
  await playStory({totals,notes,profile,usage,year:options.year,input:process.stdin,output:process.stdout,
    reducedMotion:!!options['no-motion']});
} else {
  console.log(`\n━━ Terminal Wrapped ${options.year} ━━\n\n${num(totals.mentions)} command mentions  ·  ${num(totals.entries)} entries  ·  ${num(totals.commands.git || 0)} Git mentions`);
  if(totals.mentions) console.log(`\n${profile.name} — ${profile.tagline}\n${profile.commandLine}\n${profile.comboLine}`);
  chart('01   Your Git rotation',totals.git,10);
  chart('02   Most-used commands',totals.commands,10);
  chart('03   Signature pipelines',totals.pairs,5);
  chart('04   Most piped into',totals.destinations,5);
  if(usage){
    console.log(`\nToken meter · ${usage.total==null?'no recorded usage':`${num(usage.total)} recorded tokens (includes cache)`}`);
    for(const [name,s] of Object.entries(usage.sources))console.log(`  ${name.padEnd(10)} ${s.records>0?num(s.total):'not measured'}${s.status==='partial'?' (partial coverage)':''}`);
  }
  console.log(`\n${num(totals.combined)} multi-command entries · ${num(totals.piped)} piped entries\n${num(totals.pipes)} pipes · ${num(totals.and)} && links · ${num(totals.or)} || links`);
  console.log(`\n${num(notes.undated || 0)} undated entries included · ${num(totals.skipped)} entries not parsed · ${num(totals.nestedSkipped)} inner scripts not parsed`);
  if (!totals.entries) console.log('No matching history. Try --file PATH or --year YYYY.');
}
if (!options.json && (notes['read-error'] || notes['invalid-json'] || (options.file && notes.missing)))
  console.error('Some inputs were missing, unreadable, or malformed. See --json for counts.');
if (options.file && (notes.missing || notes['read-error'])) process.exitCode = 1;
