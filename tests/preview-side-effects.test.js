import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppTransportAdapter } from '../src/whatsapp/transport.js';
import { PaystackPaymentGateway } from '../src/payments/paystack.js';
import { createUniversalExecutionRuntime } from '../src/execution/runtime.js';
import { externalSideEffectsDisabled } from '../src/lib/sideEffectPolicy.js';
import { CloudflareBrowserRunBridge } from '../src/commerce/cloudflareBrowserRun.js';
import worker from '../src/worker.js';

test('preview outbound WhatsApp action is logged as dry-run and never sent', async () => {
  let providerCalls = 0;
  const logs = [];
  const originalInfo = console.info;
  console.info = (...args) => logs.push(args.join(' '));
  try {
    const transport = new WhatsAppTransportAdapter('GREEN_API', {
      DISABLE_EXTERNAL_SIDE_EFFECTS: 'true',
      GREEN_API_INSTANCE_ID: 'preview-instance',
      GREEN_API_TOKEN: 'preview-token',
      GREEN_API_URL: 'https://green-api.example'
    }, async () => {
      providerCalls += 1;
      return Response.json({ idMessage: 'must-not-exist' });
    });

    const result = await transport.sendMessage('27820000000', 'Preview-only reply');

    assert.equal(providerCalls, 0, 'the Green-API provider must never be called in preview mode');
    assert.equal(result.status, 'PREVIEW_SIDE_EFFECT_BLOCKED');
    assert.equal(result.dryRun, true);
    assert.equal(result.action, 'whatsapp.send_message');
    assert.equal(logs.length, 1);
    assert.match(logs[0], /mrai-preview-dry-run/);
    assert.match(logs[0], /whatsapp.send_message/);
    assert.match(logs[0], /DRY_RUN/);
    assert.equal(logs[0].includes('27820000000'), false, 'dry-run logs must not expose the recipient');
    assert.equal(logs[0].includes('Preview-only reply'), false, 'dry-run logs must not expose message content');
  } finally {
    console.info = originalInfo;
  }
});

test('preview Paystack payment initialization is blocked before provider access', async () => {
  const gateway = new PaystackPaymentGateway('sk_live_must_not_be_used', {
    DISABLE_EXTERNAL_SIDE_EFFECTS: 'true'
  });
  const result = await gateway.initializeFoodSplitPayment({});
  assert.equal(result.status, 'PREVIEW_SIDE_EFFECT_BLOCKED');
  assert.equal(result.dryRun, true);
});

test('preview execution runtime does not register external Google connectors', () => {
  const runtime = createUniversalExecutionRuntime({
    DISABLE_EXTERNAL_SIDE_EFFECTS: 'true',
    DB: { prepare() { throw new Error('preview must not initialise external execution'); } },
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_OAUTH_REDIRECT_URI: 'https://preview.example/callback',
    GOOGLE_TOKEN_ENCRYPTION_KEY: 'test-key',
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-key'
  });
  assert.equal(runtime.service, null);
  assert.equal(runtime.googleOAuth, null);
  assert.ok(runtime.registry, 'an empty registry remains available for deterministic preview orchestration');
});

test('preview policy is opt-in and production behavior remains enabled when flag is absent or false', async () => {
  assert.equal(externalSideEffectsDisabled({}), false);
  assert.equal(externalSideEffectsDisabled({ DISABLE_EXTERNAL_SIDE_EFFECTS: 'false' }), false);
  assert.equal(externalSideEffectsDisabled({ APP_ENV: 'production' }), false);
  assert.equal(externalSideEffectsDisabled({ APP_ENV: 'preview' }), true);

  let providerCalls = 0;
  const transport = new WhatsAppTransportAdapter('GREEN_API', {
    DISABLE_EXTERNAL_SIDE_EFFECTS: 'false',
    GREEN_API_INSTANCE_ID: 'test-instance',
    GREEN_API_TOKEN: 'test-token',
    GREEN_API_URL: 'https://green-api.example'
  }, async () => {
    providerCalls += 1;
    return Response.json({ idMessage: 'production-send-ok' });
  });
  const result = await transport.sendMessage('27820000000', 'Normal behavior');
  assert.equal(providerCalls, 1);
  assert.equal(result.success, true);
});

test('preview Browser Run is disabled before an external browser session can be acquired', async () => {
  let acquired = 0;
  const bridge = new CloudflareBrowserRunBridge({
    DISABLE_EXTERNAL_SIDE_EFFECTS: 'true',
    BROWSER: {
      async acquire() { acquired += 1; return { sessionId: 'must-not-open' }; },
      async script() { throw new Error('must not execute'); }
    }
  });
  assert.equal(bridge.isConfigured(), false);
  assert.equal(acquired, 0);
});

test('preview blocks non-inbound Worker routes and scheduled dispatch', async () => {
  let dbCalls = 0;
  const env = {
    DISABLE_EXTERNAL_SIDE_EFFECTS: 'true',
    DB: { prepare() { dbCalls += 1; throw new Error('preview must not run scheduled DB work'); } }
  };
  const response = await worker.handleWebhookRequest(
    new Request('https://preview.example/api/v25/webhook/greenapi/setup', { method: 'POST' }),
    env,
    { waitUntil() {} }
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'PREVIEW_SIDE_EFFECT_BLOCKED');
  await worker.scheduled({ cron: '*/5 * * * *', scheduledTime: Date.now() }, env, { waitUntil() {} });
  assert.equal(dbCalls, 0, 'preview scheduled work must stop before queue or provider dispatch');
});
