import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankStanding } from '../worker/profile-rank';
import { compact, full } from '../src/lib/money-format';

const M = (size: number | null, execution: number | null, growth: number | null, team: number | null) => ({ size, execution, growth, team });

test('ranks each measure with 1 as best, and overall from the mean of the ranks held', () => {
  const r = rankStanding('a', { a: M(100, 50, 0.2, 5), b: M(200, 10, 0.1, 3), c: M(50, 20, null, 9) })!;
  assert.deepEqual(r.ranks, { overall: 1, size: 2, execution: 1, growth: 1, team: 2 });
  assert.equal(r.size, 3);
  assert.equal(r.score, 100);
});

test('a missing measure has no rank and does not count against the company', () => {
  const r = rankStanding('c', { a: M(100, 50, 0.2, 5), b: M(200, 10, 0.1, 3), c: M(50, null, null, 9) })!;
  assert.equal(r.ranks.execution, null);
  assert.equal(r.ranks.team, 1);
});

test('no standing without a competitor or without any measure', () => {
  assert.equal(rankStanding('a', { a: M(1, 1, 1, 1) }), null);
  assert.equal(rankStanding('a', { a: M(null, null, null, null), b: M(1, 1, 1, 1) }), null);
});

test('the last place in a set scores 0 and ties share a rank', () => {
  const r = rankStanding('b', { a: M(10, null, null, null), b: M(5, null, null, null) })!;
  assert.equal(r.score, 0);
  const t = rankStanding('a', { a: M(10, null, null, null), b: M(10, null, null, null) })!;
  assert.equal(t.ranks.size, 1);
});

test('full figures group by the Indian system for rupees and the international system otherwise', () => {
  assert.equal(full(12500000, 'INR'), '₹1,25,00,000');
  assert.equal(full(2400000, 'USD'), '$2,400,000');
  assert.equal(compact(12500000, 'INR'), '₹1.25 Cr');
  assert.equal(full(null), '');
});
