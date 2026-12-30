import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readQuestion } from '../worker/assistant';
import { cleanSpec } from '../worker/insights';

// A stand-in for D1 that knows a few stored values, enough for the reader to match words to filters.
const VALUES: [RegExp, string[]][] = [[/TRIM\(o\.sector\)/, ['Fintech', 'Healthtech']], [/TRIM\(o\.city\)/, ['Bangalore', 'Pune']]];
const env = { DB: { prepare: (sql: string) => { const s = { bind: () => s, all: async () => ({ results: (VALUES.find(([re]) => re.test(sql))?.[1] ?? []).map(v => ({ v })) }) }; return s; } } } as any;

test('assistant reads a directory question into filters and a grouping', async () => {
  const p = (await readQuestion(env, 'Fintech startups in Bengaluru by stage'))!;
  assert.equal(p.spec.source, 'organizations');
  assert.deepEqual(p.spec.dims, ['stage']);
  const f = Object.fromEntries(p.spec.filters.map(x => [x.field, x.value]));
  assert.deepEqual(f.type, ['Startup']);
  assert.deepEqual(f.sector, ['Fintech']);
  assert.deepEqual(f.city, ['Bangalore']);
});

test('assistant reads money, time grouping and a period', async () => {
  const p = (await readQuestion(env, 'event order value by month this year'))!;
  assert.equal(p.spec.source, 'orders');
  assert.deepEqual(p.spec.dims, ['month']);
  assert.notEqual(p.spec.measure, 'count');
  assert.match(p.spec.from ?? '', /^\d{4}-01-01$/);
});

test('assistant returns null when no data source is named', async () => {
  assert.equal(await readQuestion(env, 'hello there'), null);
});

test('report specs drop unknown fields and keep at most two groupings', () => {
  const s = cleanSpec({ source: 'organizations', dims: ['sector', 'city', 'state', 'nope'], filters: [{ field: 'nope', op: 'is', value: ['x'] }, { field: 'city', op: 'drop', value: [] }] });
  assert.deepEqual(s.dims, ['sector', 'city']);
  assert.equal(s.filters.length, 0);
  assert.throws(() => cleanSpec({ source: 'nothing' }));
});

test('assistant says when a place in the question matches no recorded value', async () => {
  const p = (await readQuestion(env, 'healthtech startups in Mysuru'))!;
  assert.ok(p.understood.some(u => u.includes('"mysuru"')));
  assert.ok(!p.understood.some(u => u.includes('"healthtech"')));
});
