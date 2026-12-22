const esc = '\x1b[';
const num = n => Number(n || 0).toLocaleString('en-US');
const top = map => Object.entries(map || {}).sort(([a,x],[b,y]) => y-x || a.localeCompare(b))[0];

function cards(t, notes, year) {
  const cmd = top(t.commands), verb = top(t.git), pair = top(t.pairs);
  return [
    [`TERMINAL WRAPPED / ${year}`, `${num(t.mentions)} command mentions`, t.entries ? `Your setlist: ${num(t.entries)} history entries.` : 'An empty stage. Try another year.'],
    ['ON REPEAT', cmd ? cmd[0] : 'Silence', cmd ? `${num(cmd[1])} mentions. That keycap knows you.` : 'No commands made the charts.'],
    ['THE HANDOFF', `${num(t.pipes)} pipes`, pair ? `Top duet: ${pair[0]} (${num(pair[1])}).` : 'No pipes. Everybody played solo.'],
    ['BRANCH OFFICE', verb ? `git ${verb[0]}` : 'Off the grid', verb ? `${({diff:'You read between the lines.',log:'You kept the receipts.',status:'Just checking in.',commit:'You put it on the record.',push:'You took it on tour.'})[verb[0]] || 'Top of your Git rotation.'} ${num(verb[1])} mentions.` : 'Not a single Git cameo.'],
    ['CHAIN REACTION', `${num(t.combined)} multi-command entries`, t.combined ? `Conditional links: ${num(t.and)} && and ${num(t.or)} ||.` : 'No double acts on this bill.'],
    ['LINER NOTES', `${num(notes.undated)} undated entries`, t.skipped ? `${num(t.skipped)} entries sat this one out: not parsed.` : 'No skips on this record. Every entry parsed.'],
  ];
}

// A tiny character canvas: each scene uses the same grid but a different
// silhouette (waveform, equalizer, crossing signals, branches, chain, record).
function frame(deck, index, output, phase) {
  const cols = output.columns || 80, h = output.rows || 24;
  const w = Math.max(1,Math.min(84,cols-2));
  const x = 1+Math.floor((cols-w)/2), tall = Math.min(24,h);
  const y = 1+Math.floor((h-tall)/2), artH = Math.max(2,tall-10);
  const line = (row,text,color=255) => row>h ? '' : `${esc}${row};${x}H${esc}38;5;${color}m${text.slice(0,w)}`;
  const colors = [[45,81,141,207],[226,214,208,203],[51,49,83,118],
    [219,213,177,135],[220,215,209,204],[81,111,141,183]][index];
  const [title, stat, caption] = deck[index];
  if (h<12 || cols<40) return line(1,`${index+1}/${deck.length} ${title}`,colors[0]) +
    line(2,stat)+line(3,'← back  → next  Q quit',250)+`${esc}0m`;
  let out = line(y, `SIDE ${'ABCDEF'[index]}   /   TERMINAL WRAPPED     ${index+1}/${deck.length}`, colors[0]);
  out += line(y+1, deck.map((_,i)=> i<=index?'━━━':'┄┄┄').join(' '),colors[2]);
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
        Math.cos(Math.hypot((u-.52)*2.8,(v-.5)*.95)*37+shift*8)>.12
      ][index];
      const color=ink?colors[Math.min(3,Math.floor(u*4))]:237;
      if(color!==previous){out+=`${esc}38;5;${color}m`;previous=color;}
      out+=ink?(phase>0 && (row+col+phase)%8===0?'▓':'█'):((col+row)%8===0?'·':' ');
    }
  }
  const base=y+artH+2;
  out += line(base,title,colors[0]) + `${esc}1m`+line(base+1,stat,231)+`${esc}22m`;
  const words = caption.split(' '); let s='', row=base+3;
  for (const word of words) {
    if (s && s.length+word.length+1>w) { out+=line(row++,s); s=''; }
    s += (s?' ':'')+word;
  }
  return out+line(row,s)+line(y+tall-1,'←/P back   →/N/space next   Q quit',250)+`${esc}0m`;
}

export async function playStory({totals,notes={},year,input,output,reducedMotion=false}) {
  const deck = cards(totals,notes,year);
  const raw = !!input.isRaw, flowing = input.readableFlowing;
  let index=0, pending='', escapeTimer, motion, done=false;
  let finish;
  const ended = new Promise(resolve => { finish=resolve; });
  function draw(phase=0, clear=false) { output.write((clear ? `${esc}2J` : '')+frame(deck,index,output,phase)); }
  function enter() {
    clearInterval(motion);
    let phase=reducedMotion ? 0 : 8;
    draw(phase,true);
    if (phase) motion=setInterval(() => { draw(--phase); if (!phase) clearInterval(motion); },65);
  }
  function quit() { done=true; finish(); }
  function resize() { clearInterval(motion); draw(0,true); }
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
      if (['q','\x1b','\x03'].includes(key)) quit();
      const next=Math.min(deck.length-1,Math.max(0,index+(['n',' '].includes(key)?1:key==='p'?-1:0)));
      if (!done && next!==index) { index=next; enter(); }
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
}
