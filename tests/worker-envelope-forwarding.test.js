import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('WhatsApp wrapper forwards the message ID with the interpretation envelope', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(
    source,
    /sessionEngine\.handleIncomingMessage = async \(id, text, btn, loc, envelope, expectedMessageId\)/
  );
  assert.match(
    source,
    /innerHandle\(id, incoming, btn, loc, envelope, expectedMessageId\)/
  );
});

test('retired phrase-triggered escrow release is not reachable from WhatsApp session routing', async () => {
  const source = await readFile(new URL('../src/whatsapp/sessionEngine.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /buyerReleaseEscrowEarly\s*\(/);
});
