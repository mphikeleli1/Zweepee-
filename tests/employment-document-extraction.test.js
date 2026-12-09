import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPdfText, classifyDocumentText } from '../src/employment/resumeStorage.js';

test('extracts readable text from a simple PDF text stream', async () => {
  const pdf = '%PDF-1.4\n1 0 obj\n<< /Length 48 >>\nstream\nBT (Curriculum Vitae Work Experience) Tj ET\nendstream\nendobj\n%%EOF';
  const text = await extractPdfText(new TextEncoder().encode(pdf));
  assert.match(text, /Curriculum Vitae/);
  assert.match(text, /Work Experience/);
});

test('classifies a CV from extracted text and requests confirmation', () => {
  const result = classifyDocumentText('Curriculum Vitae Professional Summary Work Experience Employment History', 'document.pdf');
  assert.equal(result.classification, 'CV');
  assert.ok(['medium', 'high'].includes(result.confidence));
  assert.match(result.reason, /confirmation/);
});

test('does not guess a document type when text is ambiguous or absent', () => {
  assert.equal(classifyDocumentText('', 'scan.pdf').classification, null);
  assert.equal(classifyDocumentText('Hello world', 'file.pdf').classification, null);
});
