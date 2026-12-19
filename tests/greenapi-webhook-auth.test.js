import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyGreenApiWebhookAuthorization, readJsonBodyLimited } from '../src/worker.js';

const token = 'a-strong-green-api-webhook-token-123';

test('Green-API webhook accepts the documented Bearer Authorization header', async () => {
  assert.equal(await verifyGreenApiWebhookAuthorization(token, `Bearer ${token}`), true);
});

test('Green-API webhook rejects missing, wrong-scheme, and incorrect credentials', async () => {
  assert.equal(await verifyGreenApiWebhookAuthorization(token, null), false);
  assert.equal(await verifyGreenApiWebhookAuthorization(token, token), false);
  assert.equal(await verifyGreenApiWebhookAuthorization(token, `Basic ${token}`), false);
  assert.equal(await verifyGreenApiWebhookAuthorization(token, 'Bearer wrong-token'), false);
});

test('Green-API webhook fails closed when the secret is absent or weak', async () => {
  assert.equal(await verifyGreenApiWebhookAuthorization(undefined, null), false);
  assert.equal(await verifyGreenApiWebhookAuthorization('', ''), false);
  assert.equal(await verifyGreenApiWebhookAuthorization(undefined, `Bearer ${token}`), false);
  assert.equal(await verifyGreenApiWebhookAuthorization('short', 'Bearer short'), false);
});

test('Green-API webhook rejects weak or missing configured secrets', async () => {
  assert.equal(await verifyGreenApiWebhookAuthorization('short', 'Bearer short'), false);
});

test('JSON request parser accepts valid JSON within the configured size', async () => {
  const request = new Request('https://example.test/rpc', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'tools/list' })
  });
  const result = await readJsonBodyLimited(request, 1024);
  assert.equal(result.ok, true);
  assert.equal(result.value.method, 'tools/list');
});

test('JSON request parser rejects oversized streams even without Content-Length', async () => {
  const request = new Request('https://example.test/rpc', {
    method: 'POST', body: JSON.stringify({ payload: 'x'.repeat(2048) })
  });
  const result = await readJsonBodyLimited(request, 128);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'BODY_TOO_LARGE');
});

test('JSON request parser rejects malformed JSON', async () => {
  const request = new Request('https://example.test/rpc', { method: 'POST', body: '{bad json' });
  const result = await readJsonBodyLimited(request, 1024);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_JSON_BODY');
});
