import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppTransportAdapter, parseGreenApiIncoming, toChatId } from '../src/whatsapp/transport.js';

test('Green-API text webhook is converted to the app message shape', () => {
  const parsed = parseGreenApiIncoming({
    typeWebhook: 'incomingMessageReceived',
    senderData: { chatId: '27820001111@c.us' },
    messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Hello mrAI' } }
  });
  assert.deepEqual(parsed, {
    sender: '27820001111', messageText: 'Hello mrAI', buttonPayload: null, locationObj: null
  });
});

test('Green-API accepts safe fallback text fields and sender variants', () => {
  assert.deepEqual(parseGreenApiIncoming({
    typeWebhook: 'incomingMessageReceived',
    senderData: { sender: '27820001111@c.us' },
    messageData: { extendedTextMessageData: { text: 'Extended message' } }
  }), {
    sender: '27820001111', messageText: 'Extended message', buttonPayload: null, locationObj: null
  });
  assert.equal(parseGreenApiIncoming({
    typeWebhook: 'incomingMessageReceived',
    senderData: { chatId: '27820001111@c.us' },
    messageData: { textMessageData: { text: 'alternate text field' } }
  }).messageText, 'alternate text field');
});

test('Green-API image and document payloads become safe chat descriptions', () => {
  const base = { typeWebhook: 'incomingMessageReceived', senderData: { chatId: '27820001111@c.us' } };
  assert.equal(parseGreenApiIncoming({ ...base, messageData: {
    typeMessage: 'imageMessage', imageMessageData: { downloadUrl: 'https://private.invalid/image', caption: 'Please describe this' }
  } }).messageText, 'image: Please describe this');
  assert.equal(parseGreenApiIncoming({ ...base, messageData: {
    typeMessage: 'documentMessage', documentMessageData: { downloadUrl: 'https://private.invalid/doc', fileName: 'private.pdf' }
  } }).messageText, 'The user sent a document.');
});

test('Green-API location, button replies, and other media are normalized', () => {
  const base = { typeWebhook: 'incomingMessageReceived', senderData: { chatId: '27820001111@c.us' } };
  assert.equal(parseGreenApiIncoming({ ...base, messageData: {
    buttonsResponseMessage: { buttonId: 'continue' }
  } }).buttonPayload, 'continue');
  assert.deepEqual(parseGreenApiIncoming({ ...base, messageData: {
    locationMessageData: { latitude: ' -33.9 ', longitude: '18.4', address: 'Cape Town' }
  } }).locationObj, { latitude: -33.9, longitude: 18.4, address: 'Cape Town' });
  assert.equal(parseGreenApiIncoming({ ...base, messageData: {
    typeMessage: 'videoMessage', videoMessageData: { caption: 'Here it is' }
  } }).messageText, 'video: Here it is');
});

test('Green-API ignores status events, groups, and unsupported message types', () => {
  assert.equal(parseGreenApiIncoming({ typeWebhook: 'outgoingMessageStatus' }), null);
  assert.equal(parseGreenApiIncoming({
    typeWebhook: 'incomingMessageReceived',
    senderData: { chatId: '12345@g.us' },
    messageData: { textMessageData: { textMessage: 'group message' } }
  }), null);
  assert.equal(parseGreenApiIncoming({
    typeWebhook: 'incomingMessageReceived',
    senderData: { chatId: '27820001111@c.us' },
    messageData: { typeMessage: 'unknownMessage' }
  }), null);
});

test('malformed and unexpected Green-API shapes do not throw', () => {
  for (const payload of [null, undefined, [], 'invalid', 42, { typeWebhook: 'incomingMessageReceived' },
    { typeWebhook: 'incomingMessageReceived', senderData: [], messageData: 'text' },
    { typeWebhook: 'incomingMessageReceived', senderData: { chatId: 123 }, messageData: { imageMessageData: [] } },
    { typeWebhook: 'incomingMessageReceived', senderData: { chatId: '27820001111@c.us' }, messageData: { locationMessageData: { latitude: 'north', longitude: null } } }
  ]) {
    assert.doesNotThrow(() => parseGreenApiIncoming(payload));
  }
  assert.equal(parseGreenApiIncoming(null), null);
  assert.equal(parseGreenApiIncoming({ typeWebhook: 'incomingMessageReceived', senderData: { chatId: '27820001111@c.us' }, messageData: [] }), null);
});

