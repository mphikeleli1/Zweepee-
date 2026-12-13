import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { saveJobResume, extractDocxText, extractLegacyDocText } from '../src/employment/resumeStorage.js';
import { extractCandidateProfileDraft, mergeConfirmedCvFields } from '../src/employment/cvProfileExtraction.js';
import { buildCv } from '../src/employment/cvBuilder.js';

function makeStoredZip(name, value) {
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode(name);
  const data = encoder.encode(value);
  const local = new Uint8Array(30 + nameBytes.length + data.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(8, 0, true);
  lv.setUint32(18, data.length, true);
  lv.setUint32(22, data.length, true);
  lv.setUint16(26, nameBytes.length, true);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);

  const central = new Uint8Array(46 + nameBytes.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(10, 0, true);
  cv.setUint32(20, data.length, true);
  cv.setUint32(24, data.length, true);
  cv.setUint16(28, nameBytes.length, true);
  central.set(nameBytes, 46);

  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length, true);
  const out = new Uint8Array(local.length + central.length + end.length);
  out.set(local, 0);
  out.set(central, local.length);
  out.set(end, local.length + central.length);
  return out;
}

test('extracts readable paragraphs from DOCX document.xml', async () => {
  const xml = '<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p><w:r><w:t>Curriculum Vitae</w:t></w:r></w:p><w:p><w:r><w:t>Work Experience</w:t></w:r></w:p></w:body></w:document>';
  const text = await extractDocxText(makeStoredZip('word/document.xml', xml));
  assert.match(text, /Curriculum Vitae/);
  assert.match(text, /Work Experience/);
});

test('extracts readable text runs from legacy DOC binary content', () => {
  const bytes = new TextEncoder().encode('random\\0Professional Summary\\0Work Experience\\0more');
  const text = extractLegacyDocText(bytes);
  assert.match(text, /Professional Summary/);
  assert.match(text, /Work Experience/);
});

test('OCRs embedded JPEG image streams in scanned PDFs when Workers AI is available', async () => {
  const imageBytes = new Uint8Array(256).fill(65); imageBytes[0] = 0xff; imageBytes[1] = 0xd8; imageBytes[254] = 0xff; imageBytes[255] = 0xd9;
  const prefix = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<< /Type /XObject /Subtype /Image /Filter /DCTDecode /Length 256 >>\nstream\n');
  const suffix = new TextEncoder().encode('\nendstream\nendobj\n%%EOF');
  const pdf = new Uint8Array(prefix.length + imageBytes.length + suffix.length);
  pdf.set(prefix); pdf.set(imageBytes, prefix.length); pdf.set(suffix, prefix.length + imageBytes.length);
  let calls = 0;
  const result = await saveJobResume({
    RESUMES_KV: { put: async () => {} },
    AI: { run: async (_model, input) => { calls++; assert.ok(input.image); return { response: 'Curriculum Vitae Professional Summary Work Experience Employment History' }; } }
  }, { url: 'https://api.greenapi.com/scan', fileName: 'scan.pdf' }, '27820000000',
  async () => new Response(pdf));
  assert.equal(result.success, true);
  assert.equal(calls, 1);
  assert.equal(result.extractionMethod, 'pdf-image-ocr');
  assert.equal(result.classification, 'CV');
});

test('extracts Word headers and footers as part of DOCX text', async () => {
  const xml = '<w:hdr xmlns:w="x"><w:p><w:r><w:t>Candidate Name</w:t></w:r></w:p></w:hdr>';
  const text = await extractDocxText(makeStoredZip('word/header1.xml', xml));
  assert.match(text, /Candidate Name/);
});

