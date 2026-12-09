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


function decodePdfLiteral(value) {
  return value.replace(/\\\\([nrtbf()\\\\])/g, (_, ch) => ({ n: '\\n', r: '\\r', t: '\\t', b: '\\b', f: '\\f' }[ch] ?? ch))
    .replace(/\\\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
    .replace(/\\\\\\r?\\n/g, '');
}

function decodePdfString(raw) {
  const value = raw.trim();
  if (value.startsWith('(') && value.endsWith(')')) return decodePdfLiteral(value.slice(1, -1));
  if (value.startsWith('<') && value.endsWith('>')) {
    const hex = value.slice(1, -1).replace(/\\s/g, '').replace(/[^0-9a-f]/gi, '');
    const padded = hex.length % 2 ? hex + '0' : hex;
    const bytes = new Uint8Array(padded.match(/.{2}/g)?.map((pair) => parseInt(pair, 16)) || []);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      let out = '';
      for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      return out;
    }
    return new TextDecoder('windows-1252').decode(bytes);
  }
  return '';
}

function pdfTextFromContent(source) {
  const output = [];
  const token = /\\(((?:\\\\.|[^\\\\)])*)\\)|<([0-9a-f\\s]+)>/gi;
  let match;
  while ((match = token.exec(source))) {
    const raw = match[0];
    const tail = source.slice(token.lastIndex, token.lastIndex + 12);
    if (/^\\s*(?:Tj|TJ|'|")\\b/.test(tail) || /^\\s*(?:Tj|TJ|'|")/.test(tail)) {
      output.push(decodePdfString(raw));
    }
  }
  return output.join(' ');
}

export async function extractPdfText(bytes) {
  const source = new TextDecoder('latin1').decode(bytes);
  const streams = [];
  const streamPattern = /stream\\r?\\n([\\s\\S]*?)\\r?\\nendstream/g;
  let match;
  while ((match = streamPattern.exec(source))) {
    const raw = match[1];
    const start = streamPattern.lastIndex - match[0].length + match[0].indexOf(raw);
    const rawBytes = bytes.subarray(start, start + raw.length);
    const dictionary = source.slice(Math.max(0, match.index - 500), match.index);
    let content = rawBytes;
    if (/\\/FlateDecode/.test(dictionary)) {
      try {
        const decompressed = await new Response(new Blob([rawBytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
        content = new Uint8Array(decompressed);
      } catch { continue; }
    }
    streams.push(new TextDecoder('latin1').decode(content));
  }
  return streams.map(pdfTextFromContent).filter(Boolean).join(' ').replace(/\\s+/g, ' ').trim().slice(0, 50000);
}

export function classifyDocumentText(text, fileName = '') {
  const value = String(text || '').toLowerCase();
  const name = String(fileName || '').toLowerCase();
  if (!value.trim()) return { classification: null, confidence: 'none', reason: 'No extractable text found; the document may be scanned or image-only.' };
  const signals = [
    ['CV', /\\b(curriculum vitae|professional summary|work experience|employment history|career objective|personal profile|references available on request)\\b/g, /\\b(cv|resume|curriculum)\\b/],
    ['QUALIFICATION', /\\b(certificate|qualification|diploma|degree|transcript|statement of results|national senior certificate|matric certificate)\\b/g, /\\b(certificate|diploma|degree|results)\\b/],
    ['REFERENCE', /\\b(to whom it may concern|reference letter|letter of recommendation|employment reference)\\b/g, /\\b(reference|recommendation)\\b/]
  ];
  const ranked = signals.map(([kind, pattern, filePattern]) => {
    const matches = value.match(pattern) || [];
    const score = matches.length + (filePattern.test(name) ? 2 : 0);
    return { classification: kind, score };
  }).sort((a, b) => b.score - a.score);
  if (!ranked[0].score || ranked[0].score === ranked[1].score) {
    return { classification: null, confidence: 'low', reason: 'The document type is ambiguous; ask the sender to identify it.' };
  }
  return { classification: ranked[0].classification, confidence: ranked[0].score >= 3 ? 'high' : 'medium', reason: 'Suggested from document text and filename; user confirmation is still required.' };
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
    const extractedText = extension === 'pdf' ? await extractPdfText(bytes) : '';
    const suggestion = extension === 'pdf' ? classifyDocumentText(extractedText, fileName) : {
      classification: null, confidence: 'none', reason: 'Automatic text extraction is not yet available for this Word format.'
    };
    return { success: true, key, fileName, contentType, size: bytes.length, extractedText, ...suggestion };
  } catch {
    return { success: false, status: 'RESUME_STORAGE_FAILED' };
  }
}