test('Green-API sends plain text to the normalized chat ID', async () => {
  let captured;
  const adapter = new WhatsAppTransportAdapter('GREEN_API', {
    GREEN_API_INSTANCE_ID: '123', GREEN_API_TOKEN: 'secret-token', GREEN_API_URL: 'https://api.example.test/'
  }, async (url, options) => {
    captured = { url, options };
    return new Response(JSON.stringify({ idMessage: 'message-1' }), { status: 200 });
  });
  const result = await adapter.sendMessage('27820001111', { text: 'Hello', buttons: [{ reply: { title: 'Start' } }] });
  assert.equal(result.messageId, 'message-1');
  assert.equal(captured.url, 'https://api.example.test/waInstance123/sendMessage/secret-token');
  assert.deepEqual(JSON.parse(captured.options.body), {
    chatId: '27820001111@c.us', message: 'Hello\n\n━━━━━━━━━━━━━━━━\n*👇 YOUR OPTIONS*\n\n1️⃣ Start\n\n_Reply with the option you want._\n\n— mrAI™'
  });
});

test('Green-API sends the branded first welcome as an image with caption', async () => {
  let captured;
  const adapter = new WhatsAppTransportAdapter('GREEN_API', {
    GREEN_API_INSTANCE_ID: '123', GREEN_API_TOKEN: 'secret-token', GREEN_API_URL: 'https://api.example.test/'
  }, async (url, options) => {
    captured = { url, options };
    return new Response(JSON.stringify({ idMessage: 'image-message-1' }), { status: 200 });
  });
  const result = await adapter.sendMessage('27820001111', {
    text: 'Welcome to *mrAI™*',
    brand: 'MRAI_WELCOME',
    imageUrl: 'https://mrai.example.test/assets/mrai-logo.jpg'
  });
  assert.equal(result.messageId, 'image-message-1');
  assert.equal(result.media, 'IMAGE');
  assert.equal(captured.url, 'https://api.example.test/waInstance123/sendFileByUrl/secret-token');
  assert.deepEqual(JSON.parse(captured.options.body), {
    chatId: '27820001111@c.us',
    urlFile: 'https://mrai.example.test/assets/mrai-logo.jpg',
    fileName: 'mrai-logo.jpg',
    caption: 'Welcome to *mrAI™*\\n\\n— mrAI™'
  });
});

test('Green-API configuration errors do not reveal token values', async () => {
  const adapter = new WhatsAppTransportAdapter('GREEN_API', { GREEN_API_TOKEN: 'do-not-leak' });
  await assert.rejects(() => adapter.sendMessage('27820001111', 'Hello'), (error) => {
    assert.match(error.message, /not configured/);
    assert.doesNotMatch(error.message, /do-not-leak/);
    return true;
  });
});

test('WhatsApp phone numbers are converted to direct-chat IDs', () => {
  assert.equal(toChatId('+27 82 000 1111'), '27820001111@c.us');
  assert.equal(toChatId('27820001111@c.us'), '27820001111@c.us');
});

test('Green-API real fileMessageData image payload preserves media for secure OCR', () => {
  const parsed = parseGreenApiIncoming({
    typeWebhook: 'incomingMessageReceived',
    senderData: { chatId: '27820001111@c.us' },
    messageData: {
      typeMessage: 'imageMessage',
      fileMessageData: {
        downloadUrl: 'https://api.greenapi.com/waInstance123/downloadFile/abc',
        mimeType: 'image/jpeg',
        fileName: 'menu.jpg',
        caption: 'Our menu'
      }
    }
  });
  assert.equal(parsed.sender, '27820001111');
  assert.equal(parsed.media.url, 'https://api.greenapi.com/waInstance123/downloadFile/abc');
  assert.equal(parsed.media.mimeType, 'image/jpeg');
  assert.equal(parsed.messageText, 'image: Our menu');
  assert.equal(parsed.unsupportedMedia, undefined);
});

test('Green-API real PDF file payload is passed through for supported-type feedback', () => {
  const parsed = parseGreenApiIncoming({
    typeWebhook: 'incomingMessageReceived',
    senderData: { chatId: '27820001111@c.us' },
    messageData: {
      typeMessage: 'documentMessage',
      fileMessageData: {
        downloadUrl: 'https://api.greenapi.com/waInstance123/downloadFile/abc',
        mimeType: 'application/pdf',
        fileName: 'menu.pdf'
      }
    }
  });
  assert.equal(parsed.media.mimeType, 'application/pdf');
  assert.equal(parsed.unsupportedMedia, undefined);
});


test('Green-API parser preserves the provider message ID for retry deduplication', () => {
  const parsed = parseGreenApiIncoming({
    typeWebhook: 'incomingMessageReceived',
    idMessage: 'provider-message-123',
    senderData: { chatId: '27820001111@c.us' },
    messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Create an invoice' } }
  });
  assert.equal(parsed.messageId, 'provider-message-123');
});
