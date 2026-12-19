/**
 * Durable provider-event lifecycle for payment webhooks.
 *
 * Paystack is intentionally not added to the WhatsApp inbound-event store:
 * payment provider events have different identity, payload, retry and recovery
 * semantics. Raw webhook bodies and secrets are never persisted here.
 */
const PROVIDER = 'PAYSTACK';
const DEFAULT_LEASE_MS = 5 * 60 * 1000;

function requiredText(value, name, max = 200) {
  const text = String(value ?? '').trim();
  if (!text || text.length > max) throw new TypeError(name + ' is required');
  return text;
}

function safeIntegerOrNull(value, name) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) throw new TypeError(name + ' is invalid');
  return number;
}

function decode(row) {
  if (!row) return null;
  let result = null;
  try { result = row.result_json ? JSON.parse(row.result_json) : null; } catch {}
  return {
    provider: row.provider,
    eventId: row.provider_event_id,
    eventType: row.event_type,
    transactionId: row.provider_transaction_id || null,
    paymentReference: row.payment_reference || null,
    amountCents: row.amount_cents === null ? null : Number(row.amount_cents),
    currency: row.currency || null,
    status: row.status,
    attemptCount: Number(row.attempt_count || 0),
    result,
    lastErrorCode: row.last_error_code || null,
    updatedAt: Number(row.updated_at || 0)
  };
}

