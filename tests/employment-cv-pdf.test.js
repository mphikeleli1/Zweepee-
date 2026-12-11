import test from 'node:test';
import assert from 'node:assert/strict';
import { renderCvPdf } from '../src/employment/cvPdf.js';
import { isCvDeliveryCommand, isCvRejectionCommand, getCvStorage } from '../src/employment/cvBuilder.js';

test('CV renderer creates a valid PDF document with candidate text', () => {
  const pdf = renderCvPdf('CURRICULUM VITAE\nName: Thabo\nEducation: Matric 2022');
  const text = new TextDecoder().decode(pdf);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('(Name: Thabo) Tj'));
  assert.ok(text.includes('(Education: Matric 2022) Tj'));
  assert.ok(text.includes('startxref'));
  assert.ok(text.endsWith('%%EOF'));
});

test('CV renderer safely escapes PDF special characters and paginates long CVs', () => {
  const pdf = renderCvPdf('Name: Thabo (Candidate)\n' + Array.from({ length: 110 }, (_, i) => `Experience line ${i + 1}`).join('\n'));
  const text = new TextDecoder().decode(pdf);
  assert.ok(text.includes('Name: Thabo \\(Candidate\\)'));
  assert.ok(text.includes('/Count 3'));
  assert.ok(!text.includes('undefined'));
});

test('CV renderer rejects empty content', () => {
  assert.throws(() => renderCvPdf('  '), /CV text is required/);
});

test('CV delivery command recognises explicit requests without matching unrelated messages', () => {
  for (const command of ['send my CV', 'send CV', 'generate my CV', 'resend my CV', 'show my CV', 'download my CV', 'my CV']) {
    assert.equal(isCvDeliveryCommand(command), true, command);
  }
  for (const message of ['find jobs', 'CV approved', 'change my CV', 'send my resume']) {
    assert.equal(isCvDeliveryCommand(message), false, message);
  }
});

test('CV rejection recognises short replies and explicit CV rejection without matching unrelated messages', () => {
  for (const message of ['Not approved', 'not approve', 'CV not approved', 'CV NOT APPROVED', 'do not approve', "don't approve"]) {
    assert.equal(isCvRejectionCommand(message), true, message);
  }
  for (const message of ['approved', 'no', 'find jobs', 'change my CV', 'not available']) {
    assert.equal(isCvRejectionCommand(message), false, message);
  }
});

test('CV storage uses the dedicated resume namespace or configured user KV fallback', () => {
  const dedicated = { put() {} };
  const users = { put() {} };
  assert.equal(getCvStorage({ RESUMES_KV: dedicated, USERS_KV: users }), dedicated);
  assert.equal(getCvStorage({ USERS_KV: users }), users);
  assert.equal(getCvStorage({}), null);
});
