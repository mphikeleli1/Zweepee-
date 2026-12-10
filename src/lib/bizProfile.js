/**
 * Saved business details for a back-office user (what THEY told us: business name, VAT answer, trade).
 * Stored in USERS_KV under `bizprofile:<waId>`. Cleared any time with "change business details".
 */
const mem = new Map();
const key = (w) => `bizprofile:${String(w || '').trim()}`;
function ownerId(value) {
  const owner = String(value || '').trim();
  if (!owner || owner.length > 128) throw new TypeError('A valid business profile owner is required.');
  return owner;
}
export async function loadBizProfile(kv, waId) {
  const owner = ownerId(waId);
  let raw = null;
  if (kv) {
    try { raw = await kv.get(key(owner)); }
    catch (cause) {
      const error = new Error('Business profile could not be read; existing details were not changed.');
      error.code = 'BIZ_PROFILE_READ_FAILED';
      error.cause = cause;
      throw error;
    }
  } else {
    raw = mem.get(key(owner)) ?? null;
  }
  if (raw == null) return null;
  let profile;
  try { profile = typeof raw === 'string' ? JSON.parse(raw) : raw; }
  catch (cause) {
    const error = new Error('Business profile data is unreadable; existing details were not changed.');
    error.code = 'BIZ_PROFILE_DATA_CORRUPT';
    error.cause = cause;
    throw error;
  }
  if (!profile || typeof profile !== 'object' || Array.isArray(profile) ||
      typeof profile.business !== 'string' || !profile.business.trim()) {
    const error = new Error('Business profile data is not in a recognised format.');
    error.code = 'BIZ_PROFILE_DATA_CORRUPT';
    throw error;
  }
  return profile;
}
export async function saveBizProfile(kv, waId, { business, vat, trade }) {
  const owner = ownerId(waId);
  const name = String(business || '').trim();
  if (name.length < 2 || name.length > 80) throw new TypeError('A valid business name is required.');
  const p = { business: name, vat: String(vat || 'no').slice(0, 20), ...(trade ? { trade: String(trade).slice(0, 40) } : {}) };
  const raw = JSON.stringify(p);
  if (kv) await kv.put(key(owner), raw); else mem.set(key(owner), raw);
  return p;
}
export async function clearBizProfile(kv, waId) {
  const owner = ownerId(waId);
  if (kv) await kv.delete(key(owner)); else mem.delete(key(owner));
}
export const CLEAR_PROFILE_COMMAND = /^\s*(change|reset|clear|forget|update)\s+(my\s+)?business\s+(details|info|profile)\s*[.!]?\s*$/i;
