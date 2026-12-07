/**
 * Saved business details for a back-office user (what THEY told us: business name, VAT answer, trade).
 * Stored in USERS_KV under `bizprofile:<waId>`. Cleared any time with "change business details".
 */
const mem = new Map();
const key = (w) => `bizprofile:${w}`;
export async function loadBizProfile(kv, waId) {
  let raw = null;
  try { raw = kv ? await kv.get(key(waId)) : (mem.get(key(waId)) ?? null); } catch { raw = null; }
  try { const p = raw ? JSON.parse(raw) : null; return p && p.business ? p : null; } catch { return null; }
}
export async function saveBizProfile(kv, waId, { business, vat, trade }) {
  const p = { business: String(business || '').slice(0, 80), vat: String(vat || 'no').slice(0, 20), ...(trade ? { trade: String(trade).slice(0, 40) } : {}) };
  const raw = JSON.stringify(p);
  if (kv) await kv.put(key(waId), raw); else mem.set(key(waId), raw);
  return p;
}
export async function clearBizProfile(kv, waId) { if (kv) await kv.delete(key(waId)); else mem.delete(key(waId)); }
export const CLEAR_PROFILE_COMMAND = /^\s*(change|reset|clear|forget|update)\s+(my\s+)?business\s+(details|info|profile)\s*[.!]?\s*$/i;
