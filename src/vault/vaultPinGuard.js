const PIN_PATTERN = /^\d{6}$/;
const ITERATIONS = 310000;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;

function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function decode(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normalized), c => c.charCodeAt(0));
}
function cleanActor(value) {
  return typeof value === 'string' ? value.trim().slice(0, 160) : '';
}
async function derive(pin, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, material, 256
  );
  return new Uint8Array(bits);
}
function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

/**
 * PIN verifier for the user-owned mrAI Vault.
 * The trusted caller supplies the authenticated actor ID. Never accept an owner
 * identifier from message text. This is an access gate, not account identity proof.
 */
export function createVaultPinGuard({ db, now = () => Date.now(), random = n => crypto.getRandomValues(new Uint8Array(n)) } = {}) {
  if (!db?.prepare) throw new TypeError('VAULT_PIN_D1_REQUIRED');
  return Object.freeze({
    async isConfigured(actorId) {
      const owner = cleanActor(actorId);
      if (!owner) return false;
      const row = await db.prepare('SELECT owner_key FROM mrai_vault_pin WHERE owner_key = ?').bind(owner).first();
      return Boolean(row);
    },
    async setup(actorId, pin) {
      const owner = cleanActor(actorId);
      if (!owner || !PIN_PATTERN.test(pin)) return { ok: false, code: 'PIN_MUST_BE_SIX_DIGITS' };
      const existing = await db.prepare('SELECT owner_key FROM mrai_vault_pin WHERE owner_key = ?').bind(owner).first();
      if (existing) return { ok: false, code: 'PIN_ALREADY_SET' };
      const salt = random(16);
      const hash = await derive(pin, salt);
      await db.prepare(
        'INSERT INTO mrai_vault_pin (owner_key, salt, pin_hash, iterations, failed_attempts, locked_until, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0, ?, ?)'
      ).bind(owner, encode(salt), encode(hash), ITERATIONS, now(), now()).run();
      return { ok: true };
    },
    async verify(actorId, pin) {
      const owner = cleanActor(actorId);
      if (!owner || typeof pin !== 'string' || !PIN_PATTERN.test(pin)) return { ok: false, code: 'PIN_INVALID' };
      const row = await db.prepare(
        'SELECT salt, pin_hash, iterations, failed_attempts, locked_until FROM mrai_vault_pin WHERE owner_key = ?'
      ).bind(owner).first();
      if (!row) return { ok: false, code: 'PIN_NOT_SET' };
      if (Number(row.locked_until || 0) > now()) {
        return { ok: false, code: 'PIN_TEMPORARILY_LOCKED', retryAfterMs: Number(row.locked_until) - now() };
      }
      const candidate = await derive(pin, decode(row.salt));
      if (equalBytes(candidate, decode(row.pin_hash))) {
        await db.prepare(
          'UPDATE mrai_vault_pin SET failed_attempts = 0, locked_until = 0, updated_at = ? WHERE owner_key = ?'
        ).bind(now(), owner).run();
        return { ok: true };
      }
      const failures = Number(row.failed_attempts || 0) + 1;
      const lockedUntil = failures >= MAX_ATTEMPTS ? now() + LOCK_MS : 0;
      await db.prepare(
        'UPDATE mrai_vault_pin SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE owner_key = ?'
      ).bind(lockedUntil ? 0 : failures, lockedUntil, now(), owner).run();
      return { ok: false, code: lockedUntil ? 'PIN_TEMPORARILY_LOCKED' : 'PIN_INCORRECT',
        ...(lockedUntil ? { retryAfterMs: LOCK_MS } : { attemptsRemaining: MAX_ATTEMPTS - failures }) };
    },
    async change(actorId, currentPin, newPin) {
      const owner = cleanActor(actorId);
      if (!owner || !PIN_PATTERN.test(newPin)) return { ok: false, code: 'PIN_MUST_BE_SIX_DIGITS' };
      const checked = await this.verify(owner, currentPin);
      if (!checked.ok) return checked;
      const salt = random(16);
      const hash = await derive(newPin, salt);
      await db.prepare(
        'UPDATE mrai_vault_pin SET salt = ?, pin_hash = ?, iterations = ?, failed_attempts = 0, locked_until = 0, updated_at = ? WHERE owner_key = ?'
      ).bind(encode(salt), encode(hash), ITERATIONS, now(), owner).run();
      return { ok: true };
    }
  });
}
