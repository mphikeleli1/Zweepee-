import { createGreenApiMediaReferenceRegistry } from '../whatsapp/greenApiMediaReferenceRegistry.js';
import { createMetaMediaResolver } from '../whatsapp/metaMediaResolver.js';

const FORMATS = Object.freeze({
  pdf: { contentType: 'application/pdf', category: 'OTHER', kind: 'DOCUMENT' },
  doc: { contentType: 'application/msword', category: 'OTHER', kind: 'DOCUMENT' },
  docx: { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', category: 'OTHER', kind: 'DOCUMENT' },
  jpg: { contentType: 'image/jpeg', category: 'OTHER', kind: 'IMAGE' },
  jpeg: { contentType: 'image/jpeg', category: 'OTHER', kind: 'IMAGE' },
  png: { contentType: 'image/png', category: 'OTHER', kind: 'IMAGE' }
});

/**
 * Existing PIN/relationship-authorized WhatsApp Vault upload path.
 * Provider URL handling is delegated to the shared request-scoped resolver;
 * the Vault still validates the actual file signature before encryption.
 */
export async function saveWhatsAppDocumentToVault({
  vaultStore, actorId, media, eventId = null, provider = 'GREEN_API', metaAccessToken = null, metaGraphApiVersion = null, fetchImpl = globalThis.fetch
} = {}) {
  if (!vaultStore || typeof vaultStore.put !== 'function') return { ok: false, code: 'VAULT_STORE_NOT_CONFIGURED' };
  if (typeof actorId !== 'string' || !actorId.trim() || actorId.length > 160) {
    return { ok: false, code: 'VAULT_OWNER_INVALID' };
  }
  const fileName = typeof media?.fileName === 'string' ? media.fileName.trim().slice(0, 160) : '';
  if (!fileName || fileName.includes('/') || fileName.includes(String.fromCharCode(92))) {
    return { ok: false, code: 'VAULT_DOCUMENT_NAME_INVALID' };
  }
  const extension = fileName.toLowerCase().match(/\\.([a-z0-9]+)$/)?.[1] || '';
  const format = FORMATS[extension];
  if (!format || (media?.kind === 'image' && format.kind !== 'IMAGE') ||
      (media?.kind === 'document' && format.kind !== 'DOCUMENT')) {
    return { ok: false, code: 'VAULT_DOCUMENT_FORMAT_UNSUPPORTED' };
  }
  const stableEventId = typeof eventId === 'string' && eventId.trim()
    ? eventId.trim().slice(0, 256) : 'vault-upload-' + crypto.randomUUID();
  let resolver;
  let mediaRef;
  let downloaded;
  if (provider === 'META_WEBHOOK') {
    if (typeof metaAccessToken !== 'string' || typeof metaGraphApiVersion !== 'string') return { ok: false, code: 'VAULT_META_MEDIA_NOT_CONFIGURED' };
    resolver = createMetaMediaResolver({ accessToken: metaAccessToken, graphApiVersion: metaGraphApiVersion, fetchImpl });
    mediaRef = resolver.register({ provider, eventId: stableEventId, mediaId: media?.mediaId, fileName });
    if (!mediaRef) return { ok: false, code: 'VAULT_MEDIA_REFERENCE_INVALID' };
    downloaded = await resolver.resolve({ provider, eventId: stableEventId, mediaRef, expectedType: format.kind });
  } else if (provider === 'GREEN_API') {
    resolver = createGreenApiMediaReferenceRegistry({ fetchImpl });
    mediaRef = resolver.register({ provider, eventId: stableEventId, url: media?.url, fileName });
    if (!mediaRef) return { ok: false, code: 'VAULT_MEDIA_URL_UNTRUSTED' };
    downloaded = await resolver.resolve({ provider, eventId: stableEventId, mediaRef, expectedType: format.kind });
  } else return { ok: false, code: 'VAULT_MEDIA_PROVIDER_UNSUPPORTED' };
  resolver.clear();
  if (!downloaded?.ok) return {
    ok: false,
    code: ['GREEN_API_MEDIA_SIZE_OR_READ_INVALID','META_MEDIA_SIZE_OR_READ_INVALID'].includes(downloaded?.code)
      ? 'VAULT_DOCUMENT_DOWNLOAD_INVALID'
      : ['GREEN_API_MEDIA_DOWNLOAD_FAILED','META_MEDIA_DOWNLOAD_FAILED','META_MEDIA_METADATA_UNAVAILABLE'].includes(downloaded?.code)
        ? 'VAULT_MEDIA_DOWNLOAD_FAILED' : 'VAULT_MEDIA_DOWNLOAD_INVALID'
  };
  if (downloaded.mimeType !== format.contentType) {
    return { ok: false, code: 'VAULT_DOCUMENT_MIME_MISMATCH' };
  }
  const stored = await vaultStore.put(actorId, {
    fileName, contentType: format.contentType, category: format.category, bytes: downloaded.bytes
  });
  if (!stored?.ok) return { ok: false, code: stored?.code || 'VAULT_DOCUMENT_STORE_FAILED' };
  return { ok: true, item: stored.item };
}
