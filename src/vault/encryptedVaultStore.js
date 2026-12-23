const PREFIX = 'enc:v1:';
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_NAME_LENGTH = 160;
const CATEGORIES = new Set([
  'CV', 'IDENTITY_DOCUMENT', 'QUALIFICATION', 'TRANSCRIPT', 'SCHOOL_RECORD',
  'PROOF_OF_ADDRESS', 'CERTIFICATE', 'REFERENCE', 'APPLICATION_DOCUMENT', 'OTHER'
]);

function encode(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function decode(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normalized), char => char.charCodeAt(0));
}
function cleanActor(value) {
  return typeof value === 'string' ? value.trim().slice(0, 160) : '';
}
function cleanName(value) {
  if (typeof value !== 'string') return '';
  const name = value.trim().slice(0, MAX_NAME_LENGTH);
  return name.includes('/') || name.includes(String.fromCharCode(92)) || Array.from(name).some(char => char.charCodeAt(0) < 32) ? '' : name;
}
function validDocument(bytes, fileName, contentType) {
  const extension = fileName.toLowerCase().split('.').pop();
  const starts = (...values) => values.every((value, index) => bytes[index] === value);
  if (extension === 'pdf') return contentType === 'application/pdf' && bytes.length >= 5 && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
  if (extension === 'doc') return contentType === 'application/msword' && starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
  if (extension === 'docx') return contentType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && starts(0x50, 0x4b, 0x03, 0x04);
  if (extension === 'jpg' || extension === 'jpeg') return contentType === 'image/jpeg' && starts(0xff, 0xd8, 0xff);
  if (extension === 'png') return contentType === 'image/png' && starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (extension === 'md' || extension === 'txt') {
    const expectedType = extension === 'md' ? 'text/markdown' : 'text/plain';
    if (contentType !== expectedType || bytes.length === 0) return false;
    try {
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return decoded.trim().length > 0 && !decoded.includes('\u0000');
    } catch (_) { return false; }
  }
  return false;
}
async function deriveKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('VAULT_DATA_ENCRYPTION_KEY_REQUIRED');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function ownerLookupKey(owner, secret) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey('raw', digest, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return encode(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(owner))));
}
function aad(owner, itemId, purpose) {
  return new TextEncoder().encode('mrai-vault:v1:' + purpose + ':' + owner + ':' + itemId);
}
async function encryptBytes(bytes, key, additionalData) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData }, key, bytes
  );
  return new Uint8Array([...iv, ...new Uint8Array(ciphertext)]);
}
async function decryptBytes(value, key, additionalData) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  if (bytes.length < 29) throw new Error('VAULT_CIPHERTEXT_INVALID');
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData }, key, bytes.slice(12)
  );
  return new Uint8Array(plaintext);
}
async function encryptMetadata(metadata, key, owner, itemId) {
  const bytes = new TextEncoder().encode(JSON.stringify(metadata));
  const encrypted = await encryptBytes(bytes, key, aad(owner, itemId, 'metadata'));
  return PREFIX + encode(encrypted);
}
async function decryptMetadata(value, key, owner, itemId) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) throw new Error('VAULT_METADATA_NOT_ENCRYPTED');
  const plaintext = await decryptBytes(decode(value.slice(PREFIX.length)), key, aad(owner, itemId, 'metadata'));
  const metadata = JSON.parse(new TextDecoder().decode(plaintext));
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new Error('VAULT_METADATA_INVALID');
  return metadata;
}

/**
 * Private user Vault. R2 contains AES-GCM ciphertext only. D1 contains an
 * opaque object key and AES-GCM-encrypted filename/category/content metadata.
 * The caller must supply the authenticated actor ID; never use a user-provided
 * owner ID or a phone number supplied in message text.
 */
