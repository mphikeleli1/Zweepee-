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
  const payload = { action, ref, to, text, ...(action === 'PLACE_PHONE_CALL' ? { actionId: crypto.randomUUID() } : {}) };
  const rec = { payload, hash: await hashPayload(payload), expires: now + APPROVAL_TTL_MS };
  if (db?.prepare) {
    await db.prepare('INSERT INTO sentinel_approvals (user_id, payload_json, payload_hash, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET payload_json = excluded.payload_json, payload_hash = excluded.payload_hash, expires_at = excluded.expires_at').bind(String(waId), JSON.stringify(payload), rec.hash, rec.expires).run();
  } else {
    await put(kv, aKey(waId), JSON.stringify(rec));
  }
  await audit(kv, waId, { event: 'requested', action, ref, to });
  if (action === 'PLACE_PHONE_CALL') {
    return [
      `🛡️ *Approval needed before I place a phone call.*`,
      `mrAI will place an AI-assisted call to *${to}*.`,
      `*Purpose:* ${text}`,
      `Reply *YES ${ref}* to place this call, or *NO ${ref}* to cancel. This approval expires in 10 minutes and works once.`
    ].join('\n\n');
  }
  return [
    `🛡️ *Approval needed before I send anything.*`,
    `I will send this exact message to *+${to}*:`,
    `──────────\n${text}\n──────────`,
    `Reply *YES ${ref}* to send it, or *NO ${ref}* to cancel. This approval expires in 10 minutes and works once.`
  ].join('\n\n');
}

function parseDecision(text) {
  const match = String(text || '').trim().match(/^(YES|APPROVE|SEND IT|NO|DECLINE|CANCEL)\s+([A-Z0-9][A-Z0-9-]{1,63})[.! ]*$/i);
  if (!match) return null;
  return { yes: /^(YES|APPROVE|SEND IT)$/i.test(match[1]), ref: match[2].toUpperCase() };
}

export const isYes = (text) => !!parseDecision(text)?.yes;
export const isNo = (text) => {
  const parsed = parseDecision(text);
  return !!parsed && !parsed.yes;
};

/** Only an action-reference-bound, typed decision can consume an approval. */
export async function decide(kv, waId, text, { viaVoice = false, now = Date.now(), db = null } = {}) {
  const command = parseDecision(text);
  const generic = String(text || '').trim().match(/^(YES|Y|APPROVE|SEND IT|NO|N|NOPE|DECLINE|CANCEL|STOP)[.! ]*$/i);
  if (!command && !generic) return null;

  let rec = null;
  if (db?.prepare) {
    const pending = await db.prepare('SELECT payload_json, payload_hash, expires_at FROM sentinel_approvals WHERE user_id = ?')
      .bind(String(waId)).first();
    if (pending) rec = { payload: JSON.parse(pending.payload_json), hash: pending.payload_hash, expires: Number(pending.expires_at) };
  } else {
    try { rec = JSON.parse((await get(kv, aKey(waId))) || 'null'); } catch { rec = null; }
  }
  if (!rec) return command ? { text: 'There is no matching pending approval for that reference. Nothing was sent or submitted.' } : null;

  const expectedRef = String(rec.payload?.ref || '').toUpperCase();
  if (!command) {
    return { text: `For safety, this approval needs its reference. Reply *YES ${expectedRef}* to approve or *NO ${expectedRef}* to decline. Nothing has been sent.` };
  }
  if (command.ref !== expectedRef) {
    return { text: `That reference does not match the pending approval. Reply *YES ${expectedRef}* or *NO ${expectedRef}*. Nothing has been sent.` };
  }
  if (command.yes && viaVoice) {
    return { text: `🛡️ I cannot accept an approval from a voice note. Please type *YES ${expectedRef}* or *NO ${expectedRef}*.` };
  }

  if (db?.prepare) {
    const consumed = await db.prepare('DELETE FROM sentinel_approvals WHERE user_id = ? AND payload_hash = ? RETURNING payload_json, payload_hash, expires_at')
      .bind(String(waId), rec.hash).first();
    if (!consumed) return { text: 'That approval is no longer pending. Nothing was sent.' };
    rec = { payload: JSON.parse(consumed.payload_json), hash: consumed.payload_hash, expires: Number(consumed.expires_at) };
  } else {
    const latest = await get(kv, aKey(waId));
    let current = null;
    try { current = JSON.parse(latest || 'null'); } catch { current = null; }
    if (!current || current.hash !== rec.hash) return { text: 'That approval is no longer pending. Nothing was sent.' };
    await del(kv, aKey(waId));
  }

  if (!command.yes) {
    await audit(kv, waId, { event: 'declined', ref: rec.payload.ref });
    return { text: 'Okay, I have *not* sent it. Nothing left this chat. 👍' };
  }
  if (now > rec.expires) {
    await audit(kv, waId, { event: 'expired', ref: rec.payload.ref });
    return { text: 'That approval expired, so I did *not* send anything. Ask me to prepare it again if you still want to.' };
  }
  if ((await hashPayload(rec.payload)) !== rec.hash) {
    await audit(kv, waId, { event: 'tamper', ref: rec.payload.ref });
    return { text: 'Something changed in that message, so I did *not* send it. Please ask me again.' };
  }
  await audit(kv, waId, { event: 'approved', ref: rec.payload.ref, to: rec.payload.to });
  return { approved: true, payload: rec.payload, text: `✅ Approved. Sending ${rec.payload.ref} to +${rec.payload.to} now.` };
}

export async function readAudit(kv, waId) {
  try { return JSON.parse((await get(kv, logKey(waId))) || '[]'); } catch { return []; }
}
