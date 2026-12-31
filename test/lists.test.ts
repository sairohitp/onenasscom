import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shareWidth } from '../src/lib/column-widths';
import { dayName, dayOf, lastPeriods, periodLabel, readDate } from '../src/lib/format';
import { BLANK, columnFilters, orgWhere } from '../worker/org-filter';

const col = (want: number, floor = Math.min(want, 170), roomy = Math.min(want, 260), fixed = false) => ({ want, floor, roomy, fixed });
const sum = (a: number[]) => a.reduce((n, x) => n + x, 0);

test('column widths: spare width is spread, fixed columns keep theirs', () => {
  const w = shareWidth([col(36, 36, 36, true), col(300), col(100)], 836);
  assert.equal(w[0], 36);
  assert.deepEqual(w.slice(1), [600, 200]);
  assert.deepEqual(shareWidth([col(300), { ...col(80), still: true }], 500), [420, 80], 'numbers take no spare width');
});

test('column widths: the widest give way first and nothing drops below its floor', () => {
  const w = shareWidth([col(500), col(400), col(100), col(90)], 800);
  assert.ok(sum(w) <= 800 && sum(w) > 795);
  assert.equal(w[2], 100);
  assert.equal(w[3], 90);
  assert.ok(Math.abs(w[0]! - w[1]!) <= 1, 'both long columns end at the same width');
  const named = shareWidth([{ ...col(500), weight: 1.6 }, col(400), col(190)], 800);
  assert.ok(named[0]! > named[1]! * 1.5, 'the name column gives way last');
});

test('column widths: too many columns scroll sideways at a readable width', () => {
  const w = shareWidth(Array.from({ length: 8 }, () => col(400)), 1000);
  assert.ok(w.every(x => x === 260));
  assert.deepEqual(shareWidth([col(120)], 0), [120], 'before the frame is measured');
});

test('the Blank choice finds unfilled fields, alone or beside real values', () => {
  const only = orgWhere(new URLSearchParams({ spoc: BLANK }));
  assert.ok(only.where.includes(`COALESCE(o.spoc_id, '') = ''`));
  const both = orgWhere(new URLSearchParams({ city: `Pune|${BLANK}` }));
  assert.ok(both.where.includes(`(LOWER(o.city) IN (?) OR COALESCE(o.city, '') = '')`));
  assert.ok(both.args.includes('pune') && !both.args.includes(BLANK));
});

test('column filters keep values out of the SQL and follow their operator', () => {
  const cols = { team: { sql: 't.name', kind: 'choice' }, city: { sql: 'p.city', kind: 'text' }, n: { sql: 'n', kind: 'number' } } as const;
  const f = (q: string) => columnFilters(new URLSearchParams(q), cols);
  assert.deepEqual(f('f.team=A&f.team=B&fo.team=not'), { where: [`COALESCE(t.name, '') NOT IN (?,?)`], args: ['A', 'B'] });
  assert.deepEqual(f('f.n=5&fo.n=lte'), { where: ['n <= ?'], args: [5] });
  assert.deepEqual(f('fo.city=empty'), { where: [`COALESCE(p.city, '') = ''`], args: [] });
  assert.deepEqual(f("f.city=50%25'").args, ["%50\\%'%"]);
  assert.deepEqual(f('f.other=x').where, []);
});

test('typed dates: day before month, short forms, and nothing that is not a real date', () => {
  const on = (s: string) => readDate(s, new Date(2026, 11, 31));
  for (const s of ['5/1/2027', '05-01-2027', '5.1.27', '5 Jan 2027', '5th january 2027', '5-jan-27', '2027-01-05', ' 5 Jan, 2027 ']) assert.equal(on(s), '2027-01-05', s);
  assert.equal(on('28 feb'), '2026-02-28', 'no year means this year');
  for (const s of ['', 'soon', '31/2/2027', '1/13/2027', '32 Jan 2027', '5 foo 2027', '1/1/202']) assert.equal(on(s), null, s);
});

test('a time chart keeps its empty days and months, across a year end', () => {
  const end = new Date(2027, 0, 2);
  assert.deepEqual(lastPeriods([{ at: '2026-12-31', n: 4 }, { at: '2020-01-01', n: 9 }], 'day', 4, end), [
    { at: '2026-12-30', count: 0 }, { at: '2026-12-31', count: 4 }, { at: '2027-01-01', count: 0 }, { at: '2027-01-02', count: 0 }]);
  assert.deepEqual(lastPeriods([{ at: '2026-12', n: 2 }], 'month', 3, end).map(p => [periodLabel(p.at), p.count]), [['Nov 2026', 0], ['Dec 2026', 2], ['Jan 2027', 0]]);
  assert.equal(lastPeriods([], 'month', 2, new Date(2026, 2, 31))[0]!.at, '2026-02', 'the 31st does not skip February');
});

test('day headings: today and its neighbours by name, others in full', () => {
  const on = (d: string) => dayName(d, '2026-12-31');
  assert.deepEqual(['2026-12-30', '2026-12-31', '2027-01-01'].map(on), ['Yesterday', 'Today', 'Tomorrow']);
  assert.equal(on('2027-01-02'), 'Sat, 2 Jan 2027');
  assert.equal(dayOf('2026-12-31T23:59'), '2026-12-31', "an event's own local time never changes day");
});
