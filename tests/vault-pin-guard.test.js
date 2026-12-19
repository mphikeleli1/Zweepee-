import test from 'node:test';
import assert from 'node:assert/strict';
import { createVaultPinGuard } from '../src/vault/vaultPinGuard.js';

const SECRET = 'test-only-vault-encryption-secret-at-least-32-chars';
function fixture() {
  const rows = new Map();
  const challenges = new Map();
  const unlocked = new Map();
  const db = { prepare(sql) {
    let values = [];
    return { bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes('DELETE FROM mrai_vault_pin_challenges') && sql.includes('RETURNING')) {
          const [tokenHash, checkedAt] = values;
          const row = challenges.get(tokenHash);
          if (!row || row.expires_at <= checkedAt) return null;
          challenges.delete(tokenHash);
          return row;
        }
        if (sql.includes('SELECT unlocked_until')) return unlocked.get(values[0]) || null;
        if (sql.includes('RETURNING failed_attempts')) {
          const [max, , lockedUntil, updatedAt, owner, checkedAt] = values;
          const row = rows.get(owner);
          if (!row || row.locked_until > checkedAt) return null;
          const next = row.failed_attempts + 1;
          row.failed_attempts = next >= max ? 0 : next;
          row.locked_until = next >= max ? lockedUntil : 0;
          row.updated_at = updatedAt;
          return { failed_attempts: row.failed_attempts, locked_until: row.locked_until };
        }
        const owner = values[0];
        const row = rows.get(owner);
        if (sql.startsWith('SELECT owner_key')) return row ? { owner_key: owner } : null;
        if (sql.includes('SELECT salt')) return row ? { ...row } : null;
        if (sql.includes('SELECT locked_until')) return row ? { locked_until: row.locked_until } : null;
        return null;
      },
      async run() {
        if (sql.startsWith('INSERT INTO mrai_vault_pin_challenges')) {
          const [tokenHash, owner_key, purpose, expires_at, created_at] = values;
          challenges.set(tokenHash, { owner_key, purpose, expires_at, created_at });
        } else if (sql.startsWith('DELETE FROM mrai_vault_pin_challenges')) {
          const [owner, checkedAt] = values;
          for (const [key, row] of [...challenges.entries()]) if (row.owner_key === owner || row.expires_at <= checkedAt) challenges.delete(key);
        } else if (sql.startsWith('INSERT INTO mrai_vault_pin_sessions')) {
          const [owner, unlocked_until, updated_at] = values;
          unlocked.set(owner, { unlocked_until, updated_at });
        } else if (sql.startsWith('INSERT')) {
          const [owner, salt, hash, iterations, failed, locked, created, updated] = values;
          if (rows.has(owner)) throw new Error('UNIQUE constraint failed');
          rows.set(owner, { salt, pin_hash: hash, iterations, failed_attempts: 0, locked_until: 0, created_at: failed, updated_at: locked });
        } else if (sql.includes('SET failed_attempts = 0, locked_until = 0')) {
          const row = rows.get(values[1]);
          if (row && row.locked_until <= values[2]) { row.failed_attempts = 0; row.locked_until = 0; }
        } else if (sql.includes('SET salt = ?')) {
          const row = rows.get(values[4]);
          Object.assign(row, { salt: values[0], pin_hash: values[1], iterations: values[2], failed_attempts: 0, locked_until: 0 });
        }
        return { success: true };
      }
    };
  }};
  db.batch = async statements => { for (const statement of statements) await statement.run(); };
  return { db, rows, challenges, unlocked };
}

test('Vault PIN is stored as a salted verifier under a pseudonymous owner key', async () => {
  const f = fixture();
  const guard = createVaultPinGuard({ db: f.db, encryptionSecret: SECRET });
  assert.deepEqual(await guard.setup('actor-1', '123456'), { ok: true });
  const [ownerKey, row] = [...f.rows.entries()][0];
  assert.notEqual(ownerKey, 'actor-1');
  assert.notEqual(row.pin_hash, '123456');
  assert.equal((await guard.verify('actor-1', '123456')).ok, true);
  assert.equal((await guard.verify('actor-1', '000000')).code, 'PIN_INCORRECT');
});

test('Vault PIN setup rejects weak input and duplicate setup', async () => {
  const f = fixture();
  const guard = createVaultPinGuard({ db: f.db, encryptionSecret: SECRET });
  assert.equal((await guard.setup('actor-1', '1234')).code, 'PIN_MUST_BE_SIX_DIGITS');
  await guard.setup('actor-1', '123456');
  assert.equal((await guard.setup('actor-1', '654321')).code, 'PIN_ALREADY_SET');
});

test('five wrong PIN attempts trigger a 15-minute lockout', async () => {
  const f = fixture();
  let time = 1000;
  const guard = createVaultPinGuard({ db: f.db, encryptionSecret: SECRET, now: () => time });
  await guard.setup('actor-1', '123456');
  for (let i = 0; i < 4; i++) assert.equal((await guard.verify('actor-1', '000000')).code, 'PIN_INCORRECT');
  const fifth = await guard.verify('actor-1', '000000');
  assert.equal(fifth.code, 'PIN_TEMPORARILY_LOCKED');
  assert.equal((await guard.verify('actor-1', '123456')).code, 'PIN_TEMPORARILY_LOCKED');
  time += 15 * 60 * 1000 + 1;
  assert.equal((await guard.verify('actor-1', '123456')).ok, true);
});

test('PIN change requires the current PIN', async () => {
  const f = fixture();
  const guard = createVaultPinGuard({ db: f.db, encryptionSecret: SECRET });
  await guard.setup('actor-1', '123456');
  assert.equal((await guard.change('actor-1', '000000', '654321')).ok, false);
  assert.equal((await guard.change('actor-1', '123456', '654321')).ok, true);
  assert.equal((await guard.verify('actor-1', '654321')).ok, true);
});

test('PIN setup and unlock use short-lived one-use challenges, not chat PIN messages', async () => {
  const f = fixture();
  let time = 5000;
  const guard = createVaultPinGuard({ db: f.db, encryptionSecret: SECRET, now: () => time });
  const setup = await guard.issueChallenge('actor-1', 'SETUP');
  assert.equal(setup.ok, true);
  assert.equal((await guard.completeChallenge(setup.token, '123456')).ok, true);
  assert.equal(await guard.isConfigured('actor-1'), true);
  assert.equal(await guard.isUnlocked('actor-1'), true);
  assert.equal((await guard.completeChallenge(setup.token, '123456')).code, 'CHALLENGE_EXPIRED_OR_USED');
  time += 5 * 60 * 1000 + 1;
  assert.equal(await guard.isUnlocked('actor-1'), false);
  const unlock = await guard.issueChallenge('actor-1', 'UNLOCK');
  assert.equal((await guard.completeChallenge(unlock.token, '000000')).code, 'PIN_INCORRECT');
  const retry = await guard.issueChallenge('actor-1', 'UNLOCK');
  assert.equal((await guard.completeChallenge(retry.token, '123456')).ok, true);
});
