import test from 'node:test';
import assert from 'node:assert/strict';
import { saveJobResume } from '../src/employment/resumeStorage.js';

const pdf = new TextEncoder().encode('%PDF-1.7\nvalid test bytes');

test('stores a genuine PDF in private R2 under a non-identifying owner key', async () => {
  let saved;
  const env = { RESUMES_BUCKET: { put: async (key, bytes, options) => { saved = { key, bytes, options }; } } };
  const result = await saveJobResume(env, {
    url: 'https://api.greenapi.com/media/cv',
    fileName: 'My CV.pdf',
    mimeType: 'application/pdf'
  }, '+27820000000', async () => new Response(pdf, { status: 200 }));
  assert.equal(result.success, true);
  assert.match(result.key, /^job-resumes\/[a-f0-9]{64}\//);
  assert.equal(saved.options.httpMetadata.contentType, 'application/pdf');
  assert.equal(saved.options.customMetadata.originalFileName, 'My CV.pdf');
  assert.equal(saved.bytes.byteLength, pdf.byteLength);
  assert.equal(saved.key.includes('27820000000'), false);
});

test('rejects untrusted download hosts before fetching', async () => {
  let calls = 0;
  const result = await saveJobResume({ RESUMES_BUCKET: { put: async () => {} } }, {
    url: 'https://attacker.example/cv.pdf', fileName: 'cv.pdf'
  }, '27820000000', async () => { calls++; throw new Error('must not fetch'); });
  assert.equal(result.status, 'UNTRUSTED_MEDIA_URL');
  assert.equal(calls, 0);
});

test('rejects unsupported and disguised file formats', async () => {
  const env = { RESUMES_BUCKET: { put: async () => { throw new Error('must not store'); } } };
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
  const env = { RESUMES_BUCKET: { put: async () => { throw new Error('must not store'); } } };
  const result = await saveJobResume(env, {
    url: 'https://api.greenapi.com/cv', fileName: 'cv.pdf'
  }, '27820000000', async () => new Response(new Uint8Array(10 * 1024 * 1024 + 1)));
  assert.equal(result.status, 'RESUME_TOO_LARGE');
});
