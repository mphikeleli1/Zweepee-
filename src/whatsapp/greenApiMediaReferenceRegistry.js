/**
 * Request-scoped Green-API media resolver.
 *
 * Raw provider download URLs never enter Core envelopes or durable records.
 * The transport layer registers the URL and passes Core only a random,
 * request-local opaque reference. The reference cannot be resolved in another
 * request; recovery must use the durable Vault source-event binding instead.
 */
const MAX_BYTES = 10 * 1024 * 1024;
const TRUSTED_HOSTS = new Set(['greenapi.com', 'green-api.com', 'greenapi.net']);

async function readBytesLimited(response, maxBytes) {
  const declared = response.headers?.get?.('content-length');
  if (declared != null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) {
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
        if (total > maxBytes) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
    } catch (_) {
      try { await reader.cancel(); } catch {}
      return null;
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  }
  try {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length > 0 && bytes.length <= maxBytes ? bytes : null;
  } catch (_) {
    return null;
  }
}

function trustedMediaUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password ||
      (url.port && url.port !== '443') ||
      !(TRUSTED_HOSTS.has(host) || [...TRUSTED_HOSTS].some((root) => host.endsWith('.' + root)))) return null;
  return url;
}

export function createGreenApiMediaReferenceRegistry({ fetchImpl = globalThis.fetch, maxBytes = MAX_BYTES, timeoutMs = 12000 } = {}) {
  if (typeof fetchImpl !== 'function' || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    throw new TypeError('GREEN_API_MEDIA_RESOLVER_CONFIGURATION_INVALID');
  }
  const references = new Map();

  function register({ provider, eventId, url, fileName = '' } = {}) {
    if (provider !== 'GREEN_API' || typeof eventId !== 'string' || !eventId.trim() || eventId.length > 256 ||
        typeof fileName !== 'string' || fileName.length > 256) return null;
    const parsed = trustedMediaUrl(url);
    if (!parsed) return null;
    const mediaRef = 'green-media:' + crypto.randomUUID();
    references.set(mediaRef, {
      provider, eventId: eventId.trim(), url: parsed.toString(),
      fileName: fileName.trim()
    });
    return mediaRef;
  }

  async function resolve({ provider, eventId, mediaRef, expectedType } = {}) {
    const saved = references.get(mediaRef);
    if (!saved || saved.provider !== provider || saved.eventId !== eventId ||
        !['DOCUMENT', 'IMAGE'].includes(expectedType)) {
      return { ok: false, code: 'GREEN_API_MEDIA_REFERENCE_NOT_FOUND' };
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    let response;
    try {
      const request = fetchImpl(saved.url, { redirect: 'error', ...(controller ? { signal: controller.signal } : {}) });
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => { try { controller?.abort(); } catch {} reject(new Error('GREEN_API_MEDIA_TIMEOUT')); }, timeoutMs);
      });
      response = await Promise.race([request, timeout]);
    } finally { if (timer) clearTimeout(timer); }
    if (!response?.ok) return { ok: false, code: 'GREEN_API_MEDIA_DOWNLOAD_FAILED' };
    const bytes = await readBytesLimited(response, maxBytes);
    if (!bytes?.length) return { ok: false, code: 'GREEN_API_MEDIA_SIZE_OR_READ_INVALID' };
    const mimeType = String(response.headers?.get?.('content-type') || '')
      .split(';')[0].trim().toLowerCase();
    return { ok: true, bytes, mimeType, fileName: saved.fileName };
  }

  return Object.freeze({ register, resolve, clear: () => references.clear() });
}
