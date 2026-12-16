const ALLOWED_PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);

export async function quarantineWhatsAppInboundEvent(db, {
  provider, rawBody, itemIndex, reason = 'MISSING_PROVIDER_MESSAGE_ID',
  eventType = 'incomingMessageReceived', now = Date.now()
} = {}) {
  if (!db?.prepare) throw new Error('DURABLE_INBOUND_QUARANTINE_UNAVAILABLE');
  if (!ALLOWED_PROVIDERS.has(provider)) throw new Error('INVALID_INBOUND_QUARANTINE_PROVIDER');
  if (typeof rawBody !== 'string' || !Number.isSafeInteger(itemIndex) || itemIndex < 0) {
    throw new Error('INVALID_INBOUND_QUARANTINE_FINGERPRINT_INPUT');
  }
  if (!['MISSING_PROVIDER_MESSAGE_ID', 'INVALID_PROVIDER_MESSAGE_ID', 'MISSING_SENDER_ID', 'INVALID_SENDER_ID'].includes(reason)) throw new Error('INVALID_INBOUND_QUARANTINE_REASON');

  // Store only a one-way fingerprint: never persist message text, phone numbers,
  // media URLs, or the raw provider payload in the rejection ledger.
  const material = new TextEncoder().encode(`${provider}\\0${itemIndex}\\0${rawBody}`);
  const digest = await crypto.subtle.digest('SHA-256', material);
  const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const safeEventType = provider === 'GREEN_API' ? 'incomingMessageReceived' : 'META_MESSAGE';

  const result = await db.prepare(`INSERT OR IGNORE INTO whatsapp_inbound_rejections
    (provider, fingerprint, reason, event_type, created_at)
    VALUES (?, ?, ?, ?, ?)`).bind(provider, fingerprint, reason, safeEventType, now).run();
  if (!result || result.success === false) throw new Error('INBOUND_QUARANTINE_WRITE_FAILED');
  return { fingerprint, inserted: Number(result.meta?.changes || 0) === 1 };
}
