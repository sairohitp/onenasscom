import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compact, convert } from '../src/lib/money-format.ts';

test('rupees read in lakh and crore, other currencies in K, M and B', () => {
  assert.equal(compact(12500000, 'INR'), '₹1.25 Cr');
  assert.equal(compact(450000, 'INR'), '₹4.5 L');
  assert.equal(compact(95000, 'INR'), '₹95,000');
  assert.equal(compact(2400000, 'USD'), '$2.4M');
  assert.equal(compact(1500000000, 'USD'), '$1.5B');
  assert.equal(compact(null), '');
});

test('conversion goes through rupees and refuses to guess a missing rate', () => {
  const rates = [{ currency: 'USD', inr: 85, as_of: '2026-12-01' }];
  assert.equal(convert(1, 'USD', 'INR', rates), 85);
  assert.equal(convert(170, 'INR', 'USD', rates), 2);
  assert.equal(convert(5, 'EUR', 'INR', rates), null);
  assert.equal(convert(7, 'GBP', 'GBP', []), 7);
});
