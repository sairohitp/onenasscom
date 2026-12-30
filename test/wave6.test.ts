import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCss } from '../worker/events';
import { eventCredits } from '../worker/event-extras';
import { noEmails } from '../worker/platform';

test('custom CSS loses imports, external links, markup and script urls but keeps rules', () => {
  const out = cleanCss('@import "x.css"; h1 { color: red; background: url(https://evil.example/a.png) } </style><script>x</script> a { b: javascript:alert(1) }');
  assert.doesNotMatch(out, /@import|url\(|<|>|javascript:/i);
  assert.match(out, /h1 \{ color: red; background: none \}/);
});

test('custom CSS with an unmatched brace is refused, so it cannot escape the event container', () => {
  assert.throws(() => cleanCss('} body { display: none'), /unmatched/);
  assert.throws(() => cleanCss('h1 { color: red;'), /unmatched/);
  assert.doesNotThrow(() => cleanCss('h1::after { content: "}"; } /* { */ p { margin: 0 }'));
});

// A stand-in for D1: registrations, and checked-in session hours keyed by account or by ticket.
const fakeEnv = (regs: any[], hours: any[]) => ({ DB: { prepare: (sql: string) => { const s = { bind: () => s, all: async () => ({ results: /FROM registrations r/.test(sql) ? regs : /event_session_attendees/.test(sql) ? hours : [] }) }; return s; } } }) as any;

test('session credits count hours checked in by account and by ticket code', async () => {
  const env = fakeEnv(
    [{ id: 'r1', name: 'A', email: 'a@x.in', status: 'checked_in', user_id: 'u1' }, { id: 'r2', name: 'B', email: 'b@x.in', status: 'confirmed', user_id: null }, { id: 'r3', name: 'C', email: 'c@x.in', status: 'confirmed', user_id: 'u3' }],
    [{ user_id: 'u1', h: 1.5 }, { user_id: 'reg:r2', h: 2 }],
  );
  const rows = await eventCredits(env, { id: 'e1', credit_rule: 'sessions', credit_rate: 2, starts_at: null, ends_at: null });
  assert.deepEqual(rows.map(r => [r.registration_id, r.hours, r.credits]), [['r1', 1.5, 3], ['r2', 2, 4], ['r3', 0, 0]]);
});

test('event credits go only to attendees checked in at the event', async () => {
  const env = fakeEnv([{ id: 'r1', name: 'A', email: 'a@x.in', status: 'checked_in', user_id: 'u1' }, { id: 'r2', name: 'B', email: 'b@x.in', status: 'confirmed', user_id: 'u2' }], []);
  const rows = await eventCredits(env, { id: 'e1', credit_rule: 'event', credit_rate: 6, starts_at: '2026-01-10T09:00', ends_at: '2026-01-10T15:00' });
  assert.deepEqual(rows.map(r => [r.registration_id, r.hours, r.credits]), [['r1', 6, 6], ['r2', 0, 0]]);
});

test('read-only API answers never carry email addresses, at any depth', () => {
  const out = noEmails({ registrations: [{ name: 'A', email: 'a@x.in', buyer: { buyer_email: 'b@x.in', city: 'Pune' } }], organiser_email: 'o@x.in', title: 'T' });
  assert.deepEqual(out, { registrations: [{ name: 'A', buyer: { city: 'Pune' } }], title: 'T' });
});
