import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCandidateProfileDraft } from '../src/employment/cvProfileExtraction.js';

test('extracts clearly labelled CV sections and contact fields as unverified suggestions', () => {
  const result = extractCandidateProfileDraft(`AMINA DLAMINI
amina@example.com
+27 82 123 4567
PROFESSIONAL SUMMARY
Operations professional with logistics experience.
WORK EXPERIENCE
Operations Manager — ABC Logistics
Managed warehouse operations.
EDUCATION
BCom, University of Johannesburg, 2019
SKILLS
Logistics, budgeting, team leadership`);
  assert.equal(result.fields.email, 'amina@example.com');
  assert.equal(result.fields.phone, '+27821234567');
  assert.match(result.fields.experience, /Operations Manager/);
  assert.match(result.fields.education, /BCom/);
  assert.match(result.fields.skills, /Logistics/);
  assert.equal(result.fields.suggestedName, 'AMINA DLAMINI');
  assert.match(result.instruction, /Confirm their accuracy/);
});

test('does not invent missing CV sections', () => {
  const result = extractCandidateProfileDraft('A person\nNo headings or structured details here.');
  assert.equal(result.fields.experience, undefined);
  assert.equal(result.fields.education, undefined);
  assert.ok(result.warnings.length >= 2);
});

test('recovers CV sections when PDF or DOCX extraction flattened paragraph breaks', () => {
  const result = extractCandidateProfileDraft('AMINA DLAMINI Curriculum Vitae amina@example.com Professional Summary Operations leader with logistics experience Work Experience Operations Manager at ABC Logistics managed warehouse operations Education BCom Supply Chain Management Skills SAP ERP procurement');
  assert.equal(result.fields.email, 'amina@example.com');
  assert.match(result.fields.summary, /Operations leader/);
  assert.match(result.fields.experience, /Operations Manager/);
  assert.match(result.fields.education, /BCom/);
  assert.match(result.fields.skills, /SAP ERP/);
});
