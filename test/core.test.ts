import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanData, coerce, Field } from '../worker/fields';
import { safeNext } from '../worker/auth';
import { render } from '../worker/mail';
import { isAdmin, levelFor, User } from '../worker/access';
import { parseCsv } from '../src/lib/csv';

const f = (type: string, extra: Partial<Field> = {}) => ({ id: 'x', key: 'k', label: 'K', type, options: {}, required: 0, ...extra }) as Field;
const u = (role: string) => ({ id: '1', email: 'a@b.in', name: 'A', role, csrf: '' }) as User;

test('coerce: Excel serial dates, numbers, urls, choices', () => {
  assert.equal(coerce(f('date'), 45658), '2025-01-01');
  assert.equal(coerce(f('number'), '1,25,000'), 125000);
  assert.equal(coerce(f('url'), 'nasscom.in'), 'https://nasscom.in/');
  assert.throws(() => coerce(f('url'), 'javascript:alert(1)'));
  assert.equal(coerce(f('select', { options: { choices: ['Retail'] } }), 'retail'), 'Retail');
  assert.equal(coerce(f('select', { options: { choices: ['Retail'] } }), 'Space'), 'Space');   // unknown values kept, never lost
  assert.throws(() => coerce(f('email'), 'not-an-email'));
  assert.equal(coerce(f('text'), '   '), null);
});

test('cleanData: public forms only take public fields and enforce required ones', () => {
  const fields = [f('text', { key: 'name', label: 'Name', public: 1, required: 1 }), f('longtext', { key: 'internal_notes', public: 0 })];
  assert.deepEqual(cleanData(fields, { name: 'Acme', internal_notes: 'x' }, { publicOnly: true }), { name: 'Acme' });
  assert.throws(() => cleanData(fields, {}, { publicOnly: true, requireAll: true }), /Name is required/);
});

test('safeNext: no open redirects after sign-in', () => {
  for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', '']) assert.equal(safeNext(bad), '/');
  assert.equal(safeNext('/apply/MIC26'), '/apply/MIC26');
});

test('render: merge tags fill per recipient', () => {
  assert.equal(render('Dear {{name}}, {{ organization }} {{groups}} {{missing}}.', { title: 'Asha', data: { organization: 'Acme', groups: ['NIPP', 'InnoTrek'] } }),
    'Dear Asha, Acme NIPP, InnoTrek .');
});

test('roles: users see no space; admins and the superadmin manage all', () => {
  assert.equal(levelFor(u('applicant')), 'none');
  assert.equal(levelFor(u('admin')), 'manage');
  assert.equal(levelFor(u('owner')), 'manage');
  assert.equal(isAdmin(u('applicant')), false);
});

test('parseCsv: quotes, commas and line breaks inside cells', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","line1\nline2"\n"he said ""hi"""'), [['a', 'b'], ['x, y', 'line1\nline2'], ['he said "hi"']]);
});
