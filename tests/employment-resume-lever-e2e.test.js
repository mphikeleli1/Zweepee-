import test from 'node:test';
import assert from 'node:assert/strict';
import { saveJobResume } from '../src/employment/resumeStorage.js';
import { LeverApplicationAdapter } from '../src/employment/leverApplicationAdapter.js';

test('WhatsApp CV download -> private KV -> Lever file upload -> confirmed application receipt', async () => {
  const values = new Map();
  const kv = {
    put: async (key, value, options) => { values.set(key, { value, options }); },
    get: async (key) => values.get(key)?.value || null
  };
  const pdfBytes = new TextEncoder().encode('%PDF-1.7\nmrAI end-to-end CV fixture');
  const saved = await saveJobResume(
    { RESUMES_KV: kv },
    { url: 'https://api.greenapi.com/media/candidate-cv', fileName: 'candidate-cv.pdf', mimeType: 'application/pdf' },
    '+27820001111',
    async () => new Response(pdfBytes, { status: 200 })
  );

  assert.equal(saved.success, true);
  assert.equal(values.has(saved.key), true);
  assert.equal(values.get(saved.key).options.expirationTtl, 90 * 24 * 60 * 60);

  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (options.method === 'GET') {
      return new Response(JSON.stringify({
        data: {
          personalInformation: [
            { name: 'fullName', required: true },
            { name: 'email', required: true },
            { name: 'phone', required: false }
          ],
          customQuestions: [{
            id: 'candidate-documents',
            fields: [{ id: 'resume', text: 'Please upload your CV', type: 'file-upload', required: true }]
          }],
          urls: []
        }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.endsWith('/uploads')) {
      const file = options.body.get('file');
      assert.equal(file.name, 'candidate-cv.pdf');
      assert.deepEqual(new Uint8Array(await file.arrayBuffer()), pdfBytes);
      return new Response(JSON.stringify({
        data: { uri: 'https://api.lever.co/v1/uploads/candidate-cv.pdf' }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    const payload = JSON.parse(options.body);
    assert.equal(payload.customQuestions[0].fields[0].value, 'https://api.lever.co/v1/uploads/candidate-cv.pdf');
    return new Response(JSON.stringify({ data: { applicationId: 'lever-application-123' } }), {
      status: 201, headers: { 'Content-Type': 'application/json' }
    });
  };

  const adapter = new LeverApplicationAdapter({
    LEVER_API_KEY: 'employer-issued-test-key',
    RESUMES_KV: kv
  }, fetchImpl);
  const approved = await adapter.prepareApprovalSnapshot({
    vacancy: {
      raw_json: JSON.stringify({
        lever: {
          provider: 'LEVER',
          postingId: 'posting-123',
          jobUrl: 'https://jobs.lever.co/example/posting-123'
        }
      })
    },
    candidate: {
      fullName: 'Test Candidate',
      phone: '+27820001111',
      profile: {
        email: 'candidate@example.com',
        resumeObjectKey: saved.key,
        resumeFileName: saved.fileName,
        resumeContentType: saved.contentType
      }
    }
  });
  assert.equal(approved.success, true);
  const result = await adapter.submitApplication({
    vacancy: {
      raw_json: JSON.stringify({
        lever: {
          provider: 'LEVER',
          postingId: 'posting-123',
          jobUrl: 'https://jobs.lever.co/example/posting-123'
        }
      })
    },
    candidate: approved.candidate
  });

  assert.equal(result.success, true);
  assert.equal(result.submitted, true);
  assert.equal(result.reference, 'lever-application-123');
  assert.deepEqual(calls.map((call) => new URL(call.url).pathname), [
    '/v1/postings/posting-123/apply',
    '/v1/postings/posting-123/apply',
    '/v1/uploads',
    '/v1/postings/posting-123/apply'
  ]);
  assert.equal(values.has(saved.key), true, 'private source CV remains available after application');
});
