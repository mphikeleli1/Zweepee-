export class IdempotencyManager {
  constructor(dbOrKv = null, kvNamespace = null) {
    this.db = dbOrKv?.prepare ? dbOrKv : null;
    this.kv = kvNamespace || (this.db ? null : dbOrKv);
    this.fallbackStore = new Map();
    this.claimTokens = new Map();
    this.leaseTimers = new Map();
    this.leaseRenewals = new Map();
    this.leaseLost = new Map();
  }

  startLeaseRenewal(keyValue, ownerToken) {
    let lost = false;
    let inFlight = Promise.resolve();
    const timer = setInterval(() => {
      inFlight = inFlight.then(async () => {
        if (lost) return;
        try {
          const result = await this.db.prepare(`UPDATE idempotency_events
            SET updated_at=?
            WHERE idempotency_key=? AND status='PROCESSING' AND lock_token=?`)
            .bind(Date.now(), keyValue, ownerToken).run();
          if (Number(result?.meta?.changes || 0) !== 1) lost = true;
        } catch (error) {
          lost = true;
          console.error('[idempotency] lease renewal failed:', error?.message || 'unknown');
        }
      });
    }, 40000);
    this.leaseTimers.set(keyValue, timer);
    this.leaseRenewals.set(keyValue, () => inFlight);
    this.leaseLost.set(keyValue, () => lost);
  }

  async stopLeaseRenewal(keyValue) {
    const timer = this.leaseTimers.get(keyValue);
    if (timer) clearInterval(timer);
    const waitForRenewal = this.leaseRenewals.get(keyValue);
    if (waitForRenewal) await waitForRenewal();
    const lost = this.leaseLost.get(keyValue)?.() === true;
    this.leaseTimers.delete(keyValue);
    this.leaseRenewals.delete(keyValue);
    this.leaseLost.delete(keyValue);
    return lost;
  }

  async checkAndLock(idempotencyKey, ttlSeconds = 86400) {
    if (!idempotencyKey) throw new Error('Idempotency key is required');
    const keyValue = String(idempotencyKey);
    const key = `idempotency:${keyValue}`;

    if (this.db?.prepare) {
      const now = Date.now();
      const ownerToken = crypto.randomUUID();
      const inserted = await this.db.prepare(`INSERT INTO idempotency_events
        (idempotency_key, status, updated_at, data_json, lock_token)
        VALUES (?, 'PROCESSING', ?, NULL, ?)
        ON CONFLICT(idempotency_key) DO NOTHING`)
        .bind(keyValue, now, ownerToken).run();
      if (Number(inserted?.meta?.changes || 0) === 1) {
        this.claimTokens.set(keyValue, ownerToken);
        this.startLeaseRenewal(keyValue, ownerToken);
        return { isDuplicate: false, record: { status: 'PROCESSING', timestamp: now, ownerToken } };
      }

      const existing = await this.db.prepare('SELECT status, updated_at, data_json, lock_token FROM idempotency_events WHERE idempotency_key = ?')
        .bind(keyValue).first();
      if (existing?.status === 'COMPLETED') {
        let data = null;
        try { data = existing.data_json ? JSON.parse(existing.data_json) : null; } catch { data = null; }
        return { isDuplicate: true, record: { status: 'COMPLETED', timestamp: existing.updated_at, data } };
      }
      if (!existing || now - Number(existing.updated_at || 0) < 120000) {
        return { isDuplicate: true, record: { status: existing?.status || 'PROCESSING', timestamp: existing?.updated_at || now } };
      }

      // Reclaim only the exact stale lease observed above. The previous owner's
      // token is part of the compare-and-swap, so concurrent reclaimers cannot win.
      const reclaimed = await this.db.prepare(`UPDATE idempotency_events
        SET status='PROCESSING', updated_at=?, data_json=NULL, lock_token=?
        WHERE idempotency_key=? AND status='PROCESSING' AND updated_at=? AND lock_token IS ?`)
        .bind(now, ownerToken, keyValue, Number(existing.updated_at), existing.lock_token ?? null).run();
      if (Number(reclaimed?.meta?.changes || 0) === 1) {
        this.claimTokens.set(keyValue, ownerToken);
        this.startLeaseRenewal(keyValue, ownerToken);
        return { isDuplicate: false, record: { status: 'PROCESSING', timestamp: now, ownerToken } };
      }
      return { isDuplicate: true, record: { status: 'PROCESSING', timestamp: now } };
    }

    // KV get/put is not an atomic compare-and-set. Keep this legacy path for
    // non-payment uses only; payment webhooks require the D1 path above.
    if (this.kv) {
      const existing = await this.kv.get(key);
      if (existing) {
        let record;
        try { record = JSON.parse(existing); } catch { record = null; }
        if (record?.status === 'COMPLETED') return { isDuplicate: true, record };
        if (record?.status === 'PROCESSING' && Date.now() - Number(record.timestamp || 0) < 120000) {
          return { isDuplicate: true, record };
        }
        await this.kv.delete(key);
      }
      const initialRecord = { status: 'PROCESSING', timestamp: Date.now() };
      await this.kv.put(key, JSON.stringify(initialRecord), { expirationTtl: ttlSeconds });
      return { isDuplicate: false, record: initialRecord };
    }

    if (this.fallbackStore.has(key)) return { isDuplicate: true, record: this.fallbackStore.get(key) };
    const initialRecord = { status: 'PROCESSING', timestamp: Date.now() };
    this.fallbackStore.set(key, initialRecord);
    return { isDuplicate: false, record: initialRecord };
  }

  async assertOwned(idempotencyKey, ownerToken = this.claimTokens.get(String(idempotencyKey))) {
    const keyValue = String(idempotencyKey || '');
    if (!this.db?.prepare || !keyValue || typeof ownerToken !== 'string' || !ownerToken) {
      const error = new Error('A live D1 idempotency claim is required');
      error.code = 'IDEMPOTENCY_OWNERSHIP_UNAVAILABLE';
      throw error;
    }
    const row = await this.db.prepare(`SELECT status, lock_token, updated_at FROM idempotency_events
      WHERE idempotency_key=? LIMIT 1`).bind(keyValue).first();
    if (row?.status !== 'PROCESSING' || row.lock_token !== ownerToken ||
        Date.now() - Number(row.updated_at || 0) >= 120000 ||
        this.leaseLost.get(keyValue)?.() === true) {
      const error = new Error('Idempotency claim ownership was lost');
      error.code = 'IDEMPOTENCY_OWNERSHIP_LOST';
      throw error;
    }
    return true;
  }

  // Stop renewing an unresolved claim without deleting it. The durable row
  // remains PROCESSING for the stale window, then a later owner may reclaim it
  // with the existing updated_at + lock_token compare-and-set.
  async abandon(idempotencyKey, ownerToken = this.claimTokens.get(String(idempotencyKey))) {
    const keyValue = String(idempotencyKey || '');
    if (!this.db?.prepare || !keyValue || typeof ownerToken !== 'string' || !ownerToken) {
      const error = new Error('A live D1 idempotency claim is required to abandon');
      error.code = 'IDEMPOTENCY_OWNERSHIP_UNAVAILABLE';
      throw error;
    }
    const lost = await this.stopLeaseRenewal(keyValue);
    const row = await this.db.prepare(`SELECT status, lock_token FROM idempotency_events
      WHERE idempotency_key=? LIMIT 1`).bind(keyValue).first();
    if (lost || row?.status !== 'PROCESSING' || row.lock_token !== ownerToken) {
      this.claimTokens.delete(keyValue);
      const error = new Error('Idempotency claim ownership was lost before abandonment');
      error.code = 'IDEMPOTENCY_OWNERSHIP_LOST';
      throw error;
    }
    this.claimTokens.delete(keyValue);
    return true;
  }

  async release(idempotencyKey, ownerToken = this.claimTokens.get(String(idempotencyKey))) {
    const keyValue = String(idempotencyKey);
    const key = `idempotency:${keyValue}`;
    if (this.db?.prepare) {
      if (!ownerToken) throw new Error('Idempotency owner token is required to release a D1 claim');
      await this.stopLeaseRenewal(keyValue);
      const result = await this.db.prepare("DELETE FROM idempotency_events WHERE idempotency_key=? AND status='PROCESSING' AND lock_token=?")
        .bind(keyValue, ownerToken).run();
      const released = Number(result?.meta?.changes || 0) === 1;
      if (released) this.claimTokens.delete(keyValue);
      return released;
    }
    if (this.kv) await this.kv.delete(key);
    else this.fallbackStore.delete(key);
    return true;
  }

  async complete(idempotencyKey, responseData, ttlSeconds = 86400, ownerToken = this.claimTokens.get(String(idempotencyKey))) {
    const keyValue = String(idempotencyKey);
    const key = `idempotency:${keyValue}`;
    const record = { status: 'COMPLETED', data: responseData, timestamp: Date.now() };

    if (this.db?.prepare) {
      if (!ownerToken) throw new Error('Idempotency owner token is required to complete a D1 claim');
      const leaseLost = await this.stopLeaseRenewal(keyValue);
      if (leaseLost) {
        const error = new Error('Idempotency claim lease was lost before completion');
        error.code = 'IDEMPOTENCY_OWNERSHIP_LOST';
        throw error;
      }
      const result = await this.db.prepare("UPDATE idempotency_events SET status='COMPLETED', updated_at=?, data_json=?, lock_token=NULL WHERE idempotency_key=? AND status='PROCESSING' AND lock_token=?")
        .bind(record.timestamp, JSON.stringify(responseData), keyValue, ownerToken).run();
      if (Number(result?.meta?.changes || 0) !== 1) {
        const error = new Error('Idempotency claim ownership was lost before completion');
        error.code = 'IDEMPOTENCY_OWNERSHIP_LOST';
        throw error;
      }
      this.claimTokens.delete(keyValue);
    } else if (this.kv) {
      await this.kv.put(key, JSON.stringify(record), { expirationTtl: ttlSeconds });
    } else {
      this.fallbackStore.set(key, record);
    }
    return record;
  }
}
