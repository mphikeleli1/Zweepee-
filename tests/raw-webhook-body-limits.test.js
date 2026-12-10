import test from 'node:test';
import assert from 'node:assert/strict';
import { readTextBodyLimited } from '../src/worker.js';

test('raw webhook body reader accepts exact bounded payloads without altering bytes', async () => {
  const request = new Request('https://mrai.test/webhook', {
    method: 'POST',
    body: '{"event":"ok"}'
  });
  const result = await readTextBodyLimited(request, 32);
  assert.equal(result.ok, true);
  assert.equal(result.value, '{"event":"ok"}');
});

test('raw webhook body reader cancels oversized streamed bodies without Content-Length', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('x'.repeat(20)));
      controller.enqueue(new TextEncoder().encode('y'.repeat(20)));
    },
    cancel() { cancelled = true; }
  });
  const request = new Request('https://mrai.test/webhook', { method: 'POST', body: stream, duplex: 'half' });
  const result = await readTextBodyLimited(request, 32);
  assert.deepEqual(result, { ok: false, code: 'BODY_TOO_LARGE' });
  assert.equal(cancelled, true);
});

test('raw webhook body reader rejects invalid UTF-8', async () => {
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array([0xc3, 0x28])); controller.close(); }
  });
  const request = new Request('https://mrai.test/webhook', { method: 'POST', body: stream, duplex: 'half' });
  const result = await readTextBodyLimited(request, 32);
  assert.deepEqual(result, { ok: false, code: 'INVALID_BODY' });
});
