import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyGreenApiWebhookAuthorization } from '../src/worker.js';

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

test('Green-API webhook rejects weak or missing configured secrets', async () => {
  assert.equal(await verifyGreenApiWebhookAuthorization('', `Bearer ${token}`), false);
  assert.equal(await verifyGreenApiWebhookAuthorization('short', 'Bearer short'), false);
});
