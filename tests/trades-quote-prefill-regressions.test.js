import test from 'node:test';
import assert from 'node:assert/strict';
import { extractTradesQuotePrefill } from '../src/lib/tradesIntent.js';

test('handles case variations and common quote wording without changing extracted values', () => {
  const { prefill } = extractTradesQuotePrefill(
    'QUOTE my customer for REPLACING a 150 Lt geyser at 71 Kelvin. GEYSER costs R4000, LABOUR is 3 hours at R450 per hour and CALL-OUT is R300'
  );

  assert.deepEqual(prefill, {
    job: 'Replace a 150 Lt geyser',
    location: '71 Kelvin',
    items: 'Geyser 1 x R4000\nLabour 3 x R450\nCallout fee 1 x R300'
  });
});

test('normalises an explicitly stated installation action and preserves decimal quantities and prices', () => {
  const { prefill } = extractTradesQuotePrefill(
    'Quote my customer for installing a 200L geyser at 12 Main Road. Geyser costs R5,250.50, labour is 2.5 hours at R600 per hour and callout is R350.'
  );

  assert.equal(prefill.job, 'Install a 200L geyser');
  assert.equal(prefill.location, '12 Main Road');
  assert.equal(prefill.items, 'Geyser 1 x R5250.50\nLabour 2.5 x R600\nCallout fee 1 x R350');
});

test('supports repair and fitting descriptions when the job site is explicit', () => {
  const repair = extractTradesQuotePrefill(
    'Quote my customer for repairing a leaking geyser at 8 Oak Street. Geyser costs R3200'
  ).prefill;
  assert.equal(repair.job, 'Repair a leaking geyser');
  assert.equal(repair.location, '8 Oak Street');

  const fitting = extractTradesQuotePrefill(
    'Quote my customer for fitting a new geyser at 9 Pine Road'
  ).prefill;
  assert.equal(fitting.job, 'Fit a new geyser');
  assert.equal(fitting.location, '9 Pine Road');
});

test('does not invent a customer, location, scope, labour charge or callout charge', () => {
  const { prefill } = extractTradesQuotePrefill(
    'Quote my customer. Geyser costs R4000'
  );

  assert.deepEqual(prefill, {
    items: 'Geyser 1 x R4000'
  });
});

test('does not treat an estimated or conditional price as a confirmed line item', () => {
  const { prefill } = extractTradesQuotePrefill(
    'Quote my customer for replacing a geyser at 71 Kelvin. The geyser may cost R4000 and labour could be 3 hours at R450 per hour.'
  );

  assert.equal(prefill.job, 'Replace a geyser');
  assert.equal(prefill.location, '71 Kelvin');
  assert.equal(prefill.items, undefined);
});

test('returns an empty prefill for blank input', () => {
  assert.deepEqual(extractTradesQuotePrefill('   '), {
    prefill: {},
    found: []
  });
});

test('recognises a noun-style job description and shorthand trade pricing', () => {
  const { prefill } = extractTradesQuotePrefill(
    'Quote my customer for a 150 litre geyser replacement at 71 Kelvin. Geyser R4,000, labour 3 hrs @ R450/hr, call-out R300'
  );

  assert.equal(prefill.job, 'Replace  a 150 litre geyser'.replace('Replace  ', 'Replace '));
  assert.equal(prefill.location, '71 Kelvin');
  assert.equal(prefill.items, 'Geyser 1 x R4000\nLabour 3 x R450\nCallout fee 1 x R300');
});
