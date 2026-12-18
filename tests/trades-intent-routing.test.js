import test from 'node:test';
import assert from 'node:assert/strict';
import { isTradesCustomerQuoteRequest } from '../src/lib/tradesIntent.js';
import { resolveOrchestrationRoute } from '../src/intentLayer.js';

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


test('extracts the complete geyser quote request without inventing missing customer data', async () => {
  const { extractTradesQuotePrefill } = await import('../src/lib/tradesIntent.js');
  const message = 'Quote my customer for replacing a 150 Lt geyser at 71 Kelvin. Geyser costs R4000, labour is 3 hours at R450 per hour and callout is R300';
  const { prefill } = extractTradesQuotePrefill(message);
  assert.equal(prefill.job, 'Replace a 150 Lt geyser');
  assert.equal(prefill.location, '71 Kelvin');
  assert.equal(prefill.items, 'Geyser 1 x R4000\nLabour 3 x R450\nCallout fee 1 x R300');
  assert.equal(prefill.customer, undefined);
});

test('leaves unclear or absent fields for the guided flow instead of guessing', async () => {
  const { extractTradesQuotePrefill } = await import('../src/lib/tradesIntent.js');
  const { prefill } = extractTradesQuotePrefill('Quote my customer for replacing a geyser. Geyser costs R4000');
  assert.equal(prefill.items, 'Geyser 1 x R4000');
  assert.equal(prefill.location, undefined);
  assert.equal(prefill.job, undefined);
});


test('Core routes business invoices and ledger operations to deterministic back-office handlers', () => {
  assert.equal(resolveOrchestrationRoute('BUSINESS_HELP', 'make me an invoice', { business_operation: 'CREATE_INVOICE' })?.dispatch, 'QUOTE_FLOW');
  assert.equal(resolveOrchestrationRoute('BUSINESS_HELP', 'who owes me', { business_operation: 'SHOW_OUTSTANDING' })?.dispatch, 'BACK_OFFICE_SHOW_OUTSTANDING');
  assert.equal(resolveOrchestrationRoute('BUSINESS_HELP', 'my quotes', { business_operation: 'LIST_QUOTES' })?.dispatch, 'BACK_OFFICE_LIST_QUOTES');
  assert.equal(resolveOrchestrationRoute('BUSINESS_HELP', 'my invoices', { business_operation: 'LIST_INVOICES' })?.dispatch, 'BACK_OFFICE_LIST_INVOICES');
  assert.equal(resolveOrchestrationRoute('BUSINESS_HELP', 'my customers', { business_operation: 'LIST_CUSTOMERS' })?.dispatch, 'BACK_OFFICE_LIST_CUSTOMERS');
  assert.equal(resolveOrchestrationRoute('BUSINESS_HELP', 'INV-0001 paid', { business_operation: 'MARK_INVOICE_PAID' })?.dispatch, 'BACK_OFFICE_MARK_INVOICE_PAID');
  assert.equal(resolveOrchestrationRoute('BUSINESS_HELP', 'send INV-0001 to 0821234567', { business_operation: 'SEND_DOCUMENT' })?.dispatch, 'BACK_OFFICE_SEND_DOCUMENT');
  assert.equal(resolveOrchestrationRoute('BUSINESS_HELP', 'clear business profile', { business_operation: 'CLEAR_BUSINESS_PROFILE' }), null);
});
