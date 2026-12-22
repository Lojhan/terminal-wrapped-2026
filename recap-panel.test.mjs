import test from 'node:test';
import assert from 'node:assert/strict';
import {renderPanel} from './recap-panel.mjs';

const fixture = {x:4,y:7,year:2026,notes:{undated:4},totals:{
  entries:1234567890123456,pipes:12000,commands:{git:3500},git:{status:3000},
  pairs:{'git | grep':100},combined:13,skipped:2,
}};
for (const [width,height] of [[38,10],[84,15]]) {
  test(`poster ${width}×${height}`,()=>{
    const draw = tick=>renderPanel({...fixture,width,height,tick});
    const final = draw(64);
    assert.equal(draw(128),final);
    assert.notEqual(draw(0),final);
    const rows = Array.from({length:height},()=>Array(width).fill(' '));
    const rest = final.replace(/\x1b\[(\d+);(\d+)H\x1b\[[;\d]+m([^\x1b]*)\x1b\[0m/g,
      (_,r,c,text)=>{
        const row = r-fixture.y, col = c-fixture.x;
        assert.ok(row>=0 && row<height && col>=0 && col+text.length<=width);
        rows[row].splice(col,text.length,...text);
        return '';
      });
    assert.equal(rest,'');
    const poster = rows.map(r=>r.join('')).join('\n');
    for (const s of ['TERMINAL WRAPPED / 2026','COMMAND MENTIONS','12,000','git  × 3,500',
      'git status','git | grep','4 undated / 2 skipped',
      width===38?'1234567890123456':'1,234,567,890,123,456']) assert.ok(poster.includes(s),s);
  });
}
