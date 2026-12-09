export class IdempotencyManager {
  constructor(kvNamespace) {
    this.kv = kvNamespace;
    this.fallbackStore = new Map();
  }

  async checkAndLock(idempotencyKey, ttlSeconds = 86400) {
    if (!idempotencyKey) {
      throw new Error("Idempotency key is required");
    }

    const key = `idempotency:${idempotencyKey}`;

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
    if (this.kv) await this.kv.delete(key);
    else this.fallbackStore.delete(key);
  }

  async complete(idempotencyKey, responseData, ttlSeconds = 86400) {
    const key = `idempotency:${idempotencyKey}`;
    const record = { status: "COMPLETED", data: responseData, timestamp: Date.now() };

    if (this.kv) {
      await this.kv.put(key, JSON.stringify(record), { expirationTtl: ttlSeconds });
    } else {
      this.fallbackStore.set(key, record);
    }
    return record;
  }
}
