import test from 'node:test';
import assert from 'node:assert/strict';
import { numberArt } from './numerals.mjs';

test('zero fills a three-cell box', () => {
  assert.deepEqual(numberArt(0, 3), ['███', '█ █', '█ █', '█ █', '███']);
});

test('thousands separator uses one column between spaced digits', () => {
  const one = numberArt(1, 3);
  const zero = numberArt(0, 3);
  assert.deepEqual(numberArt(1000, 17), zero.map((row, i) =>
    [one[i], i < 3 ? ' ' : '█', row, row, row].join(' ')));
  assert.deepEqual(numberArt(1000, 16), []);
  assert.deepEqual(numberArt(0, 2), []);
});

test('all digits are distinct and grouped rows preserve their cell width', () => {
  const shapes = Array.from({ length: 10 }, (_, digit) => numberArt(digit, 3).join('\n'));
  assert.equal(new Set(shapes).size, 10);
  const rows = numberArt(1234567890, 45);
  assert.equal(rows.length, 5);
  for (const row of rows) assert.match(row, /^[ █]{45}$/);
});
