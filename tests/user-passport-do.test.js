import test from 'node:test';
import assert from 'node:assert/strict';
import { UserPassportDO } from '../src/agents/personalAgent.js';

const secret = 'passport-encryption-test-key-at-least-32-characters';

function makeState(initial = null) {
  let saved = initial;
  return {
    id: { toString: () => 'test-passport-actor' },
    storage: {
      async get() { return saved; },
      async put(_key, value) { saved = value; }
    },
    read() { return saved; }
  };
}

test('passport Durable Object rejects oversized streamed writes without storing them', async () => {
  const state = makeState({ name: 'Existing' });
  const durable = new UserPassportDO(state, {});
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"bio":"' + 'x'.repeat(9000) + '","padding":"'));
      controller.enqueue(new TextEncoder().encode('y'.repeat(9000) + '"}'));
    }
  });
  const response = await durable.fetch(new Request('https://mrai.test/passport', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: stream, duplex: 'half'
  }));
  assert.equal(response.status, 413);
  assert.deepEqual(state.read(), { name: 'Existing' });
});

test('passport writes encrypted storage and reads it back for the same Durable Object identity', async () => {
  const state = makeState();
  const env = { LEGACY_STATE_ENCRYPTION_KEY: secret };
  const durable = new UserPassportDO(state, env);
  const write = await durable.fetch(new Request('https://mrai.test/passport', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Private Candidate' })
  }));
  assert.equal(write.status, 200);
  assert.equal(typeof state.read(), 'string');
  assert.match(state.read(), /^enc:v1:/);
  assert.equal(state.read().includes('Private Candidate'), false);
  const read = await durable.fetch(new Request('https://mrai.test/passport'));
  const restored = await read.json();
  assert.equal(restored.name, 'Private Candidate');
  assert.equal(Number.isFinite(restored.updatedAt), true);
});

test('passport strict mode refuses legacy plaintext records and keyless writes', async () => {
  const state = makeState({ name: 'Legacy' });
  const durable = new UserPassportDO(state, { LEGACY_STATE_ENCRYPTION_REQUIRED: 'true' });
  const read = await durable.fetch(new Request('https://mrai.test/passport'));
  assert.equal(read.status, 503);
  const write = await durable.fetch(new Request('https://mrai.test/passport', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'New' })
  }));
  assert.equal(write.status, 503);
  assert.deepEqual(state.read(), { name: 'Legacy' });
});

test('passport Durable Object rejects unsupported methods', async () => {
  const durable = new UserPassportDO(makeState(), {});
  const response = await durable.fetch(new Request('https://mrai.test/passport', { method: 'DELETE' }));
  assert.equal(response.status, 405);
});

test('passport read opportunistically migrates legacy plaintext when the key is configured', async () => {
  const state = makeState({ name: 'Legacy Candidate' });
  const durable = new UserPassportDO(state, { LEGACY_STATE_ENCRYPTION_KEY: secret });
  const read = await durable.fetch(new Request('https://mrai.test/passport'));
  assert.equal((await read.json()).name, 'Legacy Candidate');
  assert.equal(typeof state.read(), 'string');
  assert.match(state.read(), /^enc:v1:/);
  assert.equal(state.read().includes('Legacy Candidate'), false);
});
