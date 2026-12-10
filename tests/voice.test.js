import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedMediaUrl, transcribeVoiceNote, bytesToBase64 } from '../src/voice.js';
import { parseGreenApiIncoming } from '../src/whatsapp/transport.js';

const okFetch = async () => ({ ok: true, status: 200, headers: { get: () => '4' }, arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer });
const env = (text) => ({ GREEN_API_URL: 'https://7103.api.green-api.com', AI: { run: async (m, input) => { assert.equal(typeof input.audio, 'string'); return { text }; } } });

test('Voice: only Green API hosts are allowed as audio sources', () => {
  assert.equal(isAllowedMediaUrl('https://media.green-api.com/a.ogg'), true);
  assert.equal(isAllowedMediaUrl('https://sw-media.storage.greenapi.net/99/a.mpga'), true);
  assert.equal(isAllowedMediaUrl('https://api.greenapi.com/waInstance1/downloadFile/x'), true);
  const mine = { GREEN_API_INSTANCE_ID: '7107123456' };
  assert.equal(isAllowedMediaUrl('https://do-media-7107.fra1.digitaloceanspaces.com/x/a.ogg', mine), true);
  assert.equal(isAllowedMediaUrl('https://do-media-9999.fra1.digitaloceanspaces.com/x/a.ogg', mine), false);
  assert.equal(isAllowedMediaUrl('https://do-media-7107.fra1.digitaloceanspaces.com/x/a.ogg', {}), false);
  assert.equal(isAllowedMediaUrl('https://my-bucket.fra1.digitaloceanspaces.com/a.ogg', mine), false);
  assert.equal(isAllowedMediaUrl('https://do-media-7107.fra1.digitaloceanspaces.com.evil.com/a.ogg', mine), false);
  assert.equal(isAllowedMediaUrl('https://greenapi.net.evil.com/a.ogg'), false);
  assert.equal(isAllowedMediaUrl('https://evilgreenapi.net/a.ogg'), false);
  assert.equal(isAllowedMediaUrl('http://media.green-api.com/a.ogg'), false);
  assert.equal(isAllowedMediaUrl('https://evil.example.com/a.ogg'), false);
  assert.equal(isAllowedMediaUrl('https://green-api.com.evil.com/a.ogg'), false);
  assert.equal(isAllowedMediaUrl('http://169.254.169.254/'), false);
});

test('Voice: transcribes allowed audio, rejects bad links, silence and big files', async () => {
  const good = await transcribeVoiceNote(env(' Ngifuna ikfc '), { url: 'https://media.green-api.com/a.ogg' }, okFetch);
  assert.equal(good.ok, true);
  assert.equal(good.text, 'Ngifuna ikfc');
  const evil = await transcribeVoiceNote(env('x'), { url: 'https://evil.example.com/a.ogg' }, okFetch);
  assert.equal(evil.ok, false);
  const silent = await transcribeVoiceNote(env(' '), { url: 'https://media.green-api.com/a.ogg' }, okFetch);
  assert.equal(silent.ok, false);
  const big = await transcribeVoiceNote(env('hi there'), { url: 'https://media.green-api.com/a.ogg' }, async () => ({ ok: true, headers: { get: () => String(50 * 1024 * 1024) }, arrayBuffer: async () => new ArrayBuffer(0) }));
  assert.equal(big.ok, false);
  const noAi = await transcribeVoiceNote({}, { url: 'https://media.green-api.com/a.ogg' }, okFetch);
  assert.equal(noAi.ok, false);
  assert.equal(bytesToBase64(new Uint8Array([72, 105])), 'SGk=');
});

test('Voice: Green API audioMessage payload is parsed; images without caption are flagged', () => {
  const base = { typeWebhook: 'incomingMessageReceived', senderData: { chatId: '27820001111@c.us' } };
  const v = parseGreenApiIncoming({ ...base, messageData: { typeMessage: 'audioMessage', fileMessageData: { downloadUrl: 'https://media.green-api.com/v.ogg', mimeType: 'audio/ogg; codecs=opus' } } });
  assert.equal(v.audio.url, 'https://media.green-api.com/v.ogg');
  assert.equal(v.messageText, '');
  const img = parseGreenApiIncoming({ ...base, messageData: { typeMessage: 'imageMessage', fileMessageData: { downloadUrl: 'https://media.green-api.com/i.jpg', mimeType: 'image/jpeg' } } });
  assert.equal(img.media.mimeType, 'image/jpeg');
  assert.equal(img.unsupportedMedia, undefined);
  const cap = parseGreenApiIncoming({ ...base, messageData: { typeMessage: 'imageMessage', fileMessageData: { downloadUrl: 'https://x', caption: 'kfc menu' } } });
  assert.equal(cap.messageText, 'image: kfc menu');
});


test('Voice: rejects chunked audio over the byte cap without fully buffering it', async () => {
  let aiCalled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(2 * 1024 * 1024));
      controller.enqueue(new Uint8Array(2 * 1024 * 1024));
    }
  });
  const result = await transcribeVoiceNote({
    AI: { run: async () => { aiCalled = true; return { text: 'hello' }; } }
  }, { url: 'https://media.green-api.com/audio.ogg' }, async () => new Response(stream, { status: 200 }));
  assert.equal(result.ok, false);
  assert.equal(aiCalled, false);
  assert.match(result.reason, /too large or unreadable/i);
});