export class D1PaystackProviderEventStore {
  constructor(db, { leaseMs = DEFAULT_LEASE_MS, now = () => Date.now(), createToken = () => crypto.randomUUID() } = {}) {
    if (!db?.prepare || typeof db.batch !== 'function') throw new TypeError('D1 is required for payment provider-event persistence');
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 30_000 || leaseMs > 15 * 60_000) {
      throw new TypeError('Payment provider-event lease must be between 30 seconds and 15 minutes');
    }
    this.db = db;
    this.leaseMs = leaseMs;
    this.now = now;
    this.createToken = createToken;
  }

  async claim(input = {}) {
    const eventId = requiredText(input.eventId, 'Paystack event ID', 180);
    const eventType = requiredText(input.eventType, 'Paystack event type', 100);
    const transactionId = input.transactionId === undefined || input.transactionId === null
      ? null : requiredText(input.transactionId, 'Provider transaction ID', 40);
    const reference = input.paymentReference === undefined || input.paymentReference === null
      ? null : requiredText(input.paymentReference, 'Payment reference', 120);
    const amount = safeIntegerOrNull(input.amountCents, 'Payment amount');
    const currency = input.currency === undefined || input.currency === null
      ? null : requiredText(input.currency, 'Payment currency', 8).toUpperCase();
    const now = Number(this.now());
    const leaseToken = requiredText(this.createToken(), 'Lease token', 200);
    const leaseExpiresAt = now + this.leaseMs;

    const inserted = await this.db.prepare(`INSERT INTO core_payment_provider_events
      (provider, provider_event_id, event_type, provider_transaction_id, payment_reference,
       amount_cents, currency, status, lease_token, lease_expires_at, attempt_count,
       created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'PROCESSING', ?, ?, 1, ?, ?)
      ON CONFLICT(provider, provider_event_id) DO NOTHING`)
      .bind(PROVIDER, eventId, eventType, transactionId, reference, amount, currency,
        leaseToken, leaseExpiresAt, now, now).run();

    let row = await this.db.prepare(`SELECT * FROM core_payment_provider_events
      WHERE provider=? AND provider_event_id=?`).bind(PROVIDER, eventId).first();
    if (!row) throw new Error('PAYMENT_EVENT_CLAIM_PERSISTENCE_FAILED');

    // D1 reports one changed row for a newly inserted claim. Also compare the
    // unique lease token for adapters/mocks that omit meta.changes. Without
    // this check, the fresh PROCESSING row would be mistaken for another
    // isolate's live lease and every first delivery would be rejected.
    if (Number(inserted?.meta?.changes || 0) === 1 || row.lease_token === leaseToken) {
      return { claimed: true, leaseToken, record: decode(row) };
    }

    if (row.status === 'COMPLETED') {
      return { claimed: false, duplicate: true, completed: true, record: decode(row) };
    }
    if (row.status === 'PROCESSING' && Number(row.lease_expires_at || 0) > now) {
      return { claimed: false, duplicate: true, completed: false, record: decode(row) };
    }

    const previousStatus = row.status;
    const previousToken = row.lease_token ?? null;
    const previousExpiry = row.lease_expires_at ?? null;
    const reclaimed = await this.db.prepare(`UPDATE core_payment_provider_events
      SET status='PROCESSING', lease_token=?, lease_expires_at=?, attempt_count=attempt_count+1,
          last_error_code=NULL, updated_at=?
      WHERE provider=? AND provider_event_id=? AND status=?
        AND lease_token IS ? AND lease_expires_at IS ?`)
      .bind(leaseToken, leaseExpiresAt, now, PROVIDER, eventId,
        previousStatus, previousToken, previousExpiry).run();
    if (Number(reclaimed?.meta?.changes || 0) !== 1) {
      row = await this.db.prepare(`SELECT * FROM core_payment_provider_events
        WHERE provider=? AND provider_event_id=?`).bind(PROVIDER, eventId).first();
      return { claimed: false, duplicate: true, completed: row?.status === 'COMPLETED', record: decode(row) };
    }
    row = await this.db.prepare(`SELECT * FROM core_payment_provider_events
      WHERE provider=? AND provider_event_id=?`).bind(PROVIDER, eventId).first();
    return { claimed: true, leaseToken, record: decode(row) };
  }

  async complete(eventId, leaseToken, result = {}) {
    const id = requiredText(eventId, 'Paystack event ID', 180);
    const token = requiredText(leaseToken, 'Payment event lease token', 200);
    const now = Number(this.now());
    const safeResult = JSON.stringify(result);
    if (safeResult.length > 16_384) throw new TypeError('Payment event result is too large');
    const updated = await this.db.prepare(`UPDATE core_payment_provider_events
      SET status='COMPLETED', result_json=?, lease_token=NULL, lease_expires_at=NULL,
          last_error_code=NULL, updated_at=?
      WHERE provider=? AND provider_event_id=? AND status='PROCESSING' AND lease_token=?`)
      .bind(safeResult, now, PROVIDER, id, token).run();
    if (Number(updated?.meta?.changes || 0) !== 1) {
      const error = new Error('PAYMENT_EVENT_LEASE_LOST_BEFORE_COMPLETION');
      error.code = 'PAYMENT_EVENT_LEASE_LOST';
      throw error;
    }
    return { completed: true, eventId: id };
  }

  async markRecoveryRequired(eventId, leaseToken, errorCode) {
    const id = requiredText(eventId, 'Paystack event ID', 180);
    const token = requiredText(leaseToken, 'Payment event lease token', 200);
    const code = String(errorCode || 'PAYMENT_EVENT_PROCESSING_UNCERTAIN').replace(/[^A-Z0-9_:-]/gi, '_').slice(0, 100);
    const updated = await this.db.prepare(`UPDATE core_payment_provider_events
      SET status='RECOVERY_REQUIRED', lease_token=NULL, lease_expires_at=NULL,
          last_error_code=?, updated_at=?
      WHERE provider=? AND provider_event_id=? AND status='PROCESSING' AND lease_token=?`)
      .bind(code, Number(this.now()), PROVIDER, id, token).run();
    if (Number(updated?.meta?.changes || 0) !== 1) {
      const error = new Error('PAYMENT_EVENT_LEASE_LOST_BEFORE_RECOVERY_MARK');
      error.code = 'PAYMENT_EVENT_LEASE_LOST';
      throw error;
    }
    return { recoveryRequired: true, eventId: id, errorCode: code };
  }

  async get(eventId) {
    const id = requiredText(eventId, 'Paystack event ID', 180);
    const row = await this.db.prepare(`SELECT * FROM core_payment_provider_events
      WHERE provider=? AND provider_event_id=?`).bind(PROVIDER, id).first();
    return decode(row);
  }

  async listRecoveryRequired({ limit = 50 } = {}) {
    const boundedLimit = Math.max(1, Math.min(100, Number(limit) || 50));
    const result = await this.db.prepare(`SELECT * FROM core_payment_provider_events
      WHERE provider=? AND (status='RECOVERY_REQUIRED' OR
        (status='PROCESSING' AND lease_expires_at<=?))
      ORDER BY updated_at ASC LIMIT ?`)
      .bind(PROVIDER, Number(this.now()), boundedLimit).all();
    return (result?.results || []).map(decode);
  }
}
