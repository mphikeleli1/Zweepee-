const LEASE_MS = 5 * 60 * 1000;
const DEFAULT_WAIT_MS = 20 * 1000;
const RETRY_MS = 100;

/**
 * Serialize a sender's message handling across Worker isolates using an
 * atomic D1 lease. A handler may report success only while its ownership
 * token is still current; an expired or replaced lease is a hard failure.
 */
export async function withWhatsAppSessionLock(db, senderId, work, options = {}) {
  if (!db?.prepare) throw new Error('Durable WhatsApp session locking is unavailable.');
  const sender = String(senderId || '').trim();
  if (!sender) throw new Error('A sender ID is required for session locking.');
  const token = crypto.randomUUID();
  const waitMs = Number.isFinite(options.waitMs) ? options.waitMs : DEFAULT_WAIT_MS;
  const retryMs = Number.isFinite(options.retryMs) ? options.retryMs : RETRY_MS;
  const leaseMs = Number.isFinite(options.leaseMs) ? options.leaseMs : LEASE_MS;
  const deadline = Date.now() + waitMs;
  let acquired = false;

  while (Date.now() <= deadline) {
    const now = Date.now();
    const result = await db.prepare(`INSERT INTO whatsapp_session_locks
      (sender_id, lock_token, expires_at, acquired_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(sender_id) DO UPDATE SET
        lock_token=excluded.lock_token,
        expires_at=excluded.expires_at,
        acquired_at=excluded.acquired_at
      WHERE whatsapp_session_locks.expires_at <= ?`)
      .bind(sender, token, now + leaseMs, now, now).run();
    if (Number(result?.meta?.changes) === 1) {
      acquired = true;
      break;
    }
    await new Promise(resolve => setTimeout(resolve, retryMs));
  }

  if (!acquired) {
    const error = new Error('This WhatsApp conversation is busy. Please retry shortly.');
    error.code = 'SESSION_LOCK_TIMEOUT';
    throw error;
  }

  let leaseLost = false;
  let renewalInFlight = Promise.resolve();
  const renewal = setInterval(() => {
    if (leaseLost) return;
    renewalInFlight = renewalInFlight.then(async () => {
      if (leaseLost) return;
      try {
        const now = Date.now();
        const result = await db.prepare(`UPDATE whatsapp_session_locks
          SET expires_at=?
          WHERE sender_id=? AND lock_token=? AND expires_at>?`)
          .bind(now + leaseMs, sender, token, now).run();
        if (Number(result?.meta?.changes) !== 1) leaseLost = true;
      } catch (error) {
        leaseLost = true;
        console.error('[whatsapp-session-lock] lease renewal failed:', error?.message || 'unknown');
      }
    });
  }, Math.max(1000, Math.floor(leaseMs / 3)));

  try {
    const result = await work();
    clearInterval(renewal);
    await renewalInFlight;
    const current = await db.prepare(`SELECT lock_token, expires_at
      FROM whatsapp_session_locks WHERE sender_id=?`).bind(sender).first();
    if (leaseLost || current?.lock_token !== token || Number(current?.expires_at) <= Date.now()) {
      const error = new Error('WhatsApp session lock ownership was lost before the handler completed.');
      error.code = 'SESSION_LOCK_LOST';
      throw error;
    }
    return result;
  } finally {
    clearInterval(renewal);
    try {
      await renewalInFlight;
      await db.prepare('DELETE FROM whatsapp_session_locks WHERE sender_id=? AND lock_token=?')
        .bind(sender, token).run();
    } catch (error) {
      // The lease expires automatically; ownership-token checks prevent
      // cleanup from deleting a newer holder's lock.
      console.error('[whatsapp-session-lock] release failed; lease will expire:', error?.message || 'unknown');
    }
  }
}
