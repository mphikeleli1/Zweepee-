import test from 'node:test';
import assert from 'node:assert/strict';
import { UserPassportDO } from '../src/agents/personalAgent.js';

function makeState(initial = null) {
  let saved = initial;
  return {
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

test('passport Durable Object rejects unsupported methods', async () => {
  const durable = new UserPassportDO(makeState(), {});
  const response = await durable.fetch(new Request('https://mrai.test/passport', { method: 'DELETE' }));
  assert.equal(response.status, 405);
});
