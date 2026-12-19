import test from 'node:test';
import assert from 'node:assert/strict';
import { handleWebhookRequest } from '../src/worker.js';

test('TradeSafe callback rejects webhook secrets supplied in URL query parameters', async () => {
  const secret = 't'.repeat(48);
  const request = new Request(
    'https://mrai.example/api/v1/marketplace/tradesafe/callback?secret=' + secret,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
  );
  const response = await handleWebhookRequest(request, { TRADESAFE_WEBHOOK_SECRET: secret }, {});
  assert.equal(response.status, 401);
});


test('TradeSafe callback accepts the provider-documented inline path secret', async () => {
  const secret = 'p'.repeat(48);
  const request = new Request(
    'https://mrai.example/api/v1/marketplace/tradesafe/callback/' + secret,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
  );
  const response = await handleWebhookRequest(request, { TRADESAFE_WEBHOOK_SECRET: secret }, {});
  // Authentication passed; this test intentionally has no database binding.
  assert.equal(response.status, 503);
});
