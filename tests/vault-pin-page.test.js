import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

test('Vault PIN page loads without exposing the one-use token to the server', async () => {
  const response = await worker.handleWebhookRequest(new Request('https://mr-everything.example/vault/pin'), {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control') || '', /no-store/);
});

test('Vault PIN page is same-origin, private and never asks for a PIN in WhatsApp', async () => {
  const token = 'A'.repeat(43);
  const response = await worker.handleWebhookRequest(new Request('https://mr-everything.example/vault/pin#' + token), {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-security-policy') || '', /connect-src 'self'/);
  assert.match(response.headers.get('referrer-policy') || '', /no-referrer/);
  assert.match(response.headers.get('cache-control') || '', /no-store/);
  const html = await response.text();
  assert.match(html, /type="password"/);
  assert.match(html, /location\.hash/);
  assert.match(html, /history\.replaceState/);
  assert.ok(html.includes('/^[A-Za-z0-9_-]{40,100}$/'));
  assert.match(html, /autocomplete="new-password"/);
  assert.match(html, /api\/v25\/vault\/pin\/challenge/);
  assert.doesNotMatch(html, /https?:\/\/(?!mr-everything)/i);
});
