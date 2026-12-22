const MAX_RESUME_BYTES = 10 * 1024 * 1024;
const TRUSTED_MEDIA_HOSTS = ['greenapi.com', 'green-api.com', 'greenapi.net'];

function trustedMediaUrl(raw) {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const trusted = TRUSTED_MEDIA_HOSTS.some((domain) => host === domain || host.endsWith('.' + domain));
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && trusted ? url : null;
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

const MAX_DOCX_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_DOCX_TOTAL_BYTES = 6 * 1024 * 1024;
const MAX_PDF_STREAM_BYTES = 4 * 1024 * 1024;
const MAX_PDF_TOTAL_DECOMPRESSED_BYTES = 12 * 1024 * 1024;

async function decompressBounded(input, format, maxBytes) {
  try {
    const stream = new Blob([input]).stream().pipeThrough(new DecompressionStream(format));
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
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
    const output = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
    return output;
  } catch {
    return null;
  }
}


function decodePdfLiteral(value) {
  return value.replace(/\\([nrtbf()\\])/g, (_, ch) => ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[ch] ?? ch))
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
    .replace(/\\\r?\n/g, '');
}

function decodePdfString(raw) {
  const value = raw.trim();
  if (value.startsWith('(') && value.endsWith(')')) return decodePdfLiteral(value.slice(1, -1));
  if (value.startsWith('<') && value.endsWith('>')) {
    const hex = value.slice(1, -1).replace(/\s/g, '').replace(/[^0-9a-f]/gi, '');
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
  const token = /\(((?:\\.|[^\\)])*)\)|<([0-9a-f\s]+)>/gi;
  let match;
  while ((match = token.exec(source))) {
    const raw = match[0];
    const tail = source.slice(token.lastIndex, token.lastIndex + 12);
    if (/^\s*(?:Tj|TJ|'|")/.test(tail)) output.push(decodePdfString(raw));
  }
  return output.join(' ');
}

export async function extractPdfText(bytes) {
  const source = new TextDecoder('latin1').decode(bytes);
  const streams = [];
  let totalDecodedBytes = 0;
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamPattern.exec(source))) {
    const raw = match[1];
    const start = match.index + match[0].indexOf(raw);
    const rawBytes = bytes.subarray(start, start + raw.length);
    const dictionary = source.slice(Math.max(0, match.index - 500), match.index);
    let content = rawBytes;
    if (/\/FlateDecode/.test(dictionary)) {
      content = await decompressBounded(rawBytes, 'deflate', MAX_PDF_STREAM_BYTES);
      if (!content) continue;
    }
    if (content.length > MAX_PDF_TOTAL_DECOMPRESSED_BYTES - totalDecodedBytes) break;
    totalDecodedBytes += content.length;
    streams.push(new TextDecoder('latin1').decode(content));
    if (totalDecodedBytes >= MAX_PDF_TOTAL_DECOMPRESSED_BYTES) break;
  }
  return streams.map(pdfTextFromContent).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 50000);
}


function bytesToBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function zipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return [];
  const entries = view.getUint16(eocd + 10, true);
  let cursor = view.getUint32(eocd + 16, true);
  const found = [];
  for (let i = 0; i < Math.min(entries, 256) && cursor + 46 <= bytes.length; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const centralEnd = cursor + 46 + nameLength + extraLength + commentLength;
    if (centralEnd > bytes.length) break;
    const name = new TextDecoder().decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      cursor = centralEnd;
      continue;
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart > bytes.length || compressedSize > bytes.length - dataStart) {
      cursor = centralEnd;
      continue;
    }
    found.push({ name, method, compressed: bytes.subarray(dataStart, dataStart + compressedSize) });
    cursor = centralEnd;
  }
  return found;
}

async function inflateZipEntry(entry, maxBytes = MAX_DOCX_ENTRY_BYTES) {
  if (entry.method === 0) return entry.compressed.length <= maxBytes ? entry.compressed : null;
  if (entry.method !== 8) return null;
  return decompressBounded(entry.compressed, 'deflate-raw', maxBytes);
}

