import assert from 'node:assert/strict';
import test from 'node:test';
import { createCvVaultStorage } from '../src/vault/cvVaultStorage.js';

const SECRET = 'test-only-vault-encryption-secret-at-least-32';
const pdf = new TextEncoder().encode('%PDF-1.7 private candidate CV');
const base64 = bytes => {
  let raw = '';
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw);
};

function fixture() {
  const rows = new Map();
  const objects = new Map();
  const kvValues = new Map();
  const db = { prepare(sql) {
    return { bind(...args) {
      return {
        async run() {
          if (sql.startsWith('INSERT INTO mrai_vault_items')) {
            const [owner, itemId, objectKey, metadata, createdAt, updatedAt] = args;
            rows.set(owner + ':' + itemId, { owner_key: owner, item_id: itemId,
              object_key: objectKey, metadata_ciphertext: metadata, created_at: createdAt, updated_at: updatedAt });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('DELETE FROM mrai_vault_items')) {
            const key = args.length === 2 ? args[0] + ':' + args[1] : null;
            if (key) rows.delete(key);
            else for (const [entry, row] of rows) if (row.owner_key === args[0]) rows.delete(entry);
            return { meta: { changes: 1 } };
          }
          throw new Error('Unexpected SQL: ' + sql);
        },
        async first() {
          const row = rows.get(args[0] + ':' + args[1]);
          return row || null;
        },
        async all() {
          const [owner, limit] = args;
          return { results: [...rows.values()].filter(row => row.owner_key === owner)
            .sort((a, b) => b.updated_at - a.updated_at).slice(0, limit)
            .map(row => ({ item_id: row.item_id, metadata_ciphertext: row.metadata_ciphertext })) };
        }
      };
    } };
  } };
  const bucket = {
    async put(key, value) { objects.set(key, new Uint8Array(value)); },
    async get(key) {
      const value = objects.get(key);
      return value ? { async arrayBuffer() { return value.slice().buffer; } } : null;
    },
    async delete(key) { objects.delete(key); }
  };
  const kv = {
    async put(key, value, options) { kvValues.set(key, { value, options }); },
    async get(key) { return kvValues.get(key)?.value ?? null; },
    async delete(key) { kvValues.delete(key); }
  };
  return { rows, objects, kvValues, db, bucket, kv,
    env: { DB: db, MRAI_VAULT_BUCKET: bucket, VAULT_DATA_ENCRYPTION_KEY: SECRET, RESUMES_KV: kv } };
}

test('permanent CV keys are encrypted and readable only through the matching owner', async () => {
  const f = fixture();
  const ownerStore = createCvVaultStorage(f.env, '27820000000@c.us');
  const normalizedStore = createCvVaultStorage(f.env, '27820000000');
  const otherStore = createCvVaultStorage(f.env, '27821111111');
  const key = await ownerStore.put('candidate-cv/cv-token', base64(pdf), {
    fileName: 'Busani_CV.pdf', contentType: 'application/pdf', category: 'CV'
  });
  assert.match(key, /^vault-item\//);
  assert.equal(await ownerStore.get(key), base64(pdf));
  assert.equal(await normalizedStore.get(key), base64(pdf));
  assert.equal(await otherStore.get(key), null);
  assert.equal(f.kvValues.size, 0);
  const persisted = [...f.objects.values()][0];
  assert.notDeepEqual(persisted, pdf);
  assert.equal(new TextDecoder().decode(persisted).includes('private candidate CV'), false);
});

test('temporary download tokens remain in KV with their expiry options', async () => {
  const f = fixture();
  const store = createCvVaultStorage(f.env, '27820000000');
  await store.put('generated-cv/temporary-token', 'temporary-pdf', { expirationTtl: 600 });
  assert.equal(await store.get('generated-cv/temporary-token'), 'temporary-pdf');
  assert.equal(f.kvValues.get('generated-cv/temporary-token').options.expirationTtl, 600);
  assert.equal(f.rows.size, 0);
});

test('permanent CV writes fail closed when encrypted Vault configuration is absent', async () => {
  const f = fixture();
  const env = { RESUMES_KV: f.kv };
  const store = createCvVaultStorage(env, '27820000000');
  await assert.rejects(
    store.put('job-resumes/owner/cv.pdf', base64(pdf), { fileName: 'cv.pdf', contentType: 'application/pdf' }),
    /CV_VAULT_STORAGE_UNAVAILABLE/
  );
  assert.equal(f.kvValues.size, 0);
});
