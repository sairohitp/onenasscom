import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CODE39, code39 } from '../src/lib/code39';

test('Code 39 table: 9 elements, 3 wide (2 bars, 1 space), all distinct', () => {
  for (const [ch, p] of Object.entries(CODE39)) {
    assert.equal(p.length, 9, ch);
    const wideBars = [0, 2, 4, 6, 8].filter(i => p[i] === 'w').length, wideSpaces = [1, 3, 5, 7].filter(i => p[i] === 'w').length;
    assert.equal(wideBars + wideSpaces, 3, ch);
  }
  assert.equal(new Set(Object.values(CODE39)).size, Object.keys(CODE39).length);
});

test('code39 encodes start, value and stop', () => {
  const { bars } = code39('K7M2Q9XA');
  assert.equal(bars.length, (8 + 2) * 5);
});
