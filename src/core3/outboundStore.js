import { encryptInboundPayload, decryptInboundPayload } from "../whatsapp/inboundPayloadCrypto.js";

const PROVIDERS = new Set(["GREEN_API","META_WEBHOOK"]);
const safeId = value => typeof value === "string" && value.trim().length > 0 && value.length <= 256;

async function actorKey(actorId, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(actorId)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Durable outbound reply ledger.
 * An expired SENDING lease is deliberately NOT reclaimed: the provider may
 * already have accepted the message. Such rows require reconciliation.
 */
export function createCore3OutboundStore(db, {
  encryptionSecret, identitySecret, now = () => Date.now(), leaseMs = 60_000
} = {}) {
  if (!db?.prepare || typeof db.batch !== "function") throw new Error("CORE3_OUTBOUND_D1_UNAVAILABLE");
  if (typeof encryptionSecret !== "string" || encryptionSecret.length < 32) {
    throw new Error("CORE3_OUTBOUND_ENCRYPTION_KEY_REQUIRED");
  }
  if (typeof identitySecret !== "string" || identitySecret.length < 32) {
    throw new Error("CORE3_OUTBOUND_IDENTITY_KEY_REQUIRED");
  }
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 5_000 || leaseMs > 5 * 60_000) {
    throw new Error("CORE3_OUTBOUND_LEASE_INVALID");
  }

  async function enqueue({ provider, eventId, actorId, recipient, message }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        typeof recipient !== "string" || !recipient.trim() || recipient.length > 128 ||
        !message || typeof message !== "object" || Array.isArray(message) ||
        typeof message.text !== "string" || !message.text.trim() || message.text.length > 12000) {
      throw new Error("CORE3_OUTBOUND_ENQUEUE_INPUT_INVALID");
    }
    const timestamp = now();
    const actorDigest = await actorKey(actorId, identitySecret);
    const payload = { recipient, message };
    const payloadHash = await sha256(JSON.stringify(payload));
    const encrypted = await encryptInboundPayload(payload, encryptionSecret);
    if (typeof encrypted !== "string" || !encrypted.startsWith("enc:v1:")) {
      throw new Error("CORE3_OUTBOUND_ENCRYPTION_FAILED");
    }
    const inserted = await db.prepare(`INSERT OR IGNORE INTO core_v3_outbound_messages
      (provider,message_id,actor_id,payload_hash,payload_json,status,created_at,updated_at)
      SELECT ?,?,?,?,?, 'PENDING',?,?
      WHERE EXISTS (SELECT 1 FROM whatsapp_inbound_events
        WHERE provider=? AND message_id=? AND status='PROCESSING')`)
      .bind(provider,eventId,actorDigest,payloadHash,encrypted,timestamp,timestamp,provider,eventId).run();
    const row = await db.prepare(`SELECT actor_id,payload_hash,status
      FROM core_v3_outbound_messages WHERE provider=? AND message_id=? LIMIT 1`)
      .bind(provider,eventId).first();
    if (!row || row.actor_id !== actorDigest || row.payload_hash !== payloadHash) {
      throw new Error("CORE3_OUTBOUND_PERSISTENCE_CONFLICT");
    }
    return { status: row.status, replay: Number(inserted?.meta?.changes || 0) !== 1 };
  }

  async function claim({ provider, eventId, actorId }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId)) {
      throw new Error("CORE3_OUTBOUND_CLAIM_INPUT_INVALID");
    }
    const actorDigest = await actorKey(actorId, identitySecret);
    const timestamp = now();
    const token = crypto.randomUUID();
    const updated = await db.prepare(`UPDATE core_v3_outbound_messages
      SET status='SENDING',lease_token=?,lease_expires_at=?,attempt_count=attempt_count+1,updated_at=?
      WHERE provider=? AND message_id=? AND actor_id=? AND status='PENDING'`)
      .bind(token,timestamp+leaseMs,timestamp,provider,eventId,actorDigest).run();
    if (Number(updated?.meta?.changes || 0) !== 1) {
      const existing = await db.prepare(`SELECT status FROM core_v3_outbound_messages
        WHERE provider=? AND message_id=? AND actor_id=? LIMIT 1`)
        .bind(provider,eventId,actorDigest).first();
      if (!existing) throw new Error("CORE3_OUTBOUND_NOT_FOUND");
      return { claimed: false, status: existing.status };
    }
    const row = await db.prepare(`SELECT payload_json,lease_token,lease_expires_at
      FROM core_v3_outbound_messages WHERE provider=? AND message_id=? AND actor_id=? LIMIT 1`)
      .bind(provider,eventId,actorDigest).first();
    if (!row || row.lease_token !== token || Number(row.lease_expires_at) !== timestamp+leaseMs) {
      throw new Error("CORE3_OUTBOUND_CLAIM_NOT_CONFIRMED");
    }
    const payload = await decryptInboundPayload(row.payload_json,encryptionSecret);
    if (!payload || typeof payload.recipient !== "string" ||
        typeof payload.message?.text !== "string") {
      await markUncertain({ provider,eventId,actorId,token,code:"OUTBOUND_PAYLOAD_UNREADABLE" });
      throw new Error("CORE3_OUTBOUND_PAYLOAD_UNREADABLE");
    }
    return { claimed: true, token, leaseExpiresAt: Number(row.lease_expires_at), ...payload };
  }

  async function markSent({ provider,eventId,actorId,token,providerMessageId = null }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        !safeId(token) || (providerMessageId != null && !safeId(providerMessageId))) {
      throw new Error("CORE3_OUTBOUND_SENT_INPUT_INVALID");
    }
    const digest = await actorKey(actorId,identitySecret);
    const timestamp = now();
    const result = await db.prepare(`UPDATE core_v3_outbound_messages
      SET status='SENT',provider_message_id=?,sent_at=?,updated_at=?,lease_token=NULL,lease_expires_at=NULL,last_error_code=NULL
      WHERE provider=? AND message_id=? AND actor_id=? AND status='SENDING' AND lease_token=?`)
      .bind(providerMessageId,timestamp,timestamp,provider,eventId,digest,token).run();
    if (Number(result?.meta?.changes || 0) !== 1) throw new Error("CORE3_OUTBOUND_SENT_CONFLICT");
    return { status:"SENT" };
  }

  async function markUncertain({ provider,eventId,actorId,token,code = "OUTBOUND_DELIVERY_UNCERTAIN" }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        !safeId(token) || typeof code !== "string" || !/^[A-Z0-9_:-]{1,100}$/.test(code)) {
      throw new Error("CORE3_OUTBOUND_UNCERTAIN_INPUT_INVALID");
    }
    const digest = await actorKey(actorId,identitySecret);
    const result = await db.prepare(`UPDATE core_v3_outbound_messages
      SET status='UNCERTAIN',last_error_code=?,updated_at=?,lease_token=NULL,lease_expires_at=NULL
      WHERE provider=? AND message_id=? AND actor_id=? AND status='SENDING' AND lease_token=?`)
      .bind(code,now(),provider,eventId,digest,token).run();
    if (Number(result?.meta?.changes || 0) !== 1) throw new Error("CORE3_OUTBOUND_UNCERTAIN_CONFLICT");
    return { status:"UNCERTAIN" };
  }

  async function quarantineExpiredClaims({ provider,eventId,actorId }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId)) {
      throw new Error("CORE3_OUTBOUND_QUARANTINE_INPUT_INVALID");
    }
    const digest = await actorKey(actorId,identitySecret);
    const timestamp = now();
    const result = await db.prepare(`UPDATE core_v3_outbound_messages
      SET status='UNCERTAIN',last_error_code='OUTBOUND_SEND_LEASE_EXPIRED',updated_at=?,lease_token=NULL,lease_expires_at=NULL
      WHERE provider=? AND message_id=? AND actor_id=? AND status='SENDING' AND lease_expires_at<=?`)
      .bind(timestamp,provider,eventId,digest,timestamp).run();
    return { quarantined: Number(result?.meta?.changes || 0) };
  }

  // Only call this after the provider explicitly confirms that no message was sent.
  async function requeueAfterConfirmedNoSend({ provider,eventId,actorId,token }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) || !safeId(token)) {
      throw new Error("CORE3_OUTBOUND_REQUEUE_INPUT_INVALID");
    }
    const digest = await actorKey(actorId,identitySecret);
    const result = await db.prepare(`UPDATE core_v3_outbound_messages
      SET status='PENDING',updated_at=?,lease_token=NULL,lease_expires_at=NULL,last_error_code='PROVIDER_CONFIRMED_NO_SEND'
      WHERE provider=? AND message_id=? AND actor_id=? AND status='SENDING' AND lease_token=?`)
      .bind(now(),provider,eventId,digest,token).run();
    if (Number(result?.meta?.changes || 0) !== 1) throw new Error("CORE3_OUTBOUND_REQUEUE_CONFLICT");
    return { status:"PENDING" };
  }

  return Object.freeze({ enqueue,claim,markSent,markUncertain,requeueAfterConfirmedNoSend,quarantineExpiredClaims });
}
