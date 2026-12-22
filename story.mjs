import {numberArt} from './numerals.mjs';
import {renderPanel} from './recap-panel.mjs';
import {profileFor} from './profiles.mjs';
const esc = '\x1b[';
const num = n => Number(n || 0).toLocaleString('en-US');
const top = map => Object.entries(map || {}).sort(([a,x],[b,y]) => y-x || a.localeCompare(b))[0];

function cards(t, notes, year, profile, usage) {
  const verb = top(t.git), pair = top(t.pairs);
  return [
    [`TERMINAL WRAPPED / ${year}`, `${num(t.mentions)} command mentions`, `${profile.name}. ${profile.tagline}`],
    ['ON REPEAT', profile.topCommand || 'Silence', profile.commandLine],
    ['THE HANDOFF', `${num(t.pipes)} pipes`, pair ? `Top duet: ${pair[0]} (${num(pair[1])}).` : 'No pipes. Everybody played solo.'],
    ['BRANCH OFFICE', verb ? `git ${verb[0]}` : 'Off the grid', verb ? `${({diff:'You read between the lines.',log:'You kept the receipts.',status:'Just checking in.',commit:'You put it on the record.',push:'You took it on tour.'})[verb[0]] || 'Top of your Git rotation.'} ${num(verb[1])} mentions.` : 'Not a single Git cameo.'],
    ['CHAIN REACTION', profile.topCombo || `${num(t.combined)} multi-command entries`, profile.comboLine],
    ...(usage?.total>0 ? [[Object.values(usage.sources).some(s=>s.status==='partial')?'TOKEN METER · PARTIAL COVERAGE':'TOKEN METER · LOCAL RECORDS',`${num(usage.total)} recorded tokens`,
      Object.entries(usage.sources).filter(([,v])=>v.total>0).map(([name,v])=>`${name}: ${new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(v.total)}`).join(' · ')]] : []),
    ['THE RECAP', `${num(t.mentions)} command mentions`, 'That was your year on the keys.'],
  ];
}

