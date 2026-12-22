import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerCoreBridge } from '../src/core/transport/workerCoreBridgeFactory.js';

function db() {
  return {
    prepare() {
      return { bind() { return { async first() { return null; }, async run() { return { meta: { changes: 0 } }; } }; } };
    },
    async batch() { return []; }
  };
}

test('Worker Core bridge requires a separately provisioned CORE_DB', () => {
  assert.throws(() => createWorkerCoreBridge({
    env: { DB: db(), AI: { async run() { return { response: '{}' }; } } },
    senderLock: { stub: { async fetch() { return new Response('{}'); } }, token: 'lock-token', fence: 1 }
  }), /CORE_DB/);
});

test('Worker Core bridge requires a current sender lock and existing Worker D1 event ledger', () => {
  const env = {
    DB: db(),
    CORE_DB: db(),
    AI: { async run() { return { response: '{}' }; } }
  };
  assert.throws(() => createWorkerCoreBridge({ env }), /sender lock/);
  const bridge = createWorkerCoreBridge({
    env,
    senderLock: { stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } }, token: 'lock-token-1234567890', fence: 7 }
  });
  assert.equal(typeof bridge.handle, 'function');
  assert.equal(typeof bridge.runtime.coordinateInboundEnvelope, 'function');
});

test('Worker Core bridge refuses to enter Core without the Worker event claim token', async () => {
  const bridge = createWorkerCoreBridge({
    env: {
      DB: db(),
      CORE_DB: db(),
      AI: { async run() { return { response: '{}' }; } }
    },
    senderLock: { stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } }, token: 'lock-token-1234567890', fence: 7 }
  });
  const result = await bridge.handle({
    provider: 'GREEN_API',
    eventId: 'provider-message-1',
    actorId: 'actor-1',
    messageText: 'Find me a job'
  });
  assert.deepEqual(result, { ok: false, code: 'WORKER_INBOUND_CLAIM_REQUIRED', retrySafe: true });
});
