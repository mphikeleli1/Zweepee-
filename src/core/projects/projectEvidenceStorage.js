/**
 * Encrypted project evidence object adapter.
 *
 * This adapter handles bytes only. The application service must authorize the
 * actor and classification before calling get(); metadata registration remains
 * a separate, versioned project-domain command.
 */
const PREFIX = 'mrai:project-evidence:v1:';
const MAX_BYTES = 20 * 1024 * 1024;
const TYPES = new Set([
  'application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'text/plain', 'text/csv'
]);
const CLASSIFICATIONS = new Set(['INTERNAL', 'CONFIDENTIAL', 'RESTRICTED']);
const ID = /^[A-Za-z0-9:_-]{1,128}$/;

function bytesOf(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}
function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}
function decode(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}
function aad({ actorId, workspaceId, projectId, evidenceId, classification, contentType }) {
  return new TextEncoder().encode(JSON.stringify([
    'mrAI:project-evidence:v1', actorId, workspaceId, projectId, evidenceId, classification, contentType
  ]));
}
async function deriveKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) return null;
  const digest = await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode('mrAI:project-evidence-encryption:v1:' + secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
function detectContentType(bytes, declaredType) {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 &&
      bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return 'application/pdf';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
      bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d &&
      bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) return null;
    if (declaredType === 'text/csv' && value.includes(',')) return 'text/csv';
    return 'text/plain';
  } catch (_) {
    return null;
  }
}

function validIdentity(value) {
  return value && ['actorId','workspaceId','projectId','evidenceId'].every(key => ID.test(value[key] || '')) &&
    CLASSIFICATIONS.has(value.classification);
}

/**
 * bucket is a Cloudflare R2 binding. No public URLs are created or returned.
 * Reads require the caller to supply the expected digest from authorized,
 * encrypted project metadata; ciphertext tampering and context swaps fail closed.
 */