// A tiny character canvas: each scene uses the same grid but a different
// silhouette (waveform, equalizer, crossing signals, branches, chain, record).
function frame(deck, index, output, tick, recap, glyphs, poster) {
  const phase=16+16*Math.sin(tick*2*Math.PI/64);
  const reveal=(s,delay=0)=>s.slice(0,Math.max(0,(tick-delay)*6));
  const cols = output.columns || 80, h = output.rows || 24;
  const final=index===deck.length-1;
  const tall = Math.min(final?34:24,h);
  // Terminal cells are roughly twice as tall as wide: frame a portrait crop.
  const w = Math.max(1,Math.min(poster.clean?Math.max(38,Math.round(tall*1.6)):84,cols-2));
  const x = 1+Math.floor((cols-w)/2);
  const y = 1+Math.floor((h-tall)/2);
  const panel=final && cols>=40 && tall>=14;
  const panelH=Math.max(10,Math.min(15,Math.floor(tall*.51)));
  const artH = panel ? tall-3-panelH : Math.max(2,tall-(final?11:9));
  const line = (row,text,color=255) => row>h ? '' : `${esc}${row};${x}H${esc}38;5;${color}m${text.slice(0,w)}`;
  const colors = [[45,81,141,207],[226,214,208,203],[51,49,83,118],
    [219,213,177,135],[220,215,209,204],[81,111,141,183],[214,209,203,197]][final?5:index===5?6:index];
  const [title, stat, caption] = deck[index];
  if (h<12 || cols<40) return line(1,`${index+1}/${deck.length} ${title}`,colors[0]) +
    (final?recap.slice(0,Math.max(0,h-2)).map((s,i)=>line(i+2,reveal(s,i))).join(''):line(2,reveal(stat)))+
    (poster.clean?'':line(h,'← back  → next  Q quit',250))+`${esc}0m`;
  let out = line(y, final && panel ? `✦  ${poster.profile.name.toUpperCase()}${poster.clean?'':`   /   ${deck.length}/${deck.length}`}` : poster.clean?`TERMINAL WRAPPED   /   ${poster.year}`:`SIDE ${'ABCDEFG'[index]}   /   TERMINAL WRAPPED     ${index+1}/${deck.length}`, colors[0]);
  out += line(y+1, poster.clean?'━'.repeat(w):deck.map((_,i)=> i<=index?'━━━':'┄┄┄').join(' '),colors[2]);
  const art=glyphs[index], rawW=art[0]?.length||0;
  const scale=artH>=11 && rawW*2<=w-6 ? 2 : 1;
  const artW=rawW*scale, artRows=art.length*scale;
  const left=Math.floor((w-artW)/2), up=Math.floor((artH-artRows)/2);
  for (let row=0;row<artH;row++) {
    out+=`${esc}${y+2+row};${x}H`;
    let previous=-1;
    for(let col=0;col<w;col++){
      const u=col/w,v=(row+.5)/artH, shift=phase*.032;
      const a=Math.sin(12*u+shift*7), b=Math.cos(24*u-shift*8);
      const ink=[
        Math.abs(v-.5)<.08+.30*Math.abs(a)*(.55+.45*b),
        col%5!==4 && v>.52+.29*Math.sin(Math.floor(col/5)*1.4+shift*8),
        Math.min(Math.abs(v-.5-.31*a),Math.abs(v-.5+.31*a))<.10,
        Math.min(Math.abs(v-.68),Math.abs(v-.68+Math.max(0,Math.min(.50,(u-.25+shift)*1.8))))<.085,
        Math.abs(Math.hypot(((u+shift)*6%1)-.5,(v-.5)*1.35)-.35)<.12,
        Math.cos(Math.hypot((u-.52)*2.8,(v-.5)*.95)*37+shift*8)>.12,
        v>.52+.28*Math.sin(u*18+shift*8)+.11*b
      ][final?5:index===5?6:index];
      const digitArea=artW && artW<=w-2 && up>=0 && col>=left-2 && col<=left+artW+1 && row>=up-1 && row<=up+artRows;
      const digit=digitArea && col-left < tick*3 && art[Math.floor((row-up)/scale)]?.[Math.floor((col-left)/scale)]==='█';
      const color=digit?231:ink?colors[Math.min(3,Math.floor(u*4))]:237;
      if(color!==previous){out+=`${esc}38;5;${color}m`;previous=color;}
      out+=digitArea?(digit?'█':' '):ink?((row+col+tick)%8===0?'▓':'█'):((col+row)%8===0?'·':' ');
    }
  }
  const base=y+artH+2;
  if(final){
    if(panel) out+=renderPanel({...poster,x,y:base,width:w,height:panelH,tick});
    else {
      out+=line(base,reveal(title),colors[0]);
      recap.forEach((s,i)=>{out+=line(base+1+i,reveal(s,1+i),i===0?231:252);});
    }
    return out+(poster.clean?'':line(y+tall-1,'← back   S screenshot   Q keep recap',colors[1]))+`${esc}0m`;
  }
  out += line(base,reveal(title),colors[0]) + `${esc}1m`+line(base+1,reveal(stat,1),231)+`${esc}22m`;
  const words = caption.split(' '); let s='', row=base+3;
  let consumed=0;
  for (const word of words) {
    if (s && s.length+word.length+1>w) { out+=line(row++,s.slice(0,Math.max(0,(tick-2)*6-consumed))); consumed+=s.length+1; s=''; }
    s += (s?' ':'')+word;
  }
  return out+line(row,s.slice(0,Math.max(0,(tick-2)*6-consumed)))+line(y+tall-1,'←/P back   →/N/space next   Q quit',250)+`${esc}0m`;
}

