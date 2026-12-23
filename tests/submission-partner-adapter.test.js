import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HttpSubmissionPartnerAdapter,
  createSubmissionPartnerAdapters,
  SA_GOVERNMENT_SUBMISSION_PARTNER_PROVIDER
} from '../src/commerce/submissionPartnerAdapter.js';

async function sign(secret, value) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const config = {
  SUBMISSION_PARTNER_URL: 'https://filing-partner.example',
  SUBMISSION_PARTNER_TOKEN: 'partner-token-long-enough',
  SUBMISSION_PARTNER_HMAC_SECRET: 'a-test-shared-secret-with-more-than-thirty-two-characters',
  SUBMISSION_PARTNER_DESTINATIONS: 'SARS,CIPC'
};

test('connector is unavailable without contracted credentials and destination allowlist', () => {
  assert.equal(new HttpSubmissionPartnerAdapter({}).isConfigured(), false);
  assert.deepEqual(createSubmissionPartnerAdapters({}), {});
  assert.deepEqual(Object.keys(createSubmissionPartnerAdapters(config)), [SA_GOVERNMENT_SUBMISSION_PARTNER_PROVIDER]);
});

test('preparation uses Core action context and rejects destinations outside the allowlist', async () => {
  const adapter = new HttpSubmissionPartnerAdapter(config, async () => {
    throw new Error('preparation must not make network calls');
  });
  const prepared = await adapter.prepare({ destination: 'TAX', payload: { taxYear: 2026 } }, {
    userId: 'actor-1', action: 'SUBMIT_TAX_FILING'
  });
  assert.equal(prepared.operation.destination, 'SARS');
  assert.equal(prepared.operation.action, 'SUBMIT_TAX_FILING');
  assert.equal(prepared.operation.actorId, 'actor-1');
  await assert.rejects(() => adapter.prepare({ destination: 'SASSA', payload: {} }, {
    userId: 'actor-1', action: 'APPLICATION'
  }), /PARTNER_NOT_CONFIGURED_FOR_DESTINATION/);
  await assert.rejects(() => adapter.prepare({ destination: 'SARS', payload: {} }, {
    userId: 'actor-1', action: 'SUBMIT_APPLICATION'
  }), /INVALID_PARTNER_REQUEST/);
});

test('execution returns only a signed, matching filing receipt for Core verification', async () => {
  const secret = config.SUBMISSION_PARTNER_HMAC_SECRET;
  let captured;
  const adapter = new HttpSubmissionPartnerAdapter(config, async (url, options) => {
    captured = { url, options };
    const receipt = {
      executionId: 'exec-2', status: 'SUBMITTED',
      providerReference: 'OFFICIAL-REF-22',
      confirmedAt: '2026-12-08T12:00:00.000Z',
      sourceUrl: 'https://authority.example/receipts/OFFICIAL-REF-22',
      partnerId: 'TEST_PARTNER'
    };
    const raw = JSON.stringify(receipt);
    return new Response(raw, { status: 200, headers: {
      'Content-Type': 'application/json',
      'X-MRAI-Response-Signature': await sign(secret, raw)
    } });
  });
  const result = await adapter.execute({
    destination: 'SARS', action: 'SUBMIT_TAX_FILING', payload: { taxYear: 2026 }, actorId: 'actor-2'
  }, { executionId: 'exec-2', idempotencyKey: 'exec-2' });
  assert.equal(captured.url, 'https://filing-partner.example/v1/submissions');
  assert.equal(captured.options.headers['Idempotency-Key'], 'exec-2');
  assert.equal(JSON.parse(captured.options.body).executionId, 'exec-2');
  const verified = await adapter.verify(result, { executionId: 'exec-2' });
  assert.equal(verified.verified, true);
  await assert.rejects(() => adapter.execute({
    destination: 'SARS', action: 'SUBMIT_APPLICATION', payload: {}, actorId: 'actor-2'
  }, { executionId: 'exec-2', idempotencyKey: 'exec-2' }), /INVALID_PARTNER_EXECUTION/);
  assert.equal(verified.evidence.reference, 'OFFICIAL-REF-22');
});

test('unsigned or mismatched partner receipts are rejected', async () => {
  const raw = JSON.stringify({
    executionId: 'other', status: 'SUBMITTED', providerReference: 'REF-1',
    confirmedAt: '2026-12-08T12:00:00.000Z', sourceUrl: 'https://authority.example/receipt'
  });
  const unsigned = new HttpSubmissionPartnerAdapter(config, async () => new Response(raw, { status: 200 }));
  await assert.rejects(() => unsigned.execute({
    destination: 'CIPC', action: 'SUBMIT_CIPC_FILING', payload: {}, actorId: 'actor-3'
  }, { executionId: 'exec-3', idempotencyKey: 'exec-3' }), /INVALID_PARTNER_SIGNATURE/);
});

test('recovery treats only a signed definitive absence as safe to retry', async () => {
  const secret = config.SUBMISSION_PARTNER_HMAC_SECRET;
  const adapter = new HttpSubmissionPartnerAdapter(config, async (url) => {
    assert.match(url, /\/v1\/submissions\/lookup\?executionId=exec-4$/);
    const raw = JSON.stringify({ executionId: 'exec-4', status: 'NOT_FOUND', definitive: true });
    return new Response(raw, { status: 200, headers: {
      'X-MRAI-Response-Signature': await sign(secret, raw)
    } });
  });
  const result = await adapter.lookupByIdempotencyKey({ destination: 'CIPC' }, {
    executionId: 'exec-4', idempotencyKey: 'exec-4'
  });
  assert.deepEqual(result, { status: 'NOT_FOUND', definitive: true });
});
