import test from 'node:test';
import assert from 'node:assert/strict';
import { createVaultPinGuard } from '../src/vault/vaultPinGuard.js';

function fixture() {
  const rows = new Map();
  const db = { prepare(sql) {
    let values = [];
    return { bind(...args) { values = args; return this; },
      async first() {
        const owner = values[0];
        const row = rows.get(owner);
        if (sql.startsWith('SELECT owner_key')) return row ? { owner_key: owner } : null;
        if (sql.includes('SELECT salt')) return row ? { ...row } : null;
        return null;
      },
      async run() {
        const [owner, salt, hash, iterations, failed, locked, created, updated] = values;
        if (sql.startsWith('INSERT')) rows.set(owner, { salt, pin_hash: hash, iterations, failed_attempts: failed, locked_until: locked });
        else if (sql.includes('SET failed_attempts = 0, locked_until = 0')) {
          const row = rows.get(values[1]); row.failed_attempts = 0; row.locked_until = 0;
        } else if (sql.includes('SET failed_attempts = ?, locked_until = ?')) {
          const row = rows.get(values[3]); row.failed_attempts = failed; row.locked_until = locked;
        } else if (sql.includes('SET salt = ?')) {
          const row = rows.get(values[4]); Object.assign(row, { salt, pin_hash: hash, iterations, failed_attempts: 0, locked_until: 0 });
        }
        return { success: true };
      }
    };
  }};
  return { db, rows };
}
test('Vault PIN is stored as a salted verifier and gates access checks', async () => {
  const f = fixture();
  const guard = createVaultPinGuard({ db: f.db });
  assert.deepEqual(await guard.setup('actor-1', '123456'), { ok: true });
  assert.equal(f.rows.get('actor-1').pin_hash, '123456');
  assert.equal((await guard.verify('actor-1', '123456')).ok, true);
  assert.equal((await guard.verify('actor-1', '000000')).code, 'PIN_INCORRECT');
});
test('Vault PIN setup rejects weak input and duplicate setup', async () => {
  const f = fixture();
  const guard = createVaultPinGuard({ db: f.db });
  assert.equal((await guard.setup('actor-1', '1234')).code, 'PIN_MUST_BE_SIX_DIGITS');
  await guard.setup('actor-1', '123456');
  assert.equal((await guard.setup('actor-1', '654321')).code, 'PIN_ALREADY_SET');
});