export async function playStory({totals,notes={},usage,year,input,output,reducedMotion=false,profile=profileFor(totals)}) {
  const deck = cards(totals,notes,year,profile,usage);
  const metrics=[totals.mentions,totals.commands?.[profile.topCommand],totals.pipes,top(totals.git)?.[1],totals.combos?.[profile.topCombo]??totals.combined,...(usage?.total>0?[usage.total]:[]),totals.mentions];
  const glyphs=metrics.map(v=>numberArt(v||0,80));
  const recap=[`${num(totals.mentions)} mentions / ${num(totals.entries)} entries`,
    `On repeat: ${profile.topCommand||'—'} (${num(metrics[1])})`,`Git: ${num(totals.commands?.git)} mentions / ${top(totals.git)?.[0]||'—'}`,
    `Top pipe: ${top(totals.pairs)?.[0]||'—'}`,`${num(totals.pipes)} pipes / ${num(totals.combined)} combos`,
    `${num(notes.undated)} undated / ${num(totals.skipped)} skipped`];
  const raw = !!input.isRaw, flowing = input.readableFlowing;
  let index=0, pending='', escapeTimer, motion, done=false, tick=0, keep=false, clean=false;
  let finish;
  const ended = new Promise(resolve => { finish=resolve; });
  function draw(clear=false) { output.write((clear ? `${esc}2J` : '')+frame(deck,index,output,tick,recap,glyphs,{totals,notes,year,clean,profile,usage})); }
  function enter() {
    clearInterval(motion);
    tick=reducedMotion || clean ? 64 : 0;
    draw(true);
    if (!reducedMotion && !clean) motion=setInterval(() => { if(!output.writableNeedDrain){tick++; draw();} },90);
  }
  function quit() { done=true; finish(); }
  function resize() { draw(true); }
  function data(chunk) {
    clearTimeout(escapeTimer);
    pending+=chunk.toString();
    while (!done && pending) {
      let key=pending[0], length=1;
      if (key==='\x1b') {
        const sequence=/^\x1b+(?:\[|O)[0-?]*[ -/]*([@-~])/.exec(pending);
        if(sequence){key=({C:'n',D:'p'})[sequence[1]] || ''; length=sequence[0].length;}
        else if (/^\x1b+(?:(?:\[|O)[0-?]*[ -/]*)?$/.test(pending)) {
          escapeTimer=setTimeout(()=>{if(pending==='\x1b') quit(); pending='';},150); return;
        } else { key=''; length=Math.min(2,pending.length); }
      }
      pending=pending.slice(length);
      key=key.toLowerCase();
      if(key==='s' && index===deck.length-1){clean=!clean; enter();}
      if (['q','\x1b','\x03'].includes(key)) {keep=key==='q' && index===deck.length-1; quit();}
      const next=Math.min(deck.length-1,Math.max(0,index+(['n',' '].includes(key)?1:key==='p'?-1:0)));
      if (!done && next!==index) { index=next; clean=false; enter(); }
    }
  }
  try {
    input.setRawMode(true);
    output.write(`${esc}?1049h${esc}?25l`);
    for (const sig of ['SIGTERM','SIGHUP','SIGINT']) process.once(sig,quit);
    input.on('data',data).once('end',quit);
    output.on('resize',resize);
    enter();
    input.resume();
    await ended;
  } finally {
    clearTimeout(escapeTimer); clearInterval(motion);
    for (const sig of ['SIGTERM','SIGHUP','SIGINT']) process.off(sig,quit);
    output.off('resize',resize);
    input.off('data',data).off('end',quit);
    if (!flowing) input.pause();
    try { input.setRawMode(raw); }
    finally { output.write(`${esc}0m${esc}?25h${esc}?1049l`); }
  }
  if(keep) output.write(`\nTerminal Wrapped ${year} — The Recap\n${recap.join('\n')}\n${usage?.total>0?`${num(usage.total)} recorded tokens\n`:''}${profile.name} — ${profile.tagline}\n${profile.comboLine}\n`);
}
