import { reserveActionApproval, releaseActionApproval, consumeActionApproval } from './approvalLedger.js';
/**
 * Sentinel approval gate. Anything that leaves the chat on the owner's behalf (a message to a third party)
 * is first PREPARED, shown word for word, and only released when the owner types YES.
 * Rules: typed approval only (never voice), single use, expires in 10 minutes, bound to the exact payload
 * (a hash is stored and re-checked), one pending approval per user, every decision is audit-logged.
 */
export const APPROVAL_TTL_MS = 10 * 60 * 1000;
const mem = new Map();
const aKey = (w) => `approval:${w}`; const logKey = (w) => `audit:${w}`;

const get = async (kv, k) => { try { return kv ? await kv.get(k) : (mem.get(k) ?? null); } catch { return null; } };
const put = async (kv, k, v) => { if (kv) await kv.put(k, v, { expirationTtl: 60 * 60 * 24 * 30 }); else mem.set(k, v); };
const del = async (kv, k) => { if (kv) await kv.delete(k); else mem.delete(k); };

/** South African numbers only: 0821234567, +27 82 123 4567, 27821234567 -> 27821234567. Anything else -> null. */
export function normaliseZaNumber(raw) {
  let d = String(raw || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
  if (/^0\d{9}$/.test(d)) d = `27${d.slice(1)}`;
  return /^27[1-8]\d{8}$/.test(d) ? d : null;
}

export async function hashPayload(obj) {
  const data = new TextEncoder().encode(JSON.stringify(obj));
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function audit(kv, waId, entry) {
  let log = [];
  try { log = JSON.parse((await get(kv, logKey(waId))) || '[]'); } catch { log = []; }
  log.push({ at: new Date().toISOString(), ...entry });
  await put(kv, logKey(waId), JSON.stringify(log.slice(-50)));
}

export async function requestApproval(kv, waId, { action, ref, to, text }, now = Date.now(), db = null) {
  // KV has no atomic compare-and-consume primitive. Never authorize an external
  // side effect from a KV-only approval record in a deployed Worker.
  if (!db?.prepare || typeof db.batch !== 'function') {
    return '🛡️ Approval is temporarily unavailable because secure single-use approval storage is not connected. Nothing has been sent or called. Please try again later.';
  }
  const approvalId = crypto.randomUUID();
  const payload = { action, ref, to, text, approvalId, ...(action === 'PLACE_PHONE_CALL' ? { actionId: crypto.randomUUID() } : {}) };
  const rec = { payload, hash: await hashPayload(payload), expires: now + APPROVAL_TTL_MS };
  if (db?.prepare) {
    const reserved = await reserveActionApproval(db, {
      userId: String(waId), approvalId, domain: 'SENTINEL', action,
      resourceId: String(ref), payloadHash: rec.hash, expiresAt: rec.expires, now
    });
    if (!reserved) return '🛡️ Another action is already awaiting your approval. Resolve it first. Nothing has been sent or called.';
    try {
      await db.prepare('INSERT INTO sentinel_approvals (user_id, payload_json, payload_hash, expires_at) VALUES (?, ?, ?, ?)').bind(String(waId), JSON.stringify(payload), rec.hash, rec.expires).run();
    } catch (error) {
      await releaseActionApproval(db, { userId: String(waId), approvalId, domain: 'SENTINEL', action, resourceId: String(ref), payloadHash: rec.hash });
      throw error;
    }
  } else {
    await put(kv, aKey(waId), JSON.stringify(rec));
  }
  await audit(kv, waId, { event: 'requested', action, ref, to });
  if (action === 'PLACE_PHONE_CALL') {
    return [
      `🛡️ *Approval needed before I place a phone call.*`,
      `mrAI will place an AI-assisted call to *${to}*.`,
      `*Purpose:* ${text}`,
      `Reply *YES* to place this call, or *NO* to cancel. This approval expires in 10 minutes and works once.`
    ].join('\n\n');
  }
  return [
    `🛡️ *Approval needed before I send anything.*`,
    `I will send this exact message to *+${to}*:`,
    `──────────\n${text}\n──────────`,
    `Reply *YES* to send it, or *NO* to cancel. This approval expires in 10 minutes and works once.`
  ].join('\n\n');
}

export const isYes = (t) => /^\s*(yes|y|yes send|yes please|confirm|approve|send it)\s*[.!]?\s*$/i.test(t);
export const isNo = (t) => /^\s*(no|n|nope|cancel|stop|don'?t send|do not send)\s*[.!]?\s*$/i.test(t);

/** Returns null when there is nothing pending or the message is not a yes/no. */
export async function decide(kv, waId, text, { viaVoice = false, now = Date.now(), db = null } = {}) {
  const yes = isYes(text); const no = isNo(text);
  if (!yes && !no) return null;
  // Every deployed approval must use the durable, atomic D1 ledger. KV and
  // process memory are not acceptable substitutes, even when both are absent.
  if (!db?.prepare || typeof db.batch !== 'function') {
    return { text: '🛡️ I cannot safely verify or consume that approval right now because secure single-use approval storage is unavailable. No action has been performed. Please try again later.' };
  }
  let rec = null;
  if (db?.prepare) {
    if (yes && viaVoice) {
      const pending = await db.prepare('SELECT payload_json, payload_hash, expires_at FROM sentinel_approvals WHERE user_id = ?').bind(String(waId)).first();
      if (!pending) return null;
      return { text: '🛡️ For your safety I cannot accept an approval from a voice note. Please *type* YES to send, or NO to cancel.' };
    }
    // DELETE ... RETURNING is a single atomic consume: only one concurrent YES can win.
    const consumed = await db.prepare('DELETE FROM sentinel_approvals WHERE user_id = ? RETURNING payload_json, payload_hash, expires_at').bind(String(waId)).first();
    if (consumed) rec = { payload: JSON.parse(consumed.payload_json), hash: consumed.payload_hash, expires: Number(consumed.expires_at) };
  } else {
    try { rec = JSON.parse((await get(kv, aKey(waId))) || 'null'); } catch { rec = null; }
    if (rec && !(yes && viaVoice)) await del(kv, aKey(waId));
  }
  if (!rec) return null;
  if (yes && viaVoice) return { text: '🛡️ For your safety I cannot accept an approval from a voice note. Please *type* YES to send, or NO to cancel.' };
  if ((await hashPayload(rec.payload)) !== rec.hash) {
    if (db?.prepare && rec.payload?.approvalId) await releaseActionApproval(db, { userId: String(waId), approvalId: rec.payload.approvalId, domain: 'SENTINEL', action: rec.payload.action, resourceId: String(rec.payload.ref), payloadHash: rec.hash });
    await audit(kv, waId, { event: 'tamper', ref: rec.payload.ref });
    return { text: 'Something changed in that message, so I did *not* send it. Please ask me again.' };
  }
  if (db?.prepare) {
    if (!rec.payload?.approvalId) return { text: '🛡️ This older approval cannot be safely verified. Nothing has been sent or called. Please request it again.' };
    if (no || now >= rec.expires) {
      await releaseActionApproval(db, { userId: String(waId), approvalId: rec.payload.approvalId, domain: 'SENTINEL', action: rec.payload.action, resourceId: String(rec.payload.ref), payloadHash: rec.hash });
    } else {
      const consumed = await consumeActionApproval(db, {
        userId: String(waId), approvalId: rec.payload.approvalId, domain: 'SENTINEL',
        action: rec.payload.action, resourceId: String(rec.payload.ref), payloadHash: rec.hash, now
      });
      if (!consumed) return { text: '🛡️ I could not match this reply to the one live approval for that exact action. Nothing has been sent or called.' };
    }
  }
  if (no) { await audit(kv, waId, { event: 'declined', ref: rec.payload.ref }); return { text: 'Okay, I have *not* sent it. Nothing left this chat. 👍' }; }
  if (now >= rec.expires) { await audit(kv, waId, { event: 'expired', ref: rec.payload.ref }); return { text: 'That approval expired, so I did *not* send anything. Ask me to send it again if you still want to.' }; }
  await audit(kv, waId, { event: 'approved', ref: rec.payload.ref, to: rec.payload.to });
  return { approved: true, payload: rec.payload, text: `✅ Approved. Sending ${rec.payload.ref} to +${rec.payload.to} now.` };
}

export async function readAudit(kv, waId) {
  try { return JSON.parse((await get(kv, logKey(waId))) || '[]'); } catch { return []; }
}
