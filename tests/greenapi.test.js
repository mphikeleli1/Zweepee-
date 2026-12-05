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
    messageData: { typeMessage: 'imageMessage' }
  }), null);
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
    chatId: '27820001111@c.us', message: 'Hello\n\n1. Start'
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
