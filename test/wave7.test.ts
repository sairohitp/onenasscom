import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orgApiQuery, orgWhere } from '../worker/org-filter';

test('a filter with several values matches any of them, with one placeholder each', () => {
  const { where, args } = orgWhere(new URLSearchParams({ kind: 'startup', sector: 'Fintech|Healthtech', city: 'Pune' }));
  assert.ok(where.some(w => w.includes('o.sector IN (?,?)') && w.includes('LOWER(o.city) IN (?)') && w.includes(' AND ')));
  assert.deepEqual(args, ['Fintech', 'Healthtech', 'pune']);
});

test('match=any joins separate filters with OR, and never widens the archive or kind guard', () => {
  const { where } = orgWhere(new URLSearchParams({ kind: 'startup', sector: 'Fintech', country: 'India', match: 'any' }));
  assert.equal(where[0], 'o.archived = 0');
  assert.ok(where.includes('st.org_id IS NOT NULL'));
  assert.ok(where.some(w => /^\(o\.sector IN \(\?\) OR LOWER\(o\.country\) IN \(\?\)\)$/.test(w)));
});

test('values cannot inject SQL and are capped at 50 per filter', () => {
  const many = Array.from({ length: 80 }, (_, i) => `s${i}`).join('|');
  const { where, args } = orgWhere(new URLSearchParams({ sector: `${many}|x') OR 1=1 --` }));
  assert.equal(args.length, 50);
  assert.ok(!where.join(' ').includes('1=1'));
});

test('the page address carries country and match through to saved-search alerts', () => {
  const p = orgApiQuery('tab=corporates&country=India|Japan&match=any&status=current');
  assert.equal(p.get('country'), 'India|Japan');
  assert.equal(p.get('match'), 'any');
  assert.equal(p.get('partner_status'), 'current');
});
