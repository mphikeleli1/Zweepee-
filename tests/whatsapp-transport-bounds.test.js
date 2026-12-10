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

test('Green-API send rejects oversized declared response before parsing', async () => {
  let cancelled = false;
  const response = {
    ok: true,
    headers: new Headers({ 'content-length': '20000' }),
    body: { cancel: async () => { cancelled = true; } }
  };
  const adapter = new WhatsAppTransportAdapter('GREEN_API', env, async () => response);
  await assert.rejects(() => adapter.sendMessage('27820000000', 'hello'), /exceeded the permitted size/);
  assert.equal(cancelled, true);
});

test('Green-API send cancels a streamed response that exceeds the byte cap', async () => {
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
  await assert.rejects(() => adapter.sendMessage('27820000000', 'hello'), /exceeded the permitted size/);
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
