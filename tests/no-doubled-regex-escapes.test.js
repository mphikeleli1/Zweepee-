import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const cases = [
  ['src/whatsapp/sessionEngine.js', [
    String.raw`/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/`,
    String.raw`/[\\s\\u00a0]+/g`,
    String.raw`/^\\d{1,2}$/`,
    String.raw`/^for\\s+/i`,
    String.raw`(?:gmail|email|inbox)\\s*`,
    String.raw`/^(?:update|change|correct)\\\\b/i`
  ]],
  ['src/whatsapp/aiReply.js', [
    String.raw`/\\b(lunch|lunchtime)\\b/`,
    String.raw`/\\b(dinner|supper|tonight)\\b/`,
    String.raw`/\\b(breakfast)\\b/`
  ]],
  ['src/employment/journeyEngine.js', [
    String.raw`/\\b(MR-[A-Z0-9-]+)\\b/i`
  ]],
  ['src/commerce/cloudflareBrowserRun.js', [
    String.raw`/click\\s*`,
    String.raw`split(/\\s+/`
  ]]
];

test('known production regexes use real regex escapes, not literal backslashes', async () => {
  for (const [path, forbidden] of cases) {
    const source = await readFile(new URL('../' + path, import.meta.url), 'utf8');
    for (const pattern of forbidden) {
      assert.equal(source.includes(pattern), false, path + ' still contains broken pattern ' + pattern);
    }
  }
});