export function createEncryptedVaultStore({ db, bucket, encryptionSecret, now = () => Date.now(), uuid = () => crypto.randomUUID() } = {}) {
  if (!db?.prepare) throw new TypeError('VAULT_D1_REQUIRED');
  if (!bucket?.put || !bucket?.get || !bucket?.delete) throw new TypeError('VAULT_R2_BUCKET_REQUIRED');
  if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) throw new TypeError('VAULT_DATA_ENCRYPTION_KEY_REQUIRED');

  return Object.freeze({
    async put(ownerActorId, input) {
      const owner = cleanActor(ownerActorId);
      if (!owner || !input || typeof input !== 'object') return { ok: false, code: 'VAULT_INPUT_INVALID' };
      const category = String(input.category || 'OTHER').toUpperCase();
      const fileName = cleanName(input.fileName);
      const contentType = typeof input.contentType === 'string' ? input.contentType.trim().slice(0, 120) : '';
      const bytes = input.bytes instanceof Uint8Array ? input.bytes : input.bytes instanceof ArrayBuffer ? new Uint8Array(input.bytes) : null;
      if (!CATEGORIES.has(category) || !fileName || !contentType || !bytes || !bytes.length || bytes.length > MAX_FILE_BYTES || !validDocument(bytes, fileName, contentType)) {
        return { ok: false, code: 'VAULT_DOCUMENT_INVALID' };
      }
      const sourceEventKey = input.sourceEventKey == null ? null : String(input.sourceEventKey).trim();
      if (sourceEventKey !== null && !/^[A-Za-z0-9_-]{32,128}$/.test(sourceEventKey)) {
        return { ok: false, code: 'VAULT_SOURCE_EVENT_KEY_INVALID' };
      }
      if (sourceEventKey && (!input.custody ||
          typeof input.custody.consentId !== 'string' || !input.custody.consentId.trim() ||
          typeof input.custody.approvalId !== 'string' || !input.custody.approvalId.trim())) {
        return { ok: false, code: 'VAULT_SOURCE_EVENT_CUSTODY_EVIDENCE_REQUIRED' };
      }
      if (input.custody != null &&
          (!input.custody || typeof input.custody !== 'object' || Array.isArray(input.custody) ||
           typeof input.custody.purpose !== 'string' || !input.custody.purpose.trim() || input.custody.purpose.trim().length > 96 ||
           typeof input.custody.consentId !== 'string' || !input.custody.consentId.trim() || input.custody.consentId.trim().length > 180 ||
           (input.custody.approvalId != null && (typeof input.custody.approvalId !== 'string' || !input.custody.approvalId.trim() || input.custody.approvalId.trim().length > 180)) ||
           (input.custody.workflowRef != null && (typeof input.custody.workflowRef !== 'string' || input.custody.workflowRef.length > 180)) ||
           (input.custody.provider != null && (typeof input.custody.provider !== 'string' || input.custody.provider.length > 32)))) {
        return { ok: false, code: 'VAULT_CUSTODY_METADATA_INVALID' };
      }
      const ownerKey = await ownerLookupKey(owner, encryptionSecret);
      const contentHash = sourceEventKey
        ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
            .map((value) => value.toString(16).padStart(2, '0')).join('')
        : null;
      if (sourceEventKey) {
        const existing = await db.prepare(
          'SELECT item_id, metadata_ciphertext FROM mrai_vault_items WHERE owner_key = ? AND source_event_key = ? LIMIT 1'
        ).bind(ownerKey, sourceEventKey).first();
        if (existing) {
          const key = await deriveKey(encryptionSecret);
          const metadata = await decryptMetadata(existing.metadata_ciphertext, key, owner, existing.item_id);
          if (metadata.contentHash !== contentHash || metadata.category !== category ||
              metadata.contentType !== contentType || metadata.fileName !== fileName ||
              metadata.size !== bytes.length ||
              metadata.custody?.purpose !== input.custody?.purpose ||
              metadata.custody?.consentId !== input.custody?.consentId ||
              metadata.custody?.approvalId !== (input.custody?.approvalId || null) ||
              metadata.custody?.workflowRef !== (input.custody?.workflowRef || null) ||
              metadata.custody?.provider !== (input.custody?.provider || null)) {
            return { ok: false, code: 'VAULT_SOURCE_EVENT_CONFLICT' };
          }
          return { ok: true, item: { itemId: existing.item_id, ...metadata }, replayed: true };
        }
      }
      const itemId = uuid();
      const objectKey = 'vault/v1/' + uuid();
      const key = await deriveKey(encryptionSecret);
      const metadata = {
        fileName, contentType, category, size: bytes.length,
        ...(contentHash ? { contentHash } : {}),
        createdAt: now(), updatedAt: now(),
        ...(typeof input.description === 'string' && input.description.trim()
          ? { description: input.description.trim().slice(0, 240) } : {}),
        ...(input.custody && typeof input.custody === 'object' && !Array.isArray(input.custody) &&
            typeof input.custody.purpose === 'string' && input.custody.purpose.trim().length <= 96 &&
            typeof input.custody.consentId === 'string' && input.custody.consentId.trim().length <= 180
          ? { custody: {
              purpose: input.custody.purpose.trim(),
              consentId: input.custody.consentId.trim(),
              approvalId: typeof input.custody.approvalId === 'string' ? input.custody.approvalId.trim().slice(0, 180) : null,
              workflowRef: typeof input.custody.workflowRef === 'string' ? input.custody.workflowRef.trim().slice(0, 180) : null,
              provider: typeof input.custody.provider === 'string' ? input.custody.provider.trim().slice(0, 32) : null
            } } : {})
      };
      const encryptedObject = await encryptBytes(bytes, key, aad(owner, itemId, 'file'));
      const metadataCiphertext = await encryptMetadata(metadata, key, owner, itemId);
      await bucket.put(objectKey, encryptedObject, { httpMetadata: { contentType: 'application/octet-stream' } });
      try {
        if (sourceEventKey) {
          await db.prepare(
            'INSERT INTO mrai_vault_items (owner_key, item_id, object_key, metadata_ciphertext, created_at, updated_at, source_event_key) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).bind(ownerKey, itemId, objectKey, metadataCiphertext, metadata.createdAt, metadata.updatedAt, sourceEventKey).run();
        } else {
          // Preserve existing Vault writes until the optional source-event
          // migration is applied; ordinary uploads do not depend on column 0093.
          await db.prepare(
            'INSERT INTO mrai_vault_items (owner_key, item_id, object_key, metadata_ciphertext, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
          ).bind(ownerKey, itemId, objectKey, metadataCiphertext, metadata.createdAt, metadata.updatedAt).run();
        }
      } catch (error) {
        try { await bucket.delete(objectKey); } catch (_) {}
        if (sourceEventKey) {
          const existing = await db.prepare(
            'SELECT item_id, metadata_ciphertext FROM mrai_vault_items WHERE owner_key = ? AND source_event_key = ? LIMIT 1'
          ).bind(ownerKey, sourceEventKey).first();
          if (existing) {
            const key = await deriveKey(encryptionSecret);
            const savedMetadata = await decryptMetadata(existing.metadata_ciphertext, key, owner, existing.item_id);
            if (savedMetadata.contentHash !== contentHash || savedMetadata.category !== category ||
                savedMetadata.contentType !== contentType || savedMetadata.fileName !== fileName ||
                savedMetadata.size !== bytes.length ||
                savedMetadata.custody?.purpose !== input.custody?.purpose ||
                savedMetadata.custody?.consentId !== input.custody?.consentId ||
                savedMetadata.custody?.approvalId !== (input.custody?.approvalId || null) ||
                savedMetadata.custody?.workflowRef !== (input.custody?.workflowRef || null) ||
                savedMetadata.custody?.provider !== (input.custody?.provider || null)) {
              return { ok: false, code: 'VAULT_SOURCE_EVENT_CONFLICT' };
            }
            return { ok: true, item: { itemId: existing.item_id, ...savedMetadata }, replayed: true };
          }
        }
        throw error;
      }
      return { ok: true, item: { itemId, ...metadata }, replayed: false };
    },

    async findBySourceEvent(ownerActorId, sourceEventKey) {
      const owner = cleanActor(ownerActorId);
      const sourceKey = typeof sourceEventKey === 'string' ? sourceEventKey.trim() : '';
      if (!owner || !/^[A-Za-z0-9_-]{32,128}$/.test(sourceKey)) return null;
      const ownerKey = await ownerLookupKey(owner, encryptionSecret);
      const row = await db.prepare(
        'SELECT item_id, metadata_ciphertext FROM mrai_vault_items WHERE owner_key = ? AND source_event_key = ? LIMIT 1'
      ).bind(ownerKey, sourceKey).first();
      if (!row) return null;
      const key = await deriveKey(encryptionSecret);
      const metadata = await decryptMetadata(row.metadata_ciphertext, key, owner, row.item_id);
      return { item: { itemId: row.item_id, ...metadata } };
    },

    async getMetadata(ownerActorId, itemId) {
      const owner = cleanActor(ownerActorId);
      const id = typeof itemId === 'string' ? itemId.trim().slice(0, 180) : '';
      if (!owner || !id) return null;
      const ownerKey = await ownerLookupKey(owner, encryptionSecret);
      const row = await db.prepare(
        'SELECT item_id, metadata_ciphertext FROM mrai_vault_items WHERE owner_key = ? AND item_id = ? LIMIT 1'
      ).bind(ownerKey, id).first();
      if (!row) return null;
      const key = await deriveKey(encryptionSecret);
      const metadata = await decryptMetadata(row.metadata_ciphertext, key, owner, id);
      return { item: { itemId: id, ...metadata } };
    },

    async get(ownerActorId, itemId) {
      const owner = cleanActor(ownerActorId);
      const id = typeof itemId === 'string' ? itemId.trim().slice(0, 180) : '';
      if (!owner || !id) return null;
      const ownerKey = await ownerLookupKey(owner, encryptionSecret);
      const row = await db.prepare(
        'SELECT item_id, object_key, metadata_ciphertext FROM mrai_vault_items WHERE owner_key = ? AND item_id = ? LIMIT 1'
      ).bind(ownerKey, id).first();
      if (!row) return null;
      const key = await deriveKey(encryptionSecret);
      const metadata = await decryptMetadata(row.metadata_ciphertext, key, owner, id);
      const object = await bucket.get(row.object_key);
      if (!object) throw new Error('VAULT_OBJECT_MISSING');
      const encrypted = new Uint8Array(await object.arrayBuffer());
      const bytes = await decryptBytes(encrypted, key, aad(owner, id, 'file'));
      if (bytes.length !== metadata.size) throw new Error('VAULT_SIZE_MISMATCH');
      return { item: { itemId: id, ...metadata }, bytes };
    },

    async list(ownerActorId, limit = 50) {
      const owner = cleanActor(ownerActorId);
      if (!owner) return [];
      const boundedLimit = Math.max(1, Math.min(100, Number.isSafeInteger(limit) ? limit : 50));
      const ownerKey = await ownerLookupKey(owner, encryptionSecret);
      const rows = await db.prepare(
        'SELECT item_id, metadata_ciphertext FROM mrai_vault_items WHERE owner_key = ? ORDER BY updated_at DESC LIMIT ?'
      ).bind(ownerKey, boundedLimit).all();
      const key = await deriveKey(encryptionSecret);
      const items = [];
      for (const row of rows?.results || []) {
        const metadata = await decryptMetadata(row.metadata_ciphertext, key, owner, row.item_id);
        items.push({ itemId: row.item_id, ...metadata });
      }
      return items;
    },

    async delete(ownerActorId, itemId) {
      const owner = cleanActor(ownerActorId);
      const id = typeof itemId === 'string' ? itemId.trim().slice(0, 180) : '';
      if (!owner || !id) return { ok: false, code: 'VAULT_INPUT_INVALID' };
      const ownerKey = await ownerLookupKey(owner, encryptionSecret);
      const row = await db.prepare(
        'SELECT object_key FROM mrai_vault_items WHERE owner_key = ? AND item_id = ? LIMIT 1'
      ).bind(ownerKey, id).first();
      if (!row) return { ok: false, code: 'VAULT_ITEM_NOT_FOUND' };
      await bucket.delete(row.object_key);
      await db.prepare('DELETE FROM mrai_vault_items WHERE owner_key = ? AND item_id = ?').bind(ownerKey, id).run();
      return { ok: true };
    }
  });
}
