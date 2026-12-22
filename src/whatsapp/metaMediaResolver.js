/**
 * Request-scoped Meta WhatsApp media resolver.
 *
 * Core receives only an opaque media reference. The media ID, Graph API
 * access token and signed download URL remain inside this provider adapter.
 */
const MAX_BYTES = 10 * 1024 * 1024;
const TRUSTED_HOSTS = ['lookaside.fbsbx.com', 'fbcdn.net', 'facebook.com'];

function trustedDownloadUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password ||
      (url.port && url.port !== '443') ||
      !TRUSTED_HOSTS.some((root) => host === root || host.endsWith('.' + root))) return null;
  return url;
}

async function readBytesLimited(response, maxBytes) {
  const declared = response.headers?.get?.('content-length');
  if (declared != null && (!/^\\d+$/.test(declared) || Number(declared) > maxBytes)) {
    try { await response.body?.cancel?.(); } catch {}
    return null;
  }
  if (response.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) { await reader.cancel(); return null; }
        chunks.push(value);
      }
    } catch (_) { try { await reader.cancel(); } catch {} return null; }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes.length ? bytes : null;
  }
  try {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length && bytes.length <= maxBytes ? bytes : null;
  } catch (_) { return null; }
}

function withTimeout(fetchImpl, url, options, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  const request = fetchImpl(url, { ...options, redirect: 'error',
    ...(controller ? { signal: controller.signal } : {}) });
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try { controller?.abort(); } catch {}
      reject(new Error('META_MEDIA_REQUEST_TIMEOUT'));
    }, timeoutMs);
  });
  return Promise.race([request, timeout]).finally(() => { if (timer) clearTimeout(timer); });
}

export function createMetaMediaResolver({ accessToken, graphApiVersion, fetchImpl = globalThis.fetch,
  maxBytes = MAX_BYTES, timeoutMs = 12000 } = {}) {
  if (typeof accessToken !== 'string' || accessToken.length < 20 || accessToken.length > 4096 ||
      typeof graphApiVersion !== 'string' || !/^v[0-9]{2}\\.[0-9]+$/.test(graphApiVersion) ||
      typeof fetchImpl !== 'function' || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    throw new TypeError('META_MEDIA_RESOLVER_CONFIGURATION_INVALID');
  }
  const references = new Map();

  function register({ provider, eventId, mediaId, fileName = '' } = {}) {
    if (provider !== 'META_WEBHOOK' || typeof eventId !== 'string' || !eventId.trim() ||
        eventId.length > 256 || typeof mediaId !== 'string' || !/^[0-9]{1,64}$/.test(mediaId) ||
        typeof fileName !== 'string' || fileName.length > 160) return null;
    const mediaRef = 'meta-media:' + crypto.randomUUID();
    references.set(mediaRef, { provider, eventId: eventId.trim(), mediaId, fileName: fileName.trim() });
    return mediaRef;
  }

  async function resolve({ provider, eventId, mediaRef, expectedType } = {}) {
    const saved = references.get(mediaRef);
    if (!saved || saved.provider !== provider || saved.eventId !== eventId ||
        !['DOCUMENT', 'IMAGE'].includes(expectedType)) {
      return { ok: false, code: 'META_MEDIA_REFERENCE_NOT_FOUND' };
    }
    try {
      const metadataResponse = await withTimeout(fetchImpl,
        'https://graph.facebook.com/' + graphApiVersion + '/' + encodeURIComponent(saved.mediaId),
        { headers: { Authorization: 'Bearer ' + accessToken } }, timeoutMs);
      if (!metadataResponse.ok) return { ok: false, code: 'META_MEDIA_METADATA_UNAVAILABLE' };
      const metadata = await metadataResponse.json();
      const downloadUrl = trustedDownloadUrl(metadata?.url);
      if (!downloadUrl) return { ok: false, code: 'META_MEDIA_DOWNLOAD_URL_UNTRUSTED' };
      const response = await withTimeout(fetchImpl, downloadUrl.toString(),
        { headers: { Authorization: 'Bearer ' + accessToken } }, timeoutMs);
      if (!response.ok) return { ok: false, code: 'META_MEDIA_DOWNLOAD_FAILED' };
      const bytes = await readBytesLimited(response, maxBytes);
      if (!bytes) return { ok: false, code: 'META_MEDIA_SIZE_OR_READ_INVALID' };
      const mimeType = String(response.headers?.get?.('content-type') || metadata?.mime_type || '')
        .split(';')[0].trim().toLowerCase();
      const fileName = saved.fileName || (expectedType === 'IMAGE'
        ? (mimeType === 'image/png' ? 'image.png' : 'image.jpg')
        : 'document.pdf');
      return { ok: true, bytes, mimeType, fileName };
    } catch (_) {
      return { ok: false, code: 'META_MEDIA_PROVIDER_UNAVAILABLE' };
    }
  }

  return Object.freeze({ register, resolve, clear: () => references.clear() });
}
