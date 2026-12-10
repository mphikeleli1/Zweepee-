import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRestaurantMenuFromImage } from '../src/worker.js';

test('extracts a restaurant menu from a supported trusted-host photo', async () => {
  let received;
  const result = await extractRestaurantMenuFromImage({
    AI: { run: async (model, input) => { received = { model, input }; return { response: 'Chicken burger - R65\nChips - R25' }; } }
  }, {
    url: 'https://api.greenapi.com/files/menu.jpg',
    mimeType: 'image/jpeg'
  }, async () => ({
    ok: true,
    headers: { get: () => '3' },
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer
  }));

  assert.equal(result.ok, true);
  assert.equal(result.text, 'Chicken burger - R65\nChips - R25');
  assert.equal(received.model, '@cf/meta/llama-3.2-11b-vision-instruct');
  assert.match(received.input.prompt, /Never guess or calculate prices/);
  assert.equal(received.input.image, btoa(String.fromCharCode(1, 2, 3)));
});

test('rejects PDF menu files and unsupported image formats', async () => {
  const result = await extractRestaurantMenuFromImage({ AI: { run: async () => ({ response: 'Tea - R10' }) } }, {
    url: 'https://api.greenapi.com/files/menu.pdf',
    mimeType: 'application/pdf'
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /PDF menus are not supported yet/);
});

test('rejects untrusted menu photo hosts before downloading', async () => {
  let downloaded = false;
  const result = await extractRestaurantMenuFromImage({ AI: { run: async () => ({ response: 'Tea - R10' }) } }, {
    url: 'https://attacker.example/menu.jpg',
    mimeType: 'image/jpeg'
  }, async () => { downloaded = true; throw new Error('must not download'); });
  assert.equal(result.ok, false);
  assert.equal(downloaded, false);
  assert.match(result.reason, /media host is not trusted/i);
});

test('rejects menu photos larger than five megabytes', async () => {
  const result = await extractRestaurantMenuFromImage({ AI: { run: async () => ({ response: 'Tea - R10' }) } }, {
    url: 'https://api.greenapi.com/files/menu.jpg',
    mimeType: 'image/jpeg'
  }, async () => ({
    ok: true,
    headers: { get: () => String(6 * 1024 * 1024) },
    arrayBuffer: async () => new ArrayBuffer(0)
  }));
  assert.equal(result.ok, false);
  assert.match(result.reason, /smaller than 5 MB/i);
});


test('rejects chunked menu image downloads over five megabytes without buffering them fully', async () => {
  let aiCalled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(3 * 1024 * 1024));
      controller.enqueue(new Uint8Array(3 * 1024 * 1024));
    }
  });
  const result = await extractRestaurantMenuFromImage({
    AI: { run: async () => { aiCalled = true; return { response: 'Tea - R10' }; } }
  }, {
    url: 'https://api.greenapi.com/files/menu.jpg',
    mimeType: 'image/jpeg'
  }, async () => new Response(stream, { status: 200 }));
  assert.equal(result.ok, false);
  assert.equal(aiCalled, false);
  assert.match(result.reason, /smaller than 5 MB/i);
});
