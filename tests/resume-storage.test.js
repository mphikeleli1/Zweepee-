import test from 'node:test';
import assert from 'node:assert/strict';
import { saveJobResume, extractDocxText, extractPdfText } from '../src/employment/resumeStorage.js';
import { deflateRawSync, deflateSync } from 'node:zlib';

const pdf = new TextEncoder().encode('%PDF-1.7\nvalid test bytes');

test('stores a genuine PDF in private KV under a non-identifying owner key', async () => {
  let saved;
  const env = { RESUMES_KV: { put: async (key, value, options) => { saved = { key, value, options }; } } };
  const result = await saveJobResume(env, {
    url: 'https://api.greenapi.com/media/cv',
    fileName: 'My CV.pdf',
    mimeType: 'application/pdf'
  }, '+27820000000', async () => new Response(pdf, { status: 200 }));
  assert.equal(result.success, true);
  assert.match(result.key, /^job-resumes\/[a-f0-9]{64}\//);
  assert.equal(saved.options.expirationTtl, 60 * 60 * 24 * 90);
  assert.equal(atob(saved.value).length, pdf.byteLength);
  assert.equal(saved.key.includes('27820000000'), false);
});

test('rejects untrusted download hosts before fetching', async () => {
  let calls = 0;
  const result = await saveJobResume({ RESUMES_KV: { put: async () => {} } }, {
    url: 'https://attacker.example/cv.pdf', fileName: 'cv.pdf'
  }, '27820000000', async () => { calls++; throw new Error('must not fetch'); });
  assert.equal(result.status, 'UNTRUSTED_MEDIA_URL');
  assert.equal(calls, 0);
});

test('rejects unsupported and disguised file formats', async () => {
  const env = { RESUMES_KV: { put: async () => { throw new Error('must not store'); } } };
  const unsupported = await saveJobResume(env, {
    url: 'https://api.greenapi.com/cv', fileName: 'cv.exe'
  }, '27820000000', async () => new Response(pdf));
  assert.equal(unsupported.status, 'UNSUPPORTED_RESUME_FORMAT');
  const disguised = await saveJobResume(env, {
    url: 'https://api.greenapi.com/cv', fileName: 'cv.pdf'
  }, '27820000000', async () => new Response(new TextEncoder().encode('not a pdf')));
  assert.equal(disguised.status, 'RESUME_FILE_INVALID');
});

test('rejects files larger than 10 MB', async () => {
  const env = { RESUMES_KV: { put: async () => { throw new Error('must not store'); } } };
  const result = await saveJobResume(env, {
    url: 'https://api.greenapi.com/cv', fileName: 'cv.pdf'
  }, '27820000000', async () => new Response(new Uint8Array(10 * 1024 * 1024 + 1)));
  assert.equal(result.status, 'RESUME_TOO_LARGE');
});

function makeZipWithDocumentXml(xml) {
  const name = Buffer.from('word/document.xml');
  const data = Buffer.from(xml);
  const compressed = deflateRawSync(data);
  const local = Buffer.alloc(30 + name.length + compressed.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  name.copy(local, 30);
  compressed.copy(local, 30 + name.length);
  const central = Buffer.alloc(46 + name.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  name.copy(central, 46);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(local.length, 16);
  return new Uint8Array(Buffer.concat([local, central, end]));
}

test('DOCX extraction stops at a strict decompressed-size limit', async () => {
  const bomb = makeZipWithDocumentXml('<w:document>' + 'A'.repeat(8 * 1024 * 1024) + '</w:document>');
  const text = await extractDocxText(bomb);
  assert.equal(text, '');
});

test('rejects credentialed and nonstandard-port Green-API media URLs', async () => {
  const env = { RESUMES_KV: { put: async () => { throw new Error('must not store'); } } };
  const credentialed = new URL('https://api.greenapi.com/cv');
  credentialed.username = 'user';
  credentialed.password = 'pass';
  for (const url of [credentialed.toString(), 'https://api.greenapi.com:8443/cv']) {
    let calls = 0;
    const result = await saveJobResume(env, { url, fileName: 'cv.pdf' }, '27820000000', async () => {
      calls++;
      return new Response(pdf);
    });
    assert.equal(result.status, 'UNTRUSTED_MEDIA_URL');
    assert.equal(calls, 0);
  }
});

test('PDF extraction stops when a compressed stream expands beyond its limit', async () => {
  const expanded = Buffer.from('A'.repeat(8 * 1024 * 1024));
  const compressed = deflateSync(expanded);
  const pdfBytes = Buffer.concat([
    Buffer.from(['%PDF-1.7', '<< /Filter /FlateDecode >>', 'stream', ''].join(String.fromCharCode(10))),
    compressed,
    Buffer.from([String.fromCharCode(10), 'endstream', ''].join(String.fromCharCode(10)))
  ]);
  assert.equal(await extractPdfText(new Uint8Array(pdfBytes)), '');
});

test('refuses to store a CV without a valid owner identity', async () => {
  let fetches = 0;
  let writes = 0;
  const env = { RESUMES_KV: { put: async () => { writes++; } } };
  const result = await saveJobResume(env, {
    url: 'https://api.greenapi.com/cv', fileName: 'cv.pdf'
  }, '', async () => { fetches++; return new Response(pdf); });
  assert.equal(result.status, 'RESUME_OWNER_REQUIRED');
  assert.equal(fetches, 0);
  assert.equal(writes, 0);
});
