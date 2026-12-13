import test from 'node:test';
import assert from 'node:assert/strict';
import { renderCvDocx } from '../src/employment/cvDocx.js';

test('Word renderer creates a valid OOXML ZIP package with editable CV content', () => {
  const bytes = renderCvDocx('B Candidate\nStore Supervisor\nCONTACT DETAILS\nPhone: 0820000000\nPROFESSIONAL REFERENCES\nAvailable on request');
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4B);
  const raw = new TextDecoder().decode(bytes);
  assert.ok(raw.includes('[Content_Types].xml'));
  assert.ok(raw.includes('word/document.xml'));
  assert.ok(raw.includes('B Candidate'));
  assert.ok(raw.includes('PROFESSIONAL REFERENCES'));
  assert.ok(raw.includes('Available on request'));
  assert.ok(raw.includes('Heading1'));
});

test('Word renderer rejects empty CV content', () => {
  assert.throws(() => renderCvDocx(' '), /CV text is required/);
});
