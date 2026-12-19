import { createEncryptedVaultStore } from './encryptedVaultStore.js';

function fromBase64(value) {
  const raw = atob(String(value || ''));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
function toBase64(bytes) {
  let raw = '';
  for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(raw);
}
function details(key) {
  let name = String(key).split('/').pop() || 'personal-document.pdf';
  if (/^(?:candidate-cv|candidate-application-cv)\//.test(String(key)) && !/\.[a-z0-9]{2,5}$/i.test(name)) name += '.pdf';
  const ext = name.toLowerCase().split('.').pop();
  const contentType = ext === 'docx'
    ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : ext === 'doc' ? 'application/msword' : 'application/pdf';
  const category = /candidate-application-cv|candidate-cv/.test(key) || /\b(cv|resume)\b/i.test(name) ? 'CV'
    : /job-resumes/.test(key) ? 'OTHER' : 'APPLICATION_DOCUMENT';
  return { fileName: name.slice(-160), contentType, category };
}

/**
 * KV-compatible CV storage facade. Permanent personal documents go to the
 * encrypted, owner-scoped Vault; expiring delivery tokens remain in KV.
 * Employer credentials are deliberately not handled by this facade.
 */
export function createCvVaultStorage(env, actorId) {
  const kv = env?.RESUMES_KV || env?.USERS_KV || null;
  // Green-API identifies direct chats as "<phone>@c.us", while Meta and the
  // employment candidate table use the digits-only phone. Canonicalise both
  // forms here so uploads and later ATS reads resolve to the same Vault owner.
  const rawActor = String(actorId || '').trim();
  const ownerId = /@c\.us$/i.test(rawActor) ? rawActor.replace(/@c\.us$/i, '').replace(/[^0-9]/g, '') : rawActor;
  const configured = !!(env?.DB?.prepare && env?.MRAI_VAULT_BUCKET?.put &&
    env?.MRAI_VAULT_BUCKET?.get && env?.MRAI_VAULT_BUCKET?.delete &&
    typeof env?.VAULT_DATA_ENCRYPTION_KEY === 'string' &&
    env.VAULT_DATA_ENCRYPTION_KEY.length >= 32 && ownerId);
  const vault = configured ? createEncryptedVaultStore({
    db: env.DB, bucket: env.MRAI_VAULT_BUCKET,
    encryptionSecret: env.VAULT_DATA_ENCRYPTION_KEY
  }) : null;
  const permanentKey = key => /^(?:job-resumes|candidate-cv|candidate-application-cv)\//.test(String(key || ''));
  return Object.freeze({
    async put(key, value, options) {
      const name = String(key || '');
      if (!permanentKey(name)) {
        if (!kv?.put) throw new Error('CV_TEMPORARY_STORAGE_UNAVAILABLE');
        return kv.put(name, value, options);
      }
      if (!vault) throw new Error('CV_VAULT_STORAGE_UNAVAILABLE');
      const meta = details(name);
      const saved = await vault.put(ownerId, {
        ...meta,
        ...(typeof options?.fileName === 'string' ? { fileName: options.fileName } : {}),
        ...(typeof options?.contentType === 'string' ? { contentType: options.contentType } : {}),
        ...(typeof options?.category === 'string' ? { category: options.category } : {}),
        bytes: fromBase64(value), description: 'Private employment document'
      });
      if (!saved.ok) throw new Error(saved.code || 'CV_VAULT_SAVE_FAILED');
      return 'vault-item/' + saved.item.itemId;
    },
    async get(key) {
      const name = String(key || '');
      if (!name.startsWith('vault-item/')) return kv?.get?.(name) ?? null;
      if (!vault) return null;
      const result = await vault.get(ownerId, name.slice('vault-item/'.length));
      return result?.bytes ? toBase64(result.bytes) : null;
    },
    async delete(key) {
      const name = String(key || '');
      if (!name.startsWith('vault-item/')) return kv?.delete?.(name);
      if (!vault) return;
      return vault.delete(ownerId, name.slice('vault-item/'.length));
    }
  });
}
