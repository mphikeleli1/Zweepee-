export class IdempotencyManager {
  constructor(dbOrKv = null, kvNamespace = null) {
    this.db = kvNamespace ? dbOrKv : null;
    this.kv = kvNamespace || dbOrKv;
    this.fallbackStore = new Map();
  }

  async checkAndLock(idempotencyKey, ttlSeconds = 86400) {
    if (!idempotencyKey) {
      throw new Error("Idempotency key is required");
    }

    const key = `idempotency:${idempotencyKey}`;

    if (this.db?.prepare) {
      const now = Date.now();
      const inserted = await this.db.prepare("INSERT INTO idempotency_events (idempotency_key, status, updated_at, data_json) VALUES (?, 'PROCESSING', ?, NULL) ON CONFLICT(idempotency_key) DO NOTHING").bind(String(idempotencyKey), now).run();
      if (Number(inserted?.meta?.changes || 0) > 0) return { isDuplicate: false, record: { status: 'PROCESSING', timestamp: now } };
      const existing = await this.db.prepare('SELECT status, updated_at, data_json FROM idempotency_events WHERE idempotency_key = ?').bind(String(idempotencyKey)).first();
      if (existing?.status === 'COMPLETED') return { isDuplicate: true, record: { status: 'COMPLETED', timestamp: existing.updated_at, data: existing.data_json ? JSON.parse(existing.data_json) : null } };
      if (existing && now - Number(existing.updated_at || 0) < 120000) return { isDuplicate: true, record: { status: existing.status, timestamp: existing.updated_at } };
      const reclaimed = await this.db.prepare("UPDATE idempotency_events SET status = 'PROCESSING', updated_at = ?, data_json = NULL WHERE idempotency_key = ? AND status = 'PROCESSING' AND updated_at = ?").bind(now, String(idempotencyKey), Number(existing?.updated_at || 0)).run();
      return { isDuplicate: Number(reclaimed?.meta?.changes || 0) === 0, record: { status: 'PROCESSING', timestamp: now } };
    }

    if (this.kv) {
      const existing = await this.kv.get(key);
      if (existing) {
        let record;
        try { record = JSON.parse(existing); } catch (_) { record = null; }
        if (record?.status === "COMPLETED") return { isDuplicate: true, record };
        if (record?.status === "PROCESSING" && Date.now() - Number(record.timestamp || 0) < 120000) return { isDuplicate: true, record };
        await this.kv.delete(key);
      }
      const initialRecord = { status: "PROCESSING", timestamp: Date.now() };
      await this.kv.put(key, JSON.stringify(initialRecord), { expirationTtl: ttlSeconds });
      return { isDuplicate: false, record: initialRecord };
    } else {
      if (this.fallbackStore.has(key)) {
        return { isDuplicate: true, record: this.fallbackStore.get(key) };
      }
      const initialRecord = { status: "PROCESSING", timestamp: Date.now() };
      this.fallbackStore.set(key, initialRecord);
      return { isDuplicate: false, record: initialRecord };
    }
  }

  async release(idempotencyKey) {
    const key = `idempotency:${idempotencyKey}`;
    if (this.db?.prepare) await this.db.prepare("DELETE FROM idempotency_events WHERE idempotency_key = ? AND status = 'PROCESSING'").bind(String(idempotencyKey)).run();
    else if (this.kv) await this.kv.delete(key);
    else this.fallbackStore.delete(key);
  }

  async complete(idempotencyKey, responseData, ttlSeconds = 86400) {
    const key = `idempotency:${idempotencyKey}`;
    const record = { status: "COMPLETED", data: responseData, timestamp: Date.now() };

    if (this.db?.prepare) {
      await this.db.prepare("UPDATE idempotency_events SET status = 'COMPLETED', updated_at = ?, data_json = ? WHERE idempotency_key = ?").bind(record.timestamp, JSON.stringify(responseData), String(idempotencyKey)).run();
    } else if (this.kv) {
      await this.kv.put(key, JSON.stringify(record), { expirationTtl: ttlSeconds });
    } else {
      this.fallbackStore.set(key, record);
    }
    return record;
  }
}
