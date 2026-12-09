import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGmailRawMessage,
  createGmailDraft,
  sendApprovedGmailDraft,
  getConnectedGmailIdentity
} from '../src/integrations/gmail.js';

function decodeBase64Url(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

test('Gmail message builder includes recipients and UTF-8 body', () => {
  const raw = buildGmailRawMessage({
    to: 'sales@example.com',
    cc: 'info@example.com',
    subject: 'Partnership – mrAI',
    text: 'Hello\nSouth Africa'
  });
  const decoded = decodeBase64Url(raw);
  assert.match(decoded, /To: sales@example\.com/);
  assert.match(decoded, /Cc: info@example\.com/);
  const subjectHeader = decoded.split('\\r\\n').find(line => line.startsWith('Subject: '));
  assert.ok(subjectHeader, 'Subject header must be present');
  const encodedSubject = subjectHeader.slice('Subject: '.length).match(/B\\?([^?]+)/)?.[1];
  assert.equal(Buffer.from(encodedSubject, 'base64').toString('utf8'), 'Partnership – mrAI');
  assert.match(decoded, /South Africa/);
});

test('Gmail message builder rejects header injection and missing recipient', () => {
  assert.throws(() => buildGmailRawMessage({
    to: 'sales@example.com\r\nBcc: attacker@example.com',
    subject: 'Hello',
    text: 'Body'
  }), /Invalid email/);
  assert.throws(() => buildGmailRawMessage({ to: [], subject: 'Hello', text: 'Body' }), /recipient/);
});

test('Gmail draft creation reports provider draft identifiers', async () => {
  let request;
  const result = await createGmailDraft({
    accessToken: 'token',
    message: { to: 'sales@example.com', subject: 'Hello', text: 'Draft body' },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({ id: 'draft-1', message: { id: 'message-1' } }), { status: 200 });
    }
  });
  assert.equal(request.url, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts');
  assert.equal(request.options.method, 'POST');
  assert.match(request.options.headers.Authorization, /^Bearer /);
  assert.deepEqual(result, { draftId: 'draft-1', messageId: 'message-1', status: 'DRAFT_CREATED' });
});

test('approved draft send returns provider confirmation identifiers', async () => {
  let request;
  const result = await sendApprovedGmailDraft({
    accessToken: 'token',
    draftId: 'draft-1',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({ id: 'sent-1', threadId: 'thread-1' }), { status: 200 });
    }
  });
  assert.equal(request.url, 'https://gmail.googleapis.com/gmail/v1/users/me/drafts/send');
  assert.deepEqual(JSON.parse(request.options.body), { id: 'draft-1' });
  assert.deepEqual(result, { messageId: 'sent-1', threadId: 'thread-1', status: 'SENT_CONFIRMED' });
});

test('Gmail provider errors are surfaced and never reported as sent', async () => {
  await assert.rejects(() => sendApprovedGmailDraft({
    accessToken: 'token',
    draftId: 'draft-1',
    fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'Invalid credentials' } }), { status: 401 })
  }), (error) => error.status === 401 && /Invalid credentials/.test(error.message));
  const identity = await getConnectedGmailIdentity({
    accessToken: 'token',
    fetchImpl: async () => new Response(JSON.stringify({ emailAddress: 'user@example.com', messagesTotal: 3 }), { status: 200 })
  });
  assert.equal(identity.emailAddress, 'user@example.com');
});