function decodeXmlText(xml) {
  return xml.replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

export async function extractDocxText(bytes) {
  const entries = zipEntries(bytes).filter((entry) =>
    /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/i.test(entry.name)
  );
  const texts = [];
  let totalBytes = 0;
  for (const entry of entries.slice(0, 32)) {
    const remaining = MAX_DOCX_TOTAL_BYTES - totalBytes;
    if (remaining <= 0) break;
    const data = await inflateZipEntry(entry, Math.min(MAX_DOCX_ENTRY_BYTES, remaining));
    if (!data) continue;
    totalBytes += data.byteLength;
    const text = decodeXmlText(new TextDecoder().decode(data));
    if (text) texts.push(text);
  }
  return texts.join('\n').slice(0, 50000);
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = new TextEncoder().encode(type);
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length); chunk.set(name, 4); chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

async function pdfFlateImageToPng(raw, dictionary) {
  const width = Number(dictionary.match(/\/Width\s+(\d+)/)?.[1] || 0);
  const height = Number(dictionary.match(/\/Height\s+(\d+)/)?.[1] || 0);
  const bits = Number(dictionary.match(/\/BitsPerComponent\s+(\d+)/)?.[1] || 0);
  const color = dictionary.match(/\/ColorSpace\s*\/(DeviceRGB|DeviceGray)\b/);
  const colors = color?.[1] === 'DeviceRGB' ? 3 : color?.[1] === 'DeviceGray' ? 1 : 0;
  if (!width || !height || width * height > 4000000 || bits !== 8 || !colors) return null;
  const expectedBytes = height * (width * colors + 1);
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes > MAX_PDF_STREAM_BYTES) return null;
  const decoded = await decompressBounded(raw, 'deflate', expectedBytes);
  if (!decoded) return null;
  const rowBytes = width * colors;
  const parms = dictionary.match(/\/DecodeParms\s*<<([\s\S]*?)>>/);
  const params = parms?.[1] || '';
  const predictor = Number(params.match(/\/Predictor\s+(\d+)/)?.[1] || 1);
  const columns = Number(params.match(/\/Columns\s+(\d+)/)?.[1] || width);
  const bpp = colors;
  const pixels = new Uint8Array(rowBytes * height);
  if (predictor === 1) {
    if (decoded.length < pixels.length) return null;
    pixels.set(decoded.subarray(0, pixels.length));
  } else if (predictor === 2) {
    if (columns !== width || decoded.length < pixels.length) return null;
    pixels.set(decoded.subarray(0, pixels.length));
    for (let y = 0; y < height; y++) for (let x = bpp; x < rowBytes; x++) {
      const i = y * rowBytes + x; pixels[i] = (pixels[i] + pixels[i - bpp]) & 255;
    }
  } else if (predictor >= 10 && predictor <= 15) {
    if (decoded.length < height * (rowBytes + 1)) return null;
    for (let y = 0; y < height; y++) {
      const src = y * (rowBytes + 1), filter = decoded[src], dst = y * rowBytes;
      for (let x = 0; x < rowBytes; x++) {
        const value = decoded[src + 1 + x], left = x >= bpp ? pixels[dst + x - bpp] : 0;
        const up = y ? pixels[dst - rowBytes + x] : 0;
        const upperLeft = y && x >= bpp ? pixels[dst - rowBytes + x - bpp] : 0;
        let add = 0;
        if (filter === 1) add = left;
        else if (filter === 2) add = up;
        else if (filter === 3) add = Math.floor((left + up) / 2);
        else if (filter === 4) {
          const p = left + up - upperLeft, pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upperLeft);
          add = pa <= pb && pa <= pc ? left : pb <= pc ? up : upperLeft;
        } else if (filter !== 0) return null;
        pixels[dst + x] = (value + add) & 255;
      }
    }
  } else return null;
  const scanlines = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y++) scanlines.set(pixels.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1);
  const compressed = new Uint8Array(await new Response(new Blob([scanlines]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const header = new Uint8Array(13), hv = new DataView(header.buffer);
  hv.setUint32(0, width); hv.setUint32(4, height); header[8] = 8; header[9] = colors === 3 ? 2 : 0;
  const signature = new Uint8Array([137,80,78,71,13,10,26,10]);
  const chunks = [pngChunk('IHDR', header), pngChunk('IDAT', compressed), pngChunk('IEND', new Uint8Array())];
  const output = new Uint8Array(signature.length + chunks.reduce((n, item) => n + item.length, 0));
  let offset = 0; output.set(signature, offset); offset += signature.length;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; }
  return output;
}

async function runDocumentOcr(ai, imageBytes, mime, prompt, maxTokens) {
  const result = await ai.run('@cf/meta/llama-3.2-11b-vision-instruct', {
    prompt, image: 'data:' + mime + ';base64,' + bytesToBase64(imageBytes),
    max_tokens: maxTokens, temperature: 0
  });
  return String(result?.response || result?.result || '').trim();
}

async function extractPdfImageOcr(bytes, ai) {
  if (!ai?.run) return '';
  const source = new TextDecoder('latin1').decode(bytes);
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  const results = [];
  let match;
  while ((match = streamPattern.exec(source)) && results.length < 8) {
    const dictionary = source.slice(Math.max(0, match.index - 1600), match.index);
    if (!/\/Subtype\s*\/Image/.test(dictionary)) continue;
    const raw = match[1], start = match.index + match[0].indexOf(raw);
    const rawBytes = bytes.subarray(start, start + raw.length);
    if (rawBytes.length < 100 || rawBytes.length > 5 * 1024 * 1024) continue;
    let imageBytes = null, mime = '';
    if (/\/DCTDecode/.test(dictionary) && rawBytes[0] === 0xff && rawBytes[1] === 0xd8) { imageBytes = rawBytes; mime = 'image/jpeg'; }
    else if (/\/FlateDecode/.test(dictionary)) { imageBytes = await pdfFlateImageToPng(rawBytes, dictionary); if (imageBytes) mime = 'image/png'; }
    if (!imageBytes) continue;
    try {
      const text = await runDocumentOcr(ai, imageBytes, mime, 'Transcribe all readable text in this document page faithfully. Preserve names, dates and headings. Do not infer missing text. Return only the transcription.', 2400);
      if (text) results.push(text);
    } catch { /* Continue through other page images. */ }
  }
  return results.join('\n').slice(0, 50000);
}

export function extractLegacyDocText(bytes) {
  const chunks = [];
  let ascii = '';
  let wide = '';
  const flush = () => {
    if (ascii.length >= 4) chunks.push(ascii);
    if (wide.length >= 4) chunks.push(wide);
    ascii = ''; wide = '';
  };
  for (let i = 0; i < bytes.length; i++) {
    const value = bytes[i];
    if (value >= 32 && value <= 126) ascii += String.fromCharCode(value);
    else { if (ascii.length >= 4) chunks.push(ascii); ascii = ''; }
    if (i + 1 < bytes.length && value >= 32 && value <= 126 && bytes[i + 1] === 0) wide += String.fromCharCode(value);
    else if (wide.length) { if (wide.length >= 4) chunks.push(wide); wide = ''; }
  }
  flush();
  return [...new Set(chunks)].join(' ').replace(/\s+/g, ' ').slice(0, 50000);
}

async function extractDocxImageOcr(bytes, ai) {
  if (!ai?.run) return '';
  const entries = zipEntries(bytes).filter((entry) => /^word\/media\/[^/]+\.(jpe?g|png|webp)$/i.test(entry.name)).slice(0, 8);
  const results = [];
  for (const entry of entries) {
    const imageBytes = await inflateZipEntry(entry);
    if (!imageBytes || imageBytes.length < 100 || imageBytes.length > 5 * 1024 * 1024) continue;
    const ext = entry.name.toLowerCase().split('.').pop();
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    try {
      const text = await runDocumentOcr(ai, imageBytes, mime, 'Transcribe all readable text in this document image faithfully. Preserve names, dates and headings. Do not infer missing text. Return only the transcription.', 1800);
      if (text) results.push(text);
    } catch { /* Continue through remaining images. */ }
  }
  return results.join('\n').slice(0, 30000);
}

export function classifyDocumentText(text, fileName = '') {
  const value = String(text || '').toLowerCase();
  const name = String(fileName || '').toLowerCase();
  if (!value.trim()) return { classification: null, confidence: 'none', reason: 'No extractable text found; the document may be scanned or image-only.' };
  const signals = [
    ['CV', /\b(curriculum vitae|professional summary|work experience|employment history|career objective|personal profile|references available on request)\b/g, /\b(cv|resume|curriculum)\b/],
    ['QUALIFICATION', /\b(certificate|qualification|diploma|degree|transcript|statement of results|national senior certificate|matric certificate)\b/g, /\b(certificate|diploma|degree|results)\b/],
    ['REFERENCE', /\b(to whom it may concern|reference letter|letter of recommendation|employment reference)\b/g, /\b(reference|recommendation)\b/]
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
export async function saveJobResume(env, media, waId, fetchImpl = globalThis.fetch, vaultStore = null) {
  const ownerId = String(waId || '').trim();
  if (!ownerId || ownerId.length > 128) return { success: false, status: 'RESUME_OWNER_REQUIRED' };
  const store = env?.RESUMES_KV;
  if (!vaultStore?.put && !store?.put) return { success: false, status: 'RESUME_STORAGE_NOT_CONFIGURED' };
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
    if (!validFileSignature(bytes, extension)) {
      const oleSignature = [0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((v, i) => bytes[i] === v);
      if (extension === 'docx' && oleSignature) return { success: false, status: 'RESUME_PASSWORD_PROTECTED' };
      return { success: false, status: 'RESUME_FILE_INVALID' };
    }

    const contentType = extension === 'pdf' ? 'application/pdf'
      : extension === 'doc' ? 'application/msword'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    let key;
    if (vaultStore?.put) {
      const saved = await vaultStore.put(ownerId, {
        fileName, contentType, category: 'OTHER', bytes,
        description: 'Candidate CV uploaded through WhatsApp'
      });
      if (!saved?.ok || !saved.item?.itemId) {
        return { success: false, status: saved?.code || 'RESUME_VAULT_STORAGE_FAILED' };
      }
      key = 'mrai-vault:' + saved.item.itemId;
    } else {
      const ownerHash = await digestHex(ownerId);
      key = `job-resumes/${ownerHash}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      await store.put(key, btoa(binary), { expirationTtl: 60 * 60 * 24 * 90 });
    }
    let extractedText = '';
    let extractionMethod = 'none';
    if (extension === 'pdf') {
      extractedText = await extractPdfText(bytes);
      extractionMethod = extractedText ? 'pdf-text' : 'none';
      if (extractedText.length < 80) {
        const ocrText = await extractPdfImageOcr(bytes, env?.AI);
        if (ocrText) {
          extractedText = [extractedText, ocrText].filter(Boolean).join(' ').slice(0, 50000);
          extractionMethod = 'pdf-image-ocr';
        }
      }
    } else if (extension === 'docx') {
      extractedText = await extractDocxText(bytes);
      extractionMethod = extractedText ? 'docx-xml' : 'none';
      const imageText = await extractDocxImageOcr(bytes, env?.AI);
      if (imageText) {
        extractedText = [extractedText, imageText].filter(Boolean).join(' ').slice(0, 50000);
        extractionMethod = extractedText.length > imageText.length ? 'docx-xml+image-ocr' : 'docx-image-ocr';
      }
    } else if (extension === 'doc') {
      extractedText = extractLegacyDocText(bytes);
      extractionMethod = extractedText ? 'doc-text-scan' : 'none';
    }
    const suggestion = classifyDocumentText(extractedText, fileName);
    if (!extractedText) suggestion.reason = extension === 'pdf'
      ? 'No readable PDF text or supported embedded JPEG page image was found; this may be a scanned PDF.'
      : 'No reliable text could be extracted from this Word document.';

    return { success: true, key, fileName, contentType, size: bytes.length, extractedText, extractionMethod, ...suggestion };
  } catch {
    return { success: false, status: 'RESUME_STORAGE_FAILED' };
  }
}
