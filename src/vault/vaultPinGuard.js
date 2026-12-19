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
async function ownerKey(actorId, secret) {
  // Must exactly match encryptedVaultStore.ownerLookupKey(): SHA-256(secret), then HMAC(actor ID).
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey(
    'raw', digest, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  return encode(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(actorId))));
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
 * PIN verifier for the user-owned mrAI Vault. Uses the same keyed owner
 * pseudonym as encryptedVaultStore, so D1 never stores the raw actor ID.
 * The PIN is an additional access gate, not identity proof or consent.
 */
export function createVaultPinGuard({ db, encryptionSecret, now = () => Date.now(), random = n => crypto.getRandomValues(new Uint8Array(n)) } = {}) {
  if (!db?.prepare) throw new TypeError('VAULT_PIN_D1_REQUIRED');
  if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
    throw new TypeError('VAULT_DATA_ENCRYPTION_KEY_REQUIRED');
  }
  const lookup = actorId => ownerKey(actorId, encryptionSecret);
  const tokenDigest = async token => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));
  const verifyOwnerKey = async (key, pin) => {
    const row = await db.prepare(
      'SELECT salt, pin_hash, failed_attempts, locked_until FROM mrai_vault_pin WHERE owner_key = ?'
    ).bind(key).first();
    if (!row) return { ok: false, code: 'PIN_NOT_SET' };
    const checkedAt = now();
    if (Number(row.locked_until || 0) > checkedAt) {
      return { ok: false, code: 'PIN_TEMPORARILY_LOCKED', retryAfterMs: Number(row.locked_until) - checkedAt };
    }
    const candidate = await derive(pin, decode(row.salt));
    if (equalBytes(candidate, decode(row.pin_hash))) {
      await db.prepare('UPDATE mrai_vault_pin SET failed_attempts = 0, locked_until = 0, updated_at = ? WHERE owner_key = ? AND locked_until <= ?')
        .bind(checkedAt, key, checkedAt).run();
      return { ok: true };
    }
    const lockedUntil = checkedAt + LOCK_MS;
    const result = await db.prepare(`UPDATE mrai_vault_pin
      SET failed_attempts = CASE WHEN failed_attempts + 1 >= ? THEN 0 ELSE failed_attempts + 1 END,
          locked_until = CASE WHEN failed_attempts + 1 >= ? THEN ? ELSE 0 END,
          updated_at = ?
      WHERE owner_key = ? AND locked_until <= ?
      RETURNING failed_attempts, locked_until`)
      .bind(MAX_ATTEMPTS, MAX_ATTEMPTS, lockedUntil, checkedAt, key, checkedAt).first();
    if (!result) return { ok: false, code: 'PIN_TEMPORARILY_LOCKED', retryAfterMs: LOCK_MS };
    if (Number(result.locked_until) > checkedAt) return { ok: false, code: 'PIN_TEMPORARILY_LOCKED', retryAfterMs: LOCK_MS };
    return { ok: false, code: 'PIN_INCORRECT', attemptsRemaining: MAX_ATTEMPTS - Number(result.failed_attempts) };
  };
  return Object.freeze({
    async issueChallenge(actorId, purpose) {
      const owner = cleanActor(actorId);
      const mode = String(purpose || '').toUpperCase();
      if (!owner || !['SETUP', 'UNLOCK'].includes(mode)) return { ok: false, code: 'CHALLENGE_INVALID' };
      const key = await lookup(owner);
      const configured = await db.prepare('SELECT owner_key FROM mrai_vault_pin WHERE owner_key = ?').bind(key).first();
      if ((mode === 'SETUP' && configured) || (mode === 'UNLOCK' && !configured)) {
        return { ok: false, code: mode === 'SETUP' ? 'PIN_ALREADY_SET' : 'PIN_NOT_SET' };
      }
      await db.prepare('DELETE FROM mrai_vault_pin_challenges WHERE owner_key = ? OR expires_at <= ?').bind(key, now()).run();
      const token = encode(random(32));
      const expiresAt = now() + 10 * 60 * 1000;
      await db.prepare('INSERT INTO mrai_vault_pin_challenges (token_hash, owner_key, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(await tokenDigest(token), key, mode, expiresAt, now()).run();
      return { ok: true, token, expiresAt };
    },
    async completeChallenge(token, pin) {
      if (typeof token !== 'string' || token.length < 40 || token.length > 100 ||
          typeof pin !== 'string' || !PIN_PATTERN.test(pin)) return { ok: false, code: 'CHALLENGE_INVALID' };
      const challenge = await db.prepare('DELETE FROM mrai_vault_pin_challenges WHERE token_hash = ? AND expires_at > ? RETURNING owner_key, purpose')
        .bind(await tokenDigest(token), now()).first();
      if (!challenge) return { ok: false, code: 'CHALLENGE_EXPIRED_OR_USED' };
      const key = challenge.owner_key;
      if (challenge.purpose === 'SETUP') {
        const salt = random(16);
        const hash = await derive(pin, salt);
        try {
          await db.prepare('INSERT INTO mrai_vault_pin (owner_key, salt, pin_hash, iterations, failed_attempts, locked_until, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0, ?, ?)')
            .bind(key, encode(salt), encode(hash), ITERATIONS, now(), now()).run();
        } catch {
          return { ok: false, code: 'PIN_ALREADY_SET' };
        }
      } else {
        const checked = await verifyOwnerKey(key, pin);
        if (!checked.ok) return checked;
      }
      const unlockedUntil = now() + 5 * 60 * 1000;
      await db.prepare(`INSERT INTO mrai_vault_pin_sessions (owner_key, unlocked_until, updated_at)
        VALUES (?, ?, ?) ON CONFLICT(owner_key) DO UPDATE SET
        unlocked_until=excluded.unlocked_until, updated_at=excluded.updated_at`)
        .bind(key, unlockedUntil, now()).run();
      return { ok: true, unlockedUntil };
    },
    async isUnlocked(actorId) {
      const owner = cleanActor(actorId);
      if (!owner) return false;
      const key = await lookup(owner);
      const row = await db.prepare('SELECT unlocked_until FROM mrai_vault_pin_sessions WHERE owner_key = ?').bind(key).first();
      return Number(row?.unlocked_until || 0) > now();
    },

    async isConfigured(actorId) {
      const owner = cleanActor(actorId);
      if (!owner) return false;
      const key = await lookup(owner);
      const row = await db.prepare('SELECT owner_key FROM mrai_vault_pin WHERE owner_key = ?').bind(key).first();
      return Boolean(row);
    },
    async setup(actorId, pin) {
      const owner = cleanActor(actorId);
      if (!owner || !PIN_PATTERN.test(pin)) return { ok: false, code: 'PIN_MUST_BE_SIX_DIGITS' };
      const key = await lookup(owner);
      const salt = random(16);
      const hash = await derive(pin, salt);
      try {
        await db.prepare(
          'INSERT INTO mrai_vault_pin (owner_key, salt, pin_hash, iterations, failed_attempts, locked_until, created_at, updated_at) VALUES (?, ?, ?, ?, 0, 0, ?, ?)'
        ).bind(key, encode(salt), encode(hash), ITERATIONS, now(), now()).run();
      } catch (error) {
        const existing = await db.prepare('SELECT owner_key FROM mrai_vault_pin WHERE owner_key = ?').bind(key).first();
        if (existing) return { ok: false, code: 'PIN_ALREADY_SET' };
        throw error;
      }
      return { ok: true };
    },
    async verify(actorId, pin) {
      const owner = cleanActor(actorId);
      if (!owner || typeof pin !== 'string' || !PIN_PATTERN.test(pin)) return { ok: false, code: 'PIN_INVALID' };
      const key = await lookup(owner);
      const row = await db.prepare(
        'SELECT salt, pin_hash, iterations, failed_attempts, locked_until FROM mrai_vault_pin WHERE owner_key = ?'
      ).bind(key).first();
      if (!row) return { ok: false, code: 'PIN_NOT_SET' };
      const checkedAt = now();
      if (Number(row.locked_until || 0) > checkedAt) {
        return { ok: false, code: 'PIN_TEMPORARILY_LOCKED', retryAfterMs: Number(row.locked_until) - checkedAt };
      }
      const candidate = await derive(pin, decode(row.salt));
      if (equalBytes(candidate, decode(row.pin_hash))) {
        await db.prepare(
          'UPDATE mrai_vault_pin SET failed_attempts = 0, locked_until = 0, updated_at = ? WHERE owner_key = ? AND locked_until <= ?'
        ).bind(checkedAt, key, checkedAt).run();
        return { ok: true };
      }
      // One conditional SQL update performs the increment and lockout together.
      // Concurrent wrong guesses cannot overwrite each other's attempt count.
      const lockedUntil = checkedAt + LOCK_MS;
      const result = await db.prepare(`UPDATE mrai_vault_pin
        SET failed_attempts = CASE WHEN failed_attempts + 1 >= ? THEN 0 ELSE failed_attempts + 1 END,
            locked_until = CASE WHEN failed_attempts + 1 >= ? THEN ? ELSE 0 END,
            updated_at = ?
        WHERE owner_key = ? AND locked_until <= ?
        RETURNING failed_attempts, locked_until`)
        .bind(MAX_ATTEMPTS, MAX_ATTEMPTS, lockedUntil, checkedAt, key, checkedAt).first();
      if (!result) {
        const latest = await db.prepare('SELECT locked_until FROM mrai_vault_pin WHERE owner_key = ?').bind(key).first();
        return { ok: false, code: 'PIN_TEMPORARILY_LOCKED',
          retryAfterMs: Math.max(0, Number(latest?.locked_until || checkedAt) - checkedAt) };
      }
      if (Number(result.locked_until) > checkedAt) {
        return { ok: false, code: 'PIN_TEMPORARILY_LOCKED', retryAfterMs: LOCK_MS };
      }
      return { ok: false, code: 'PIN_INCORRECT',
        attemptsRemaining: MAX_ATTEMPTS - Number(result.failed_attempts) };
    },
    async erase(actorId) {
      const owner = cleanActor(actorId);
      if (!owner) return { ok: false, code: 'INVALID_OWNER' };
      const key = await lookup(owner);
      await db.batch([
        db.prepare('DELETE FROM mrai_vault_pin WHERE owner_key = ?').bind(key),
        db.prepare('DELETE FROM mrai_vault_pin_sessions WHERE owner_key = ?').bind(key),
        db.prepare('DELETE FROM mrai_vault_pin_challenges WHERE owner_key = ?').bind(key)
      ]);
      return { ok: true };
    },
    async change(actorId, currentPin, newPin) {
      const owner = cleanActor(actorId);
      if (!owner || !PIN_PATTERN.test(newPin)) return { ok: false, code: 'PIN_MUST_BE_SIX_DIGITS' };
      const checked = await this.verify(owner, currentPin);
      if (!checked.ok) return checked;
      const key = await lookup(owner);
      const salt = random(16);
      const hash = await derive(newPin, salt);
      await db.prepare(
        'UPDATE mrai_vault_pin SET salt = ?, pin_hash = ?, iterations = ?, failed_attempts = 0, locked_until = 0, updated_at = ? WHERE owner_key = ?'
      ).bind(encode(salt), encode(hash), ITERATIONS, now(), key).run();
      return { ok: true };
    }
  });
}