test('OCRs common Flate-compressed RGB scanned PDF images after converting them to PNG', async () => {
  const pixels = Uint8Array.from({ length: 40 * 40 * 3 }, (_, i) => (i * 73 + Math.floor(i / 7) * 19) & 255);
  const compressed = new Uint8Array(deflateSync(pixels));
  const prefix = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<< /Type /XObject /Subtype /Image /Filter /FlateDecode /Width 40 /Height 40 /ColorSpace /DeviceRGB /BitsPerComponent 8 /DecodeParms << /Predictor 1 >> /Length ' + compressed.length + ' >>\nstream\n');
  const suffix = new TextEncoder().encode('\nendstream\nendobj\n%%EOF');
  const pdf = new Uint8Array(prefix.length + compressed.length + suffix.length);
  pdf.set(prefix); pdf.set(compressed, prefix.length); pdf.set(suffix, prefix.length + compressed.length);
  let calls = 0;
  const result = await saveJobResume({
    RESUMES_KV: { put: async () => {} },
    AI: { run: async (_model, input) => {
      calls++;
      assert.match(input.image, /^data:image\/png;base64,/);
      return { response: 'Curriculum Vitae Professional Summary Work Experience Employment History' };
    } }
  }, { url: 'https://api.greenapi.com/scan', fileName: 'scan.pdf' }, '27820000000',
  async () => new Response(pdf));
  assert.equal(result.success, true);
  assert.equal(calls, 1);
  assert.equal(result.extractionMethod, 'pdf-image-ocr');
  assert.equal(result.classification, 'CV');
});


test('confirmed CV extraction maps only available fields and preserves candidate-entered details', () => {
  const draft = extractCandidateProfileDraft([
    'Candidate Name', 'candidate@example.com', 'Professional Summary', 'Retail operations supervisor.',
    'Work Experience', 'Store Supervisor at Example Retail, 2020 to 2025.',
    'Education', 'BCom, currently studying, University of Johannesburg.',
    'Skills', 'Stock control, staff supervision.',
    'Languages', 'English, isiZulu.'
  ].join('\n'));
  const profile = mergeConfirmedCvFields({
    targetRole: 'Store Manager',
    highestEducation: 'Matric',
    experienceAndSkills: 'Candidate-entered retail experience.'
  }, draft.fields, {
    objectKey: 'job-resumes/private/cv.pdf',
    fileName: 'candidate-cv.pdf',
    contentType: 'application/pdf',
    receivedAt: 123
  });
  assert.equal(profile.targetRole, 'Store Manager');
  assert.equal(profile.highestEducation, 'Matric');
  assert.equal(profile.experienceAndSkills, 'Candidate-entered retail experience.');
  assert.equal(profile.email, 'candidate@example.com');
  assert.equal(profile.professionalProfile, 'Retail operations supervisor.');
  assert.equal(profile.languages, 'English, isiZulu.');
  assert.equal(profile.resumeObjectKey, 'job-resumes/private/cv.pdf');
  assert.equal(profile.resumeFileName, 'candidate-cv.pdf');
});

test('CV-only confirmation attaches the original without importing extracted content', () => {
  const profile = mergeConfirmedCvFields({ targetRole: 'Cashier' }, {}, {
    objectKey: 'job-resumes/private/original.pdf',
    fileName: 'original.pdf',
    contentType: 'application/pdf',
    receivedAt: 456
  });
  assert.equal(profile.targetRole, 'Cashier');
  assert.equal(profile.email, undefined);
  assert.equal(profile.experienceAndSkills, undefined);
  assert.equal(profile.resumeObjectKey, 'job-resumes/private/original.pdf');
});


test('confirmed extracted skills appear under the CV skills heading, not as work history', () => {
  const cv = buildCv({
    name: 'Candidate Example',
    phone: '27820000000',
    jobProfile: {
      targetRole: 'Store Manager',
      experienceAndSkills: 'Retail supervisor with stock-control experience.',
      skills: 'Excel, payroll, inventory management'
    }
  });
  assert.match(cv, /KEY SKILLS/);
  assert.match(cv, /- Excel/);
  assert.match(cv, /- payroll/);
  assert.match(cv, /RELEVANT EXPERIENCE/);
  assert.doesNotMatch(cv, /RELEVANT EXPERIENCE\\nSkills:/);
});
