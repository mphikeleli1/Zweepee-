import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkerCoreBridge } from '../src/core/transport/workerCoreBridgeFactory.js';
import { validateInterpretationEnvelope } from '../src/core/interpretation/validator.js';

function db({ actorId = '27820000000', identityVerified = 1 } = {}) {
  return {
    prepare(sql) {
      return { bind() { return { async first() {
        if (sql.includes('SELECT actor_id, identity_verified')) return { actor_id: actorId, identity_verified: identityVerified, received_at: 1700000000000 };
        return null;
      }, async run() { return { meta: { changes: 0 } }; } }; } };
    },
    async batch() { return []; }
  };
}

test('Worker Core bridge requires a separately provisioned CORE_DB', () => {
  assert.throws(() => createWorkerCoreBridge({
    env: { DB: db(), AI: { async run() { return { response: '{}' }; } } },
    senderPhoneNumber: '27820000000',
    senderLock: { stub: { async fetch() { return new Response('{}'); } }, token: 'lock-token', fence: 1, phoneNumber: '27820000000' }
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
    senderPhoneNumber: '27820000000',
    senderLock: { stub: { async fetch() { return new Response(JSON.stringify({ fence: 7, phoneNumber: '27820000000' })); } }, token: 'lock-token-1234567890', fence: 7, phoneNumber: '27820000000' }
  });
  assert.equal(typeof bridge.handle, 'function');
  assert.equal(typeof bridge.runtime.coordinateInboundEnvelope, 'function');
  assert.equal(typeof bridge.legacyHandover.prepare, 'function');
  assert.equal(typeof bridge.legacyHandover.commitCore, 'function');
  assert.equal(typeof bridge.legacyHandover.finalize, 'function');
  assert.equal(typeof bridge.legacyHandover.recover, 'function');
  assert.equal(typeof bridge.legacyHandover.listRecoverable, 'function');
  assert.equal(typeof bridge.legacyHandover.recoverPending, 'function');
});

test('Worker Core bridge refuses to enter Core without the Worker event claim token', async () => {
  const bridge = createWorkerCoreBridge({
    env: {
      DB: db(),
      CORE_DB: db(),
      AI: { async run() { return { response: '{}' }; } }
    },
    senderPhoneNumber: '27820000000',
    senderLock: { stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } }, token: 'lock-token-1234567890', fence: 7, phoneNumber: '27820000000' }
  });
  const result = await bridge.handle({
    provider: 'GREEN_API',
    eventId: 'provider-message-1',
    actorId: 'actor-1',
    messageText: 'Find me a job'
  });
  assert.deepEqual(result, { ok: false, code: 'WORKER_INBOUND_CLAIM_REQUIRED', retrySafe: true });
});


test('Worker Core bridge derives actor identity from the verified claimed webhook, not caller actorId', async () => {
  const bridge = createWorkerCoreBridge({
    env: {
      DB: db(), CORE_DB: db(),
      AI: { async run() { return { response: '{}' }; } }
    },
    senderPhoneNumber: '27820000000',
    senderLock: { stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } }, token: 'lock-token-1234567890', fence: 7, phoneNumber: '27820000000' }
  });
  const identity = await bridge.resolveActor({
    provider: 'GREEN_API', eventId: 'event-verified-1',
    workerClaimToken: 'worker_claim_token_123456',
    senderAddress: '27820000000@c.us', now: 1700000000000
  });
  assert.equal(identity.ok, true);
  assert.equal(identity.actorId, '27820000000');
  assert.equal(identity.canonicalPhoneActor, true);
  assert.equal(identity.receivedAt, 1700000000000);
});

test('Worker Core bridge rejects an unverified sender identity', async () => {
  const bridge = createWorkerCoreBridge({
    env: {
      DB: db({ identityVerified: 0 }), CORE_DB: db(),
      AI: { async run() { return { response: '{}' }; } }
    },
    senderPhoneNumber: '27820000000',
    senderLock: { stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } }, token: 'lock-token-1234567890', fence: 7, phoneNumber: '27820000000' }
  });
  const identity = await bridge.resolveActor({
    provider: 'META_WEBHOOK', eventId: 'event-unverified-1',
    workerClaimToken: 'worker_claim_token_123456',
    senderAddress: '27820000000', now: 1700000000000
  });
  assert.equal(identity.code, 'WHATSAPP_INBOUND_IDENTITY_NOT_VERIFIED');
});


