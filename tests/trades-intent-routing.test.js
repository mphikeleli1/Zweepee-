import test from 'node:test';
import assert from 'node:assert/strict';
import { isTradesCustomerQuoteRequest } from '../src/lib/tradesIntent.js';

test('routes a tradesperson quoting their own customer into the back-office quote flow', () => {
  const message = 'Quote my customer for replacing a 150 Lt geyser at 71 Kelvin. Geyser costs R4000, labour is 3 hours at R450 per hour and callout is R300';
  assert.equal(isTradesCustomerQuoteRequest(message), true);
});

test('recognises common customer/client wording and case variations', () => {
  assert.equal(isTradesCustomerQuoteRequest('Prepare a quotation for my client'), true);
  assert.equal(isTradesCustomerQuoteRequest('I need an ESTIMATE for our customer'), true);
  assert.equal(isTradesCustomerQuoteRequest('Quote for the customer: replace a tap'), true);
});

test('does not mistake a homeowner looking for a tradesperson for a tradesperson quote', () => {
  assert.equal(isTradesCustomerQuoteRequest('Find me a plumber to fix a leaking pipe and get me a quote'), false);
  assert.equal(isTradesCustomerQuoteRequest('Book a plumber and get a quotation for my customer'), false);
});

test('does not trigger without explicit quote and customer ownership language', () => {
  assert.equal(isTradesCustomerQuoteRequest('Replace a geyser at 71 Kelvin'), false);
  assert.equal(isTradesCustomerQuoteRequest('I need a quote for a geyser'), false);
});
