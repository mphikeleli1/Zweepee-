import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppTransportAdapter } from '../src/whatsapp/transport.js';

function responseWithBody(body, headers = {}) {
  return new Response(body, { status: 200, headers });
}

const env = {
  GREEN_API_INSTANCE_ID: 'instance',
  GREEN_API_TOKEN: 'secret-token',
  GREEN_API_URL: 'https://api.green-api.com'
};

test('Green-API send accepts a bounded JSON acknowledgement', async () => {
  const adapter = new WhatsAppTransportAdapter('GREEN_API', env, async () =>
    responseWithBody(JSON.stringify({ idMessage: 'provider-message-1' }))
  );
  const result = await adapter.sendMessage('27820000000', 'hello');
  assert.equal(result.success, true);
  assert.equal(result.messageId, 'provider-message-1');
});

test('Green-API send accepts successful HTTP acknowledgement when optional receipt is oversized', async () => {
  let cancelled = false;
  const response = {
    ok: true,
    headers: new Headers({ 'content-length': '20000' }),
    body: { cancel: async () => { cancelled = true; } }
  };
  const adapter = new WhatsAppTransportAdapter('GREEN_API', env, async () => response);
  const result = await adapter.sendMessage('27820000000', 'hello');
  assert.equal(result.success, true);
  assert.equal(result.messageId, null);
  assert.equal(cancelled, true);
});

test('Green-API send accepts successful HTTP response when streamed optional receipt exceeds the byte cap', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(17000));
    },
    cancel() { cancelled = true; }
  });
  const adapter = new WhatsAppTransportAdapter('GREEN_API', env, async () =>
    new Response(body, { status: 200 })
  );
  const result = await adapter.sendMessage('27820000000', 'hello');
  assert.equal(result.success, true);
  assert.equal(result.messageId, null);
  assert.equal(cancelled, true);
});

test('Green-API send rejects malformed acknowledgement JSON', async () => {
  const adapter = new WhatsAppTransportAdapter('GREEN_API', env, async () =>
    responseWithBody('not-json')
  );
  await assert.rejects(() => adapter.sendMessage('27820000000', 'hello'), /invalid JSON/);
});

test('WhatsApp availability check fails closed on oversized provider responses', async () => {
  const adapter = new WhatsAppTransportAdapter('GREEN_API', env, async () =>
    responseWithBody(JSON.stringify({ existsWhatsapp: true }), { 'content-length': '20000' })
  );
  assert.equal(await adapter.checkWhatsapp('27820000000'), null);
});


test('Green-API typing indicator uses sendTyping and clamps duration to provider limits', async () => {
  let captured;
  const adapter = new WhatsAppTransportAdapter('GREEN_API', env, async (url, options) => {
    captured = { url, options };
    return new Response(null, { status: 200 });
  });
  const result = await adapter.sendTyping('27820000000', 45000);
  assert.equal(result.success, true);
  assert.equal(result.typingTime, 20000);
  assert.equal(captured.url, 'https://api.green-api.com/waInstanceinstance/sendTyping/secret-token');
  assert.deepEqual(JSON.parse(captured.options.body), { chatId: '27820000000@c.us', typingTime: 20000 });
});

test('typing indicator is a no-op for providers without a supported typing endpoint', async () => {
  let called = false;
  const adapter = new WhatsAppTransportAdapter('META_WEBHOOK', env, async () => { called = true; });
  const result = await adapter.sendTyping('27820000000', 5000);
  assert.equal(result.unsupported, true);
  assert.equal(called, false);
});

test('Green-API send preserves message ID when Content-Length is an ordinary decimal number', async () => {
  const receipt = JSON.stringify({ idMessage: 'provider-message-content-length' });
  const adapter = new WhatsAppTransportAdapter('GREEN_API', env, async () =>
    responseWithBody(receipt, { 'content-length': String(new TextEncoder().encode(receipt).byteLength) })
  );
  const result = await adapter.sendMessage('27820000000', 'hello');
  assert.equal(result.success, true);
  assert.equal(result.messageId, 'provider-message-content-length');
});


test('preview mode blocks outbound WhatsApp delivery and records a dry-run event', async () => {
  let providerCalls = 0;
  const originalInfo = console.info;
  const logs = [];
  console.info = (...args) => logs.push(args.join(' '));
  try {
    const adapter = new WhatsAppTransportAdapter('GREEN_API', {
      ...env,
      DISABLE_EXTERNAL_SIDE_EFFECTS: 'true'
    }, async () => {
      providerCalls++;
      return responseWithBody(JSON.stringify({ idMessage: 'must-not-exist' }));
    });

    const result = await adapter.sendMessage('27820000000', 'preview only');

    assert.equal(providerCalls, 0);
    assert.equal(result.status, 'PREVIEW_SIDE_EFFECT_BLOCKED');
    assert.equal(result.dryRun, true);
    assert.equal(result.action, 'whatsapp.send_message');
    assert.equal(logs.some((line) =>
      line.includes('[mrai-preview-dry-run]') &&
      line.includes('"action":"whatsapp.send_message"') &&
      line.includes('"outcome":"DRY_RUN"')
    ), true);
  } finally {
    console.info = originalInfo;
  }
});