test('Worker Core bridge rejects a sender address outside the locked sender identity', async () => {
  let databaseReads = 0;
  const trackedDb = {
    prepare() {
      databaseReads += 1;
      return { bind() { return { async first() { return null; } }; } };
    },
    async batch() { return []; }
  };
  const bridge = createWorkerCoreBridge({
    env: { DB: trackedDb, CORE_DB: db(), AI: { async run() { return { response: '{}' }; } } },
    senderPhoneNumber: '27820000000',
    senderLock: { stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } }, token: 'lock-token-1234567890', fence: 7, phoneNumber: '27820000000' }
  });
  const result = await bridge.resolveActor({
    provider: 'GREEN_API', eventId: 'other-sender-event',
    workerClaimToken: 'worker_claim_token_123456',
    senderAddress: '27821111111@c.us', now: 1700000000000
  });
  assert.equal(result.code, 'WHATSAPP_SENDER_LOCK_IDENTITY_MISMATCH');
  assert.equal(databaseReads, 0);
});


test('Worker Core bridge refuses a phone identity that differs from the sender lock owner', () => {
  assert.throws(() => createWorkerCoreBridge({
    env: { DB: db(), CORE_DB: db(), AI: { async run() { return { response: '{}' }; } } },
    senderPhoneNumber: '27821111111',
    senderLock: {
      stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } },
      token: 'lock-token-1234567890', fence: 7, phoneNumber: '27820000000'
    }
  }), /authenticated normalized sender phone number/);
});


test('front-door handoff rejects missing or mismatched interpretation before touching Core', async () => {
  let databaseReads = 0;
  const trackedDb = {
    prepare() {
      databaseReads += 1;
      return { bind() { return { async first() { return null; } }; } };
    },
    async batch() { return []; }
  };
  const bridge = createWorkerCoreBridge({
    env: { DB: trackedDb, CORE_DB: db(), AI: { async run() { return { response: '{}' }; } } },
    senderPhoneNumber: '27820000000',
    senderLock: {
      stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } },
      token: 'lock-token-1234567890', fence: 7, phoneNumber: '27820000000'
    }
  });
  const missing = await bridge.handleFrontDoor({
    messageText: 'Find me a job',
    frontDoorInterpretation: { ok: false, reason: 'INTERPRETATION_FAILED' },
    provider: 'GREEN_API', eventId: 'front-door-event-1',
    workerClaimToken: 'worker_claim_token_123456',
    senderAddress: '27820000000@c.us'
  });
  assert.equal(missing.code, 'CORE_FRONT_DOOR_INTERPRETATION_MISSING_OR_MISMATCHED');
  const brandedForOtherText = validateInterpretationEnvelope({
    schemaVersion: '2.0',
    interpretationId: 'interpretation-other-text',
    language: 'en',
    meta_request: 'NONE',
    tasks: [],
    journey: { disposition: 'NONE' }
  }, 'Find me a flight');
  assert.equal(brandedForOtherText.ok, true);
  const mismatched = await bridge.handleFrontDoor({
    messageText: 'Find me a job',
    frontDoorInterpretation: { ok: true, coreEnvelope: brandedForOtherText.value },
    provider: 'GREEN_API', eventId: 'front-door-event-2',
    workerClaimToken: 'worker_claim_token_123456',
    senderAddress: '27820000000@c.us'
  });
  assert.equal(mismatched.code, 'CORE_FRONT_DOOR_INTERPRETATION_MISSING_OR_MISMATCHED');
  const exactTextEnvelope = validateInterpretationEnvelope({
    schemaVersion: '2.0',
    interpretationId: 'interpretation-exact-text',
    language: 'en',
    meta_request: 'NONE',
    tasks: [],
    journey: { disposition: 'NONE' }
  }, 'Find me a job');
  assert.equal(exactTextEnvelope.ok, true);
  const exact = await bridge.handleFrontDoor({
    messageText: 'Find me a job',
    frontDoorInterpretation: { ok: true, coreEnvelope: exactTextEnvelope.value },
    provider: 'GREEN_API', eventId: 'front-door-event-3',
    senderAddress: '27820000000@c.us'
  });
  assert.equal(exact.code, 'WORKER_INBOUND_CLAIM_REQUIRED');
  assert.equal(databaseReads, 0);
});


