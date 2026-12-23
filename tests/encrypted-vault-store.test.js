import assert from 'node:assert/strict';
import test from 'node:test';
import { createEncryptedVaultStore } from '../src/vault/encryptedVaultStore.js';

const SECRET = 'test-only-vault-encryption-secret-at-least-32';
function fixture() {
  const rows = new Map();
  const objects = new Map();
  const db = { prepare(sql) {
    return { bind(...args) {
      return {
        async run() {
          if (sql.startsWith('INSERT INTO mrai_vault_items')) {
            const [owner, itemId, objectKey, metadata, createdAt, updatedAt, sourceEventKey] = args;
            const key = owner + ':' + itemId;
            if (rows.has(key)) throw new Error('duplicate');
            rows.set(key, { owner_key: owner, item_id: itemId, object_key: objectKey,
              metadata_ciphertext: metadata, created_at: createdAt, updated_at: updatedAt, source_event_key: sourceEventKey || null });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith('DELETE FROM mrai_vault_items')) {
            return { meta: { changes: rows.delete(args[0] + ':' + args[1]) ? 1 : 0 } };
          }
          throw new Error('Unexpected SQL: ' + sql);
        },
        async first() {
          if (sql.includes('source_event_key')) {
            return [...rows.values()].find(row => row.owner_key === args[0] &&
              row.source_event_key === args[1]) || null;
          }
          const row = rows.get(args[0] + ':' + args[1]);
          if (!row) return null;
          return sql.startsWith('SELECT object_key FROM') ? { object_key: row.object_key } : row;
        },
        async all() {
          const owner = args[0], limit = args[1];
          return { results: [...rows.values()].filter(row => row.owner_key === owner)
            .sort((a,b) => b.updated_at-a.updated_at).slice(0, limit)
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
  return { rows, objects, db, bucket };
}
const bytes = new TextEncoder().encode('%PDF-1.7 private-cv-content');

test('Vault encrypts file bytes and metadata before persistence and restores only for owner', async () => {
  const f = fixture();
  const vault = createEncryptedVaultStore({ db: f.db, bucket: f.bucket, encryptionSecret: SECRET,
    uuid: (() => { let n=0; return () => 'id-' + (++n); })(), now: () => 1234 });
  const saved = await vault.put('actor-A', { fileName: 'my-cv.pdf', contentType: 'application/pdf',
    category: 'CV', bytes });
  assert.equal(saved.ok, true);
  assert.equal(f.rows.size, 1);
  const row = [...f.rows.values()][0];
  assert.match(row.metadata_ciphertext, /^enc:v1:/);
  assert.equal(row.metadata_ciphertext.includes('my-cv.pdf'), false);
  const storedBytes = [...f.objects.values()][0];
  assert.notDeepEqual(storedBytes, bytes);
  assert.equal(new TextDecoder().decode(storedBytes).includes('private-cv-content'), false);
  assert.equal(await vault.get('actor-B', saved.item.itemId), null);
  const loaded = await vault.get('actor-A', saved.item.itemId);
  assert.equal(loaded.item.fileName, 'my-cv.pdf');
  assert.deepEqual(loaded.bytes, bytes);
});

test('Vault list is owner-scoped and delete cannot target another owner', async () => {
  const f = fixture();
  const vault = createEncryptedVaultStore({ db: f.db, bucket: f.bucket, encryptionSecret: SECRET,
    uuid: (() => { let n=0; return () => 'item-' + (++n); })() });
  const first = await vault.put('actor-A', { fileName: 'a.pdf', contentType: 'application/pdf', category: 'CV', bytes });
  await vault.put('actor-B', { fileName: 'b.pdf', contentType: 'application/pdf', category: 'CV', bytes });
  assert.equal((await vault.list('actor-A')).length, 1);
  assert.equal((await vault.list('actor-B')).length, 1);
  assert.deepEqual(await vault.delete('actor-B', first.item.itemId), { ok: false, code: 'VAULT_ITEM_NOT_FOUND' });
  assert.equal((await vault.get('actor-A', first.item.itemId)).item.fileName, 'a.pdf');
  assert.deepEqual(await vault.delete('actor-A', first.item.itemId), { ok: true });
  assert.equal(await vault.get('actor-A', first.item.itemId), null);
});

test('Vault refuses invalid documents and missing/weak encryption keys', async () => {
  const f = fixture();
  assert.throws(() => createEncryptedVaultStore({ db: f.db, bucket: f.bucket, encryptionSecret: 'short' }),
    /VAULT_DATA_ENCRYPTION_KEY_REQUIRED/);
  const vault = createEncryptedVaultStore({ db: f.db, bucket: f.bucket, encryptionSecret: SECRET });
  assert.deepEqual(await vault.put('actor-A', { fileName: '../bad.exe', contentType: 'application/octet-stream',
    category: 'OTHER', bytes }), { ok: false, code: 'VAULT_DOCUMENT_INVALID' });
  assert.deepEqual(await vault.put('', { fileName: 'a.pdf', contentType: 'application/pdf',
    category: 'CV', bytes }), { ok: false, code: 'VAULT_INPUT_INVALID' });
});

test('Vault authentication binds ciphertext to the correct encryption key', async () => {
  const f = fixture();
  const vault = createEncryptedVaultStore({ db: f.db, bucket: f.bucket, encryptionSecret: SECRET });
  const saved = await vault.put('actor-A', { fileName: 'proof.pdf', contentType: 'application/pdf',
    category: 'PROOF_OF_ADDRESS', bytes });
  const wrongKeyVault = createEncryptedVaultStore({ db: f.db, bucket: f.bucket,
    encryptionSecret: 'different-test-key-that-is-also-at-least-32' });
  assert.equal(await wrongKeyVault.get('actor-A', saved.item.itemId), null);
});

test('Vault stores and restores UTF-8 Markdown and plain-text work products encrypted at rest', async () => {
  const f = fixture();
  const vault = createEncryptedVaultStore({ db: f.db, bucket: f.bucket, encryptionSecret: SECRET,
    uuid: (() => { let n=0; return () => 'text-' + (++n); })() });
  const markdown = new TextEncoder().encode('# Draft report\n\nSite observations: north wall cracking.\n');
  const saved = await vault.put('actor-A', { fileName: 'site-report.md',
    contentType: 'text/markdown', category: 'OTHER', bytes: markdown });
  assert.equal(saved.ok, true);
  const loaded = await vault.get('actor-A', saved.item.itemId);
  assert.deepEqual(loaded.bytes, markdown);
  assert.equal(new TextDecoder().decode(loaded.bytes), new TextDecoder().decode(markdown));
  const invalid = await vault.put('actor-A', { fileName: 'site-report.txt',
    contentType: 'text/plain', category: 'OTHER', bytes: new Uint8Array([0xff, 0xfe]) });
  assert.deepEqual(invalid, { ok: false, code: 'VAULT_DOCUMENT_INVALID' });
});


test('idempotent inbound Vault uploads require and preserve exact consent and approval evidence', async () => {
  const f = fixture();
  const vault = createEncryptedVaultStore({ db: f.db, bucket: f.bucket, encryptionSecret: SECRET,
    uuid: (() => { let n=0; return () => 'event-' + (++n); })(), now: () => 1234 });
  const base = { fileName: 'tender.pdf', contentType: 'application/pdf', category: 'APPLICATION_DOCUMENT',
    bytes, sourceEventKey: 'event-key-0123456789-0123456789-0123456789',
    custody: { purpose: 'Tender bid preparation', consentId: 'consent-123',
      approvalId: 'approval-456', workflowRef: 'task-tender-1', provider: 'META_WEBHOOK' } };
  const missingEvidence = await vault.put('actor-A', { ...base, custody: { ...base.custody, approvalId: null } });
  assert.deepEqual(missingEvidence, { ok: false, code: 'VAULT_SOURCE_EVENT_CUSTODY_EVIDENCE_REQUIRED' });
  const saved = await vault.put('actor-A', base);
  assert.equal(saved.ok, true);
  assert.equal(saved.replayed, false);
  assert.equal(saved.item.custody.approvalId, 'approval-456');
  const replay = await vault.put('actor-A', base);
  assert.equal(replay.ok, true);
  assert.equal(replay.replayed, true);
  assert.equal(replay.item.itemId, saved.item.itemId);
  const conflict = await vault.put('actor-A', { ...base,
    custody: { ...base.custody, approvalId: 'approval-different' } });
  assert.deepEqual(conflict, { ok: false, code: 'VAULT_SOURCE_EVENT_CONFLICT' });
  assert.equal(f.rows.size, 1);
  assert.equal(f.objects.size, 1);
});
