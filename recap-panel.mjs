const esc = '\x1b[';
const number = new Intl.NumberFormat('en-US');
const top = map => Object.entries(map || {}).sort(([a,n],[b,m]) => m-n || a.localeCompare(b))[0];
const label = s => typeof s === 'string' && /^[a-z0-9.()[\] |&_-]+$/i.test(s) ? s : '—';

// Keep the exact digits when grouping would overflow. Mark estimates explicitly.
function count(value = 0, space) {
  const grouped = number.format(value);
  if (grouped.length <= space) return grouped;
  const digits = String(value);
  if (digits.length <= space) return digits;
  return `≈${Number(value).toExponential(1).replace('e+', 'e')}`;
}

export function renderPanel({x,y,width,height,tick=64,totals:t={},notes={},year,clean=false,profile,usage}) {
  if (width < 38 || height < 10) return '';
  const left = Math.floor((width-1)/2), right = width-1-left;
  const cmd = top(t.commands), git = top(t.git), pair = top(t.pairs);
  const extra = height-10, tileStart = 2+Number(extra>=1);
  const highlights = tileStart+4+Number(extra>=2);
  let out = '';
  function block(row,col,size,text,style,delay) {
    const shown = tick >= 64 || clean === true ? text : text.slice(0,Math.max(0,(tick-delay)*4));
    out += `${esc}${y+row};${x+col}H${esc}0;${style}m${shown.padEnd(size)}${esc}0m`;
  }
  const validYear = /^\d{4}$/.test(String(year)) ? year : '—';
  block(0,0,width,` TERMINAL WRAPPED / ${validYear}`, '1;38;5;16;48;5;215',0);
  block(1,0,width,` ${count(t.mentions,width-19)}  /  COMMAND MENTIONS`,'38;5;223',2);
  const tiles = [
    ['ENTRIES',t.entries,24,159],['PIPES',t.pipes,53,225],
    ['GIT MENTIONS',t.commands?.git,53,225],
    [right>=23?'MULTI-COMMAND ENTRIES':'MULTI-CMD ENTRIES',t.combined,24,159],
  ];
  tiles.forEach(([name,value,bg,fg],i)=>{
    const row = tileStart+2*Math.floor(i/2), col = i%2 ? left+1 : 0, size = i%2 ? right : left;
    block(row,col,size,' '+name,`48;5;${bg};38;5;${fg}`,5+i);
    block(row+1,col,size,' '+count(value,size-1),`1;48;5;${bg};38;5;231`,8+i);
  });
  const name = label(profile?.topCommand ?? cmd?.[0]);
  const lines = [
    ['ON REPEAT',`${name}  × ${count(t.commands?.[name],width-16-name.length)}`],
    usage?.total>0?['TOKENS',count(usage.total,width-22)+(Object.values(usage.sources).some(s=>s.status==='partial')?' · partial':'')]:['GIT CUT',git ? `git ${label(git[0])}` : '—'],
    ['LEAD PAIR',label(profile?.topCombo ?? pair?.[0])],
  ];
  lines.forEach(([key,value],i)=>{
    block(highlights+i,0,12,' '+key,'38;5;215',14+i);
    block(highlights+i,12,width-12,value.length>width-12 ? value.slice(0,width-13)+'…' : value,'1;38;5;253',16+i);
  });
  if(profile && height-2>=highlights+3){
    block(height-2,0,width,` ✦ ${profile.tagline}`.slice(0,width),'38;5;183',20);
  }
  const budget = Math.floor((width-20)/2);
  block(height-1,0,width,` ${count(notes.undated,budget)} undated / ${count(t.skipped,budget)} skipped`,'38;5;246',22);
  return out;
}
