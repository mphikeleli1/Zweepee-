import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMrAIWelcome, brandWhatsAppText } from '../src/whatsapp/branding.js';

test('mrAI welcome uses the approved brand name and tagline', () => {
  const welcome = renderMrAIWelcome();
  assert.match(welcome, /\*mrAI™\*/);
  assert.match(welcome, /Ask • Get It • Done/);
  assert.match(welcome, /Your personal AI assistant on WhatsApp/);
  assert.match(welcome, /First, what should I call you\?/);
});

test('mrAI signature is appended once and remains subtle', () => {
  assert.equal(brandWhatsAppText('Hello'), 'Hello\n\n— mrAI™');
  assert.equal(brandWhatsAppText('Hello\n\n— mrAI™'), 'Hello\n\n— mrAI™');
  assert.equal(brandWhatsAppText(''), '');
});
