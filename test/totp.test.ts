import test from 'node:test';
import assert from 'node:assert/strict';
import { base32, checkTotp, totpAt, unbase32 } from '../worker/totp';

const seed = new TextEncoder().encode('12345678901234567890');

test('RFC 6238 SHA-1 vectors', async () => {
  // Appendix B gives eight digits; the six-digit code is its last six.
  assert.equal(await totpAt(seed, Math.floor(59 / 30), 8), '94287082');
  assert.equal(await totpAt(seed, Math.floor(1111111109 / 30), 8), '07081804');
  assert.equal(await totpAt(seed, Math.floor(1234567890 / 30), 8), '89005924');
  assert.equal(await totpAt(seed, Math.floor(20000000000 / 30), 8), '65353130');
});

test('base32 round trip and RFC 4648 vector', () => {
  assert.equal(base32(new TextEncoder().encode('foobar')), 'MZXW6YTBOI');
  assert.deepEqual(unbase32('mzxw 6ytb oi'), new TextEncoder().encode('foobar'));
});

test('checkTotp accepts one step of drift, refuses reuse and wrong codes', async () => {
  const t = 1234567890_000, step = Math.floor(t / 30_000);
  const code = await totpAt(seed, step);
  assert.equal(await checkTotp(seed, code, t), step);
  assert.equal(await checkTotp(seed, code, t + 30_000), step);
  assert.equal(await checkTotp(seed, code, t + 90_000), null);
  assert.equal(await checkTotp(seed, code, t, step), null);
  assert.equal(await checkTotp(seed, '000000', t), (await totpAt(seed, step)) === '000000' ? step : null);
  assert.equal(await checkTotp(seed, '12345', t), null);
});
