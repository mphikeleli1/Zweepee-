const MAX_BYTES = 10 * 1024 * 1024;
const TRUSTED_HOSTS = ['greenapi.com', 'green-api.com', 'greenapi.net'];
const FORMATS = Object.freeze({
  pdf: { contentType: 'application/pdf', category: 'OTHER' },
  doc: { contentType: 'application/msword', category: 'OTHER' },
  docx: { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', category: 'OTHER' },
  jpg: { contentType: 'image/jpeg', category: 'OTHER' },
  jpeg: { contentType: 'image/jpeg', category: 'OTHER' },
  png: { contentType: 'image/png', category: 'OTHER' }
});

function trustedUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !TRUSTED_HOSTS.some((domain) => host === domain || host.endsWith('.' + domain))) return null;
    return url;
  } catch {
    return null;
  }
}

async function readBounded(response, maxBytes) {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  if (!total) return null;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

/** Download a WhatsApp attachment only from the configured transport host and
 * pass its original bytes directly to the encrypted, owner-scoped Vault. */
export async function saveWhatsAppDocumentToVault({ vaultStore, actorId, media, fetchImpl = globalThis.fetch } = {}) {
  if (!vaultStore || typeof vaultStore.put !== 'function') return { ok: false, code: 'VAULT_STORE_NOT_CONFIGURED' };
  if (typeof actorId !== 'string' || !actorId.trim() || actorId.length > 160) {
    return { ok: false, code: 'VAULT_OWNER_INVALID' };
  }
  const url = trustedUrl(media?.url);
  if (!url) return { ok: false, code: 'VAULT_MEDIA_URL_UNTRUSTED' };
  const fileName = typeof media?.fileName === 'string' ? media.fileName.trim().slice(0, 160) : '';
  if (!fileName || fileName.includes('/') || fileName.includes(String.fromCharCode(92))) {
    return { ok: false, code: 'VAULT_DOCUMENT_NAME_INVALID' };
  }
  const extension = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  const format = FORMATS[extension];
  if (!format) return { ok: false, code: 'VAULT_DOCUMENT_FORMAT_UNSUPPORTED' };
  try {
    const response = await fetchImpl(url.toString(), { redirect: 'error' });
    if (!response.ok) return { ok: false, code: 'VAULT_MEDIA_DOWNLOAD_FAILED' };
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > MAX_BYTES) return { ok: false, code: 'VAULT_DOCUMENT_TOO_LARGE' };
    const bytes = await readBounded(response, MAX_BYTES);
    if (!bytes) return { ok: false, code: 'VAULT_DOCUMENT_DOWNLOAD_INVALID' };
    const stored = await vaultStore.put(actorId, {
      fileName, contentType: format.contentType, category: format.category, bytes
    });
    if (!stored?.ok) return { ok: false, code: stored?.code || 'VAULT_DOCUMENT_STORE_FAILED' };
    return { ok: true, item: stored.item };
  } catch {
    return { ok: false, code: 'VAULT_DOCUMENT_STORE_FAILED' };
  }
}
