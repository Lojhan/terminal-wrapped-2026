import test from 'node:test';
import assert from 'node:assert/strict';
import {PassThrough} from 'node:stream';
import {playStory} from './story.mjs';

function start(reducedMotion=true) {
  const input=new PassThrough(), output=new PassThrough();
  input.setRawMode=v => { input.isRaw=v; };
  Object.assign(output,{rows:14,columns:40});
  let last='';
  output.on('data',buf => { last=buf.toString(); });
  const ended=playStory({input,output,totals:{entries:3,mentions:4,commands:{git:4}},
    year:2026,reducedMotion});
  return {input,output,ended,last:()=>last};
}

test('split arrows, navigation, resize and stream ownership',async () => {
  const {input,output,ended,last}=start();
  assert.match(last(),/1\/6/);
  for (const part of ['\x1b','[','C']) input.write(part);
  assert.match(last(),/2\/6/);
  input.write('\x1b[D');
  assert.match(last(),/1\/6/);
  input.write(' NP');
  assert.match(last(),/2\/6/);
  output.columns=72; output.emit('resize');
  assert.match(last(),/ON REPEAT/);
  input.write('\x1b\x1b[C\x1b[1;5q');
  assert.match(last(),/3\/6/);
  input.write('q'); await ended;
  assert.equal(input.isRaw,false);
  assert.equal(output.listenerCount('resize'),0);
  assert.equal(input.listenerCount('data'),0);
  assert.equal(input.destroyed || output.destroyed,false);
  assert.match(last(),/\x1b\[\?25h\x1b\[\?1049l/);
});

for (const key of ['\x03','\x1b']) test(`quit on ${JSON.stringify(key)}`,async () => {
  const {input,ended}=start(); input.write(key); await ended;
  assert.equal(input.isRaw,false);
});

test('signal restores the original screen and raw mode',async () => {
  const before=process.listenerCount('SIGTERM');
  const {input,ended,last}=start();
  process.emit('SIGTERM');
  await ended;
  assert.equal(input.isRaw,false);
  assert.equal(process.listenerCount('SIGTERM'),before);
  assert.match(last(),/\x1b\[\?1049l$/);
});

test('finishing the recap leaves the real totals in scrollback',async()=>{
  const {input,last,ended}=start();
  input.write('nnnnn');
  assert.match(last(),/TERMINAL WRAPPED \/ 2026/);
  assert.match(last(),/4 {2}\/ {2}COMMAND MENTIONS/);
  input.write('q'); await ended;
  assert.match(last(),/The Recap\n4 mentions \/ 3 entries\nOn repeat: git/);
});

test('text reveals once and artwork keeps changing after the entrance', {timeout:4000},async()=>{
  const {output,input,last,ended}=start(false);
  try {
    assert.doesNotMatch(last(),/4 command mentions/);
    await new Promise(resolve=>{
      let count=0;
      const listen=()=>{if(++count===14){output.off('data',listen);resolve();}};
      output.on('data',listen);
    });
    const before=last();
    assert.match(before,/4 command mentions/);
    await new Promise(resolve=>output.once('data',resolve));
    assert.notEqual(last(),before);
    assert.match(last(),/4 command mentions/);
  } finally {input.write('q');await ended;}
});

test('S composes a still poster; navigating back restores the live story', async()=>{
  const {input,output,last,ended}=start(false);
  try {
    Object.assign(output,{columns:80,rows:30});
    input.write('nnnnns');
    const poster=last();
    assert.match(poster,/2026/);
    assert.doesNotMatch(poster,/S screenshot|Q keep recap|6\/6/);
    await new Promise(resolve=>setTimeout(resolve,210));
    assert.equal(last(),poster);
    input.write('s'); assert.match(last(),/S screenshot/);
    input.write('sp'); assert.match(last(),/5\/6/);
  } finally {input.write('q');await ended;}
});
