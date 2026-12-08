import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HttpSubmissionPartnerAdapter,
  createSubmissionPartnerAdapters
} from '../src/commerce/submissionPartnerAdapter.js';

async function sign(secret, value) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const config = {
  SUBMISSION_PARTNER_URL: 'https://filing-partner.example',
  SUBMISSION_PARTNER_TOKEN: 'partner-token',
  SUBMISSION_PARTNER_HMAC_SECRET: 'a-test-shared-secret',
  SUBMISSION_PARTNER_DESTINATIONS: 'SARS,CIPC'
};

test('adapter fails closed when credentials or destination authorisation are absent', async () => {
  const missing = new HttpSubmissionPartnerAdapter({});
  assert.equal(missing.isConfigured(), false);
  assert.deepEqual(createSubmissionPartnerAdapters({}), {});
  let called = false;
  const adapter = new HttpSubmissionPartnerAdapter(config, async () => { called = true; });
  const result = await adapter.execute({
    executionId: 'exec-1', destination: 'SASSA', action: 'LODGEMENT',
    payload: { form: 'pack' }, actorId: 'user-1', idempotencyKey: 'exec-1'
  });
  assert.equal(result.status, 'PARTNER_NOT_CONFIGURED_FOR_DESTINATION');
  assert.equal(called, false);
});

test('adapter sends an idempotent signed request and accepts only a signed submission receipt', async () => {
  const secret = config.SUBMISSION_PARTNER_HMAC_SECRET;
  let captured;
  const fetchImpl = async (url, options) => {
    captured = { url, options };
    const requestBody = JSON.parse(options.body);
    assert.equal(requestBody.executionId, 'exec-2');
    assert.equal(options.headers['Idempotency-Key'], 'exec-2');
    assert.equal(options.headers.Authorization, 'Bearer partner-token');
    assert.equal(options.redirect, 'error');
    const receipt = {
      executionId: 'exec-2',
      status: 'SUBMITTED',
      providerReference: 'PARTNER-REF-22',
      confirmedAt: '2026-12-08T12:00:00.000Z',
      sourceUrl: 'https://partner.example/receipts/PARTNER-REF-22',
      partnerId: 'TEST_PARTNER'
    };
    const raw = JSON.stringify(receipt);
    const signature = await sign(secret, raw);
    return new Response(raw, {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'X-MRAI-Response-Signature': signature }
    });
  };
  const adapter = new HttpSubmissionPartnerAdapter(config, fetchImpl);
  const result = await adapter.execute({
    executionId: 'exec-2', destination: 'SARS', action: 'TAX_RETURN',
    payload: { year: 2026 }, actorId: 'user-2', idempotencyKey: 'exec-2'
  });
  assert.equal(captured.url, 'https://filing-partner.example/v1/submissions');
  assert.equal(result.verified, true);
  assert.equal(result.completed, true);
  assert.equal(result.evidence.providerReference, 'PARTNER-REF-22');
  assert.equal(result.evidence.verification, 'SIGNED_PARTNER_RECEIPT');
});

test('adapter rejects unsigned, mismatched and merely accepted partner responses', async () => {
  const receipt = {
    executionId: 'other-execution', status: 'ACCEPTED',
    providerReference: 'REF-1', confirmedAt: '2026-12-08T12:00:00.000Z',
    sourceUrl: 'https://partner.example/receipt'
  };
  const raw = JSON.stringify(receipt);
  const adapter = new HttpSubmissionPartnerAdapter(config, async () => new Response(raw, {
    status: 200,
    headers: { 'X-MRAI-Response-Signature': await sign(config.SUBMISSION_PARTNER_HMAC_SECRET, raw) }
  }));
  const result = await adapter.execute({
    executionId: 'exec-3', destination: 'CIPC', action: 'FILING',
    payload: {}, actorId: 'user-3', idempotencyKey: 'exec-3'
  });
  assert.equal(result.verified, false);
  assert.equal(result.status, 'PARTNER_DID_NOT_CONFIRM_SUBMISSION');

  const unsigned = new HttpSubmissionPartnerAdapter(config, async () => new Response(raw, { status: 200 }));
  const rejected = await unsigned.execute({
    executionId: 'exec-4', destination: 'CIPC', action: 'FILING',
    payload: {}, actorId: 'user-4', idempotencyKey: 'exec-4'
  });
  assert.equal(rejected.status, 'INVALID_PARTNER_SIGNATURE');
});
