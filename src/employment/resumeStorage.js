const MAX_RESUME_BYTES = 10 * 1024 * 1024;
const TRUSTED_MEDIA_HOSTS = ['greenapi.com', 'green-api.com', 'greenapi.net', 'yandexcloud.net'];

function trustedMediaUrl(raw) {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const trusted = TRUSTED_MEDIA_HOSTS.some((domain) => host === domain || host.endsWith('.' + domain));
    return url.protocol === 'https:' && trusted ? url : null;
  } catch {
    return null;
  }
}

function extensionOf(name) {
  const match = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] || '';
}

function validFileSignature(bytes, extension) {
  if (extension === 'pdf') return bytes.length >= 5 && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
  if (extension === 'doc') return bytes.length >= 8 && [0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((v, i) => bytes[i] === v);
  if (extension === 'docx') return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  return false;
}

async function digestHex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Stores a user-sent CV privately in the existing Cloudflare KV namespace.
 * Only PDF/DOC/DOCX files are accepted; no public URL is created.
 */
export async function saveJobResume(env, media, waId, fetchImpl = globalThis.fetch) {
  const store = env?.RESUMES_KV || env?.USERS_KV;
  if (!store?.put) return { success: false, status: 'RESUME_STORAGE_NOT_CONFIGURED' };
  const url = trustedMediaUrl(media?.url);
  if (!url) return { success: false, status: 'UNTRUSTED_MEDIA_URL' };

  const fileName = String(media?.fileName || 'resume').slice(0, 120);
  const extension = extensionOf(fileName);
  if (!['pdf', 'doc', 'docx'].includes(extension)) {
    return { success: false, status: 'UNSUPPORTED_RESUME_FORMAT' };
  }

  try {
    const response = await fetchImpl(url.toString(), { redirect: 'error' });
    if (!response.ok) return { success: false, status: 'RESUME_DOWNLOAD_FAILED' };
    const declaredSize = Number(response.headers.get('content-length') || 0);
    if (declaredSize > MAX_RESUME_BYTES) return { success: false, status: 'RESUME_TOO_LARGE' };
    if (!response.body) return { success: false, status: 'RESUME_DOWNLOAD_FAILED' };
    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_RESUME_BYTES) {
        await reader.cancel();
        return { success: false, status: 'RESUME_TOO_LARGE' };
      }
      chunks.push(value);
    }
    if (!totalBytes) return { success: false, status: 'RESUME_FILE_INVALID' };
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    if (!validFileSignature(bytes, extension)) return { success: false, status: 'RESUME_FILE_INVALID' };

    const ownerHash = await digestHex(String(waId || ''));
    const key = `job-resumes/${ownerHash}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
    const contentType = extension === 'pdf' ? 'application/pdf'
      : extension === 'doc' ? 'application/msword'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    // 10 MB source limit becomes ~13.4 MB base64, within Cloudflare KV's 25 MiB value limit.
    await store.put(key, btoa(binary), { expirationTtl: 60 * 60 * 24 * 90 });
    return { success: true, key, fileName, contentType, size: bytes.length };
  } catch {
    return { success: false, status: 'RESUME_STORAGE_FAILED' };
  }
}