export function createProjectEvidenceStorage({ bucket, encryptionSecret, idFactory = () => crypto.randomUUID() } = {}) {
  if (!bucket || typeof bucket.put !== 'function' || typeof bucket.get !== 'function') {
    throw new TypeError('A private R2-compatible bucket binding is required');
  }
  if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
    throw new TypeError('A project evidence encryption key is required');
  }
  if (typeof idFactory !== 'function') throw new TypeError('An evidence ID factory is required');

  return Object.freeze({
    async put({ actorId, workspaceId, projectId, evidenceId, classification = 'INTERNAL', bytes, contentType } = {}) {
      const identity = { actorId, workspaceId, projectId, evidenceId, classification };
      const input = bytesOf(bytes);
      if (!validIdentity(identity) || !input || input.byteLength < 1 || input.byteLength > MAX_BYTES ||
          !TYPES.has(contentType) || detectContentType(input, contentType) !== contentType) return { ok: false, code: 'PROJECT_EVIDENCE_UPLOAD_INVALID' };
      const key = await deriveKey(encryptionSecret);
      if (!key) return { ok: false, code: 'PROJECT_EVIDENCE_ENCRYPTION_UNAVAILABLE' };
      const iv = crypto.getRandomValues(new Uint8Array(12));
      let encrypted;
      try {
        encrypted = new Uint8Array(await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv, additionalData: aad({ ...identity, contentType }) }, key, input
        ));
      } catch (_) {
        return { ok: false, code: 'PROJECT_EVIDENCE_ENCRYPTION_FAILED' };
      }
      const objectId = idFactory();
      if (typeof objectId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(objectId)) {
        return { ok: false, code: 'PROJECT_EVIDENCE_OBJECT_ID_INVALID' };
      }
      const storageRef = 'ev:' + objectId;
      const body = PREFIX + encode(new Uint8Array([...iv, ...encrypted]));
      try {
        const stored = await bucket.put(storageRef, body, {
          onlyIf: { etagDoesNotMatch: '*' },
          httpMetadata: { contentType: 'application/octet-stream', cacheControl: 'private, no-store' },
          customMetadata: {
            schema: '1', sha256: await digest(input), contentType,
            classification, actorId, workspaceId, projectId, evidenceId
          }
        });
        if (!stored) return { ok: false, code: 'PROJECT_EVIDENCE_OBJECT_ID_COLLISION', retrySafe: true };
      } catch (_) {
        return { ok: false, code: 'PROJECT_EVIDENCE_STORAGE_UNAVAILABLE', retrySafe: true };
      }
      return {
        ok: true,
        evidence: {
          storageRef, sha256: await digest(input), byteLength: input.byteLength,
          contentType, classification
        }
      };
    },

    async delete({ actorId, workspaceId, projectId, evidenceId, classification = 'INTERNAL', storageRef } = {}) {
      const identity = { actorId, workspaceId, projectId, evidenceId, classification };
      if (!validIdentity(identity) || typeof storageRef !== 'string' ||
          !/^ev:[A-Za-z0-9_-]{16,128}$/.test(storageRef)) {
        return { ok:false, code:'PROJECT_EVIDENCE_DELETE_INVALID' };
      }
      let object;
      try { object = await bucket.get(storageRef); }
      catch (_) { return { ok:false, code:'PROJECT_EVIDENCE_STORAGE_UNAVAILABLE', retrySafe:true }; }
      if (!object) return { ok:true, alreadyAbsent:true };
      const metadata = object.customMetadata || {};
      if (metadata.schema !== '1' || metadata.classification !== classification || metadata.actorId !== actorId ||
          metadata.workspaceId !== workspaceId || metadata.projectId !== projectId ||
          metadata.evidenceId !== evidenceId) {
        return { ok:false, code:'PROJECT_EVIDENCE_METADATA_MISMATCH' };
      }
      try {
        await bucket.delete(storageRef);
        return { ok:true, deleted:true };
      } catch (_) {
        return { ok:false, code:'PROJECT_EVIDENCE_STORAGE_DELETE_FAILED', retrySafe:true };
      }
    },

    async get({ actorId, workspaceId, projectId, evidenceId, classification = 'INTERNAL', storageRef, expectedSha256 } = {}) {
      const identity = { actorId, workspaceId, projectId, evidenceId, classification };
      if (!validIdentity(identity) || typeof storageRef !== 'string' ||
          !/^ev:[A-Za-z0-9_-]{16,128}$/.test(storageRef) || !/^[a-f0-9]{64}$/.test(expectedSha256 || '')) {
        return { ok: false, code: 'PROJECT_EVIDENCE_READ_INVALID' };
      }
      let object;
      try { object = await bucket.get(storageRef); }
      catch (_) { return { ok: false, code: 'PROJECT_EVIDENCE_STORAGE_UNAVAILABLE', retrySafe: true }; }
      if (!object) return { ok: false, code: 'PROJECT_EVIDENCE_NOT_FOUND' };
      const metadata = object.customMetadata || {};
      if (metadata.schema !== '1' || metadata.sha256 !== expectedSha256 ||
          metadata.classification !== classification || metadata.actorId !== actorId || metadata.workspaceId !== workspaceId ||
          metadata.projectId !== projectId || metadata.evidenceId !== evidenceId || !TYPES.has(metadata.contentType)) {
        return { ok: false, code: 'PROJECT_EVIDENCE_METADATA_MISMATCH' };
      }
      const key = await deriveKey(encryptionSecret);
      if (!key) return { ok: false, code: 'PROJECT_EVIDENCE_ENCRYPTION_UNAVAILABLE' };
      try {
        const stored = new TextDecoder().decode(await object.arrayBuffer());
        if (!stored.startsWith(PREFIX)) throw new Error('invalid prefix');
        const packed = decode(stored.slice(PREFIX.length));
        if (packed.length <= 28) throw new Error('invalid ciphertext');
        const plaintext = new Uint8Array(await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: packed.slice(0, 12), additionalData: aad({ ...identity, contentType: metadata.contentType }) },
          key, packed.slice(12)
        ));
        if (await digest(plaintext) !== expectedSha256) {
          return { ok: false, code: 'PROJECT_EVIDENCE_INTEGRITY_FAILED' };
        }
        return {
          ok: true,
          bytes: plaintext,
          contentType: metadata.contentType,
          byteLength: plaintext.byteLength,
          sha256: expectedSha256
        };
      } catch (_) {
        return { ok: false, code: 'PROJECT_EVIDENCE_DECRYPTION_FAILED' };
      }
    }
  });
}

export const PROJECT_EVIDENCE_MAX_BYTES = MAX_BYTES;
