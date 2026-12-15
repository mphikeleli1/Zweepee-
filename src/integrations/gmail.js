const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const clean = (value) => typeof value === 'string' ? value.trim() : '';

function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodeUtf8Base64Url(value) {
  return base64Url(new TextEncoder().encode(value));
}

function safeHeader(value, field) {
  const result = clean(value);
  if (!result || /[\r\n]/.test(result)) throw new TypeError(`Invalid ${field} header.`);
  return result;
}

function emailAddress(value) {
  const address = safeHeader(value, 'email');
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(address)) {
    throw new TypeError('A valid email address is required.');
  }
  return address;
}

function normaliseRecipients(value, field) {
  if (value == null || value === '') return [];
  const values = Array.isArray(value) ? value : [value];
  if (values.length > 20) throw new RangeError(`Too many ${field} recipients.`);
  return values.map(emailAddress);
}

export function buildGmailRawMessage({ to, cc, bcc, subject, text, replyTo, inReplyTo, references }) {
  const toList = normaliseRecipients(to, 'To');
  if (!toList.length) throw new TypeError('At least one To recipient is required.');
  const ccList = normaliseRecipients(cc, 'CC');
  const bccList = normaliseRecipients(bcc, 'BCC');
  const cleanSubject = safeHeader(subject, 'subject');
  if (typeof text !== 'string' || !text.trim() || text.length > 100000) {
    throw new TypeError('Email body must contain 1–100000 characters.');
  }
  const headers = [
    `To: ${toList.join(', ')}`,
    ...(ccList.length ? [`Cc: ${ccList.join(', ')}`] : []),
    ...(bccList.length ? [`Bcc: ${bccList.join(', ')}`] : []),
    `Subject: =?UTF-8?B?${btoa(unescape(encodeURIComponent(cleanSubject)))}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit'
  ];
  if (replyTo) headers.splice(1, 0, `Reply-To: ${emailAddress(replyTo)}`);
  if (inReplyTo) headers.splice(1, 0, `In-Reply-To: ${safeHeader(inReplyTo, 'In-Reply-To')}`);
  if (references) headers.splice(1, 0, `References: ${safeHeader(references, 'References')}`);
  const message = headers.join('\r\n') + '\r\n\r\n' + text.replace(/\r?\n/g, '\r\n');
  return encodeUtf8Base64Url(message);
}

async function gmailRequest(accessToken, path, { method = 'GET', body, fetchImpl = globalThis.fetch } = {}) {
  if (!clean(accessToken)) throw new TypeError('A connected Google access token is required.');
  const response = await fetchImpl(`${GMAIL_API}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error?.message || `Gmail request failed (${response.status}).`);
    error.status = response.status;
    error.providerStatus = payload?.error?.status || null;
    throw error;
  }
  return payload;
}

export async function getConnectedGmailIdentity({ accessToken, fetchImpl }) {
  const profile = await gmailRequest(accessToken, 'profile', { fetchImpl });
  return Object.freeze({
    emailAddress: clean(profile.emailAddress).toLowerCase(),
    messagesTotal: Number.isSafeInteger(profile.messagesTotal) ? profile.messagesTotal : null,
    threadsTotal: Number.isSafeInteger(profile.threadsTotal) ? profile.threadsTotal : null
  });
}

export async function createGmailDraft({ accessToken, message, fetchImpl }) {
  const raw = buildGmailRawMessage(message);
  const result = await gmailRequest(accessToken, 'drafts', {
    method: 'POST', body: { message: { raw } }, fetchImpl
  });
  if (!result.id || !result.message?.id) throw new Error('Gmail did not confirm draft creation.');
  return Object.freeze({ draftId: result.id, messageId: result.message.id, status: 'DRAFT_CREATED' });
}

export async function sendApprovedGmailDraft({ accessToken, draftId, fetchImpl }) {
  const id = clean(draftId);
  if (!/^r-[A-Za-z0-9_-]{1,200}$|^[A-Za-z0-9_-]{1,200}$/.test(id)) {
    throw new TypeError('A valid Gmail draft ID is required.');
  }
  const result = await gmailRequest(accessToken, 'drafts/send', {
    method: 'POST', body: { id }, fetchImpl
  });
  if (!result.id || !result.threadId) throw new Error('Gmail did not confirm the sent message.');
  return Object.freeze({
    messageId: result.id,
    threadId: result.threadId,
    status: 'SENT_CONFIRMED'
  });
}