test('Core preview-only mode cannot be constructed without all preview safety flags', () => {
  assert.throws(() => createWorkerCoreBridge({
    env: { DB: db(), CORE_DB: db(), AI: { async run() { return { response: '{}' }; } } },
    senderPhoneNumber: '27820000000',
    senderLock: {
      stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } },
      token: 'lock-token-1234567890', fence: 7, phoneNumber: '27820000000'
    },
    previewOnly: true
  }), /preview safety environment guards/);
});

test('prepared Core task approval is resolved from D1 and delivered as a Green-API button', async () => {
  const actorId = '27820000000';
  const taskId = 'task-approval-1';
  const approvalId = 'approval_1234567890123456';
  const task = {
    schemaVersion: 1, taskId, actorId, interpretationId: 'interpretation-1',
    inboundEventId: null, inboundMessageHash: null, interruptedJourneyId: null,
    interruptedJourneyVersion: null, journeyDisposition: 'NONE', order: 1,
    intent: 'GOOGLE_GMAIL_SEND', capabilityId: 'google.gmail',
    availability: 'AVAILABLE', requiresApproval: true, featureIds: [],
    evidence: [], entities: [], missing: [], status: 'AWAITING_APPROVAL',
    version: 2, approvalId, executionId: 'execution-1'
  };
  const approval = {
    schemaVersion: 1, approvalId, actorId, taskId,
    actionId: 'GOOGLE:EMAIL:SEND', targetRef: '{"provider":"GOOGLE","domain":"EMAIL","accountId":null}',
    payloadHash: 'a'.repeat(64), previewHash: 'b'.repeat(64),
    stateVersion: 1, status: 'PENDING', version: 1,
    createdAt: 1700000000000, expiresAt: 1700003600000, consumedAt: null
  };
  const approvalDb = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              if (sql.includes('FROM core_v2_tasks')) {
                return {
                  task_id: taskId, actor_id: actorId, interpretation_id: task.interpretationId,
                  inbound_event_id: null, inbound_message_hash: null,
                  interrupted_journey_id: null, interrupted_journey_version: null,
                  journey_disposition: 'NONE', status: task.status, version: task.version,
                  record_json: JSON.stringify(task)
                };
              }
              if (sql.includes('FROM core_v2_approvals')) {
                return {
                  actor_id: actorId, approval_id: approvalId, status: 'PENDING',
                  version: 1, record_json: JSON.stringify(approval)
                };
              }
              return null;
            },
            async run() { return { meta: { changes: 0 } }; }
          };
        }
      };
    },
    async batch() { return []; }
  };
  let sent = null;
  const bridge = createWorkerCoreBridge({
    env: {
      DB: approvalDb, CORE_DB: db(),
      AI: { async run() { return { response: '{}' }; } }
    },
    senderPhoneNumber: actorId,
    executionService: {},
    senderLock: {
      stub: { async fetch() { return new Response(JSON.stringify({ fence: 7 })); } },
      token: 'lock-token-1234567890', fence: 7, phoneNumber: actorId
    },
    sendInteractiveApproval: async (recipient, payload) => {
      sent = { recipient, payload };
      return { success: true, provider: 'GREEN_API', messageId: 'green-api-message-1' };
    }
  });

  const result = await bridge.sendTaskApprovalButton({ actorId, taskId, recipient: actorId });
  assert.equal(result.ok, true);
  assert.equal(result.approvalId, approvalId);
  assert.equal(result.messageId, 'green-api-message-1');
  assert.equal(sent.recipient, actorId);
  assert.deepEqual(sent.payload.buttons, [{
    buttonId: 'core:v1:approve:' + approvalId,
    buttonText: 'Approve'
  }]);
});
