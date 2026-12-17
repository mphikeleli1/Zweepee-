import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileStaleWhatsAppInboundEvents, wrapInboundExecutionService, WHATSAPP_INBOUND_RESEND_MESSAGE } from '../src/whatsapp/inboundRecovery.js';
import { verifyGreenApiWebhookAuthorization } from '../src/worker.js';
import { encryptInboundPayload } from '../src/whatsapp/inboundPayloadCrypto.js';

const TEST_ENCRYPTION_SECRET = 'test-only-inbound-recovery-encryption-secret';

function recoveryDb(seed) {
  const events = new Map(seed.map(row => [[row.provider, row.message_id].join(':'), { ...row }]));
  const actionCounts = new Map();
  return {
    events,
    actionCounts,
    prepare(sql) {
      return { bind(...args) {
        return {
          async all() {
            if (sql.includes('FROM whatsapp_inbound_events') && sql.includes('ORDER BY updated_at')) {
              const [cutoff] = args;
              return { results: [...events.values()]
                .filter(row => ['PROCESSING', 'UNCERTAIN', 'RETRYABLE'].includes(row.status) &&
                  row.updated_at < cutoff && row.recovery_notified_at == null)
                .sort((a,b) => a.updated_at - b.updated_at).slice(0,50)
                .map(row => ({ provider: row.provider, message_id: row.message_id, status: row.status, updated_at: row.updated_at, payload_json: row.payload_json })) };
            }
            return { results: [] };
          },
          async first() {
            const query = sql.trimStart();
            if (query.startsWith('SELECT provider,message_id,processing_token')) {
              const [provider, messageId, token] = args;
              const row = events.get([provider,messageId].join(':'));
              return row?.processing_token === token ? { ...row } : null;
            }
            if (query.startsWith('SELECT COUNT(*) AS count FROM whatsapp_inbound_actions')) {
              const [provider, messageId] = args;
              return { count: actionCounts.get([provider,messageId].join(':')) || 0 };
            }
            if (query.startsWith('SELECT status FROM whatsapp_inbound_events')) {
              const [provider, messageId] = args;
              const row = events.get([provider,messageId].join(':'));
              return row ? { status: row.status } : null;
            }
            return null;
          },
          async run() {
            const query = sql.trimStart();
            if (query.startsWith("UPDATE whatsapp_inbound_events") && query.includes("recovery_attempts=recovery_attempts+1")) {
              const [token, updatedAt, provider, messageId, expectedUpdatedAt] = args;
              const row = events.get([provider,messageId].join(':'));
              if (!row || !['PROCESSING','UNCERTAIN','RETRYABLE'].includes(row.status) ||
                  row.updated_at !== expectedUpdatedAt || row.recovery_notified_at != null) return { meta: { changes: 0 } };
              Object.assign(row, { status: 'PROCESSING', processing_token: token, updated_at: updatedAt,
                recovery_attempts: Number(row.recovery_attempts || 0) + 1 });
              return { meta: { changes: 1 } };
            }
            if (query.includes("SET status='UNCERTAIN'") && query.includes("last_error='RECOVERY_REPLAY_DID_NOT_COMPLETE'")) {
              const [updatedAt, provider, messageId, token] = args;
              const row = events.get([provider,messageId].join(':'));
              if (!row || row.processing_token !== token || row.status !== 'PROCESSING') return { meta: { changes: 0 } };
              Object.assign(row, { status: 'UNCERTAIN', processing_token: null, updated_at: updatedAt, last_error: 'RECOVERY_REPLAY_DID_NOT_COMPLETE' });
              return { meta: { changes: 1 } };
            }
            if (query.includes("SET status='UNCERTAIN'") && query.includes('last_error=?') && !query.includes('recovery_notified_at=?')) {
              const [updatedAt, lastError, provider, messageId, token] = args;
              const row = events.get([provider,messageId].join(':'));
              if (!row || row.processing_token !== token || row.status !== 'PROCESSING') return { meta: { changes: 0 } };
              Object.assign(row, { status: 'UNCERTAIN', processing_token: null, updated_at: updatedAt, last_error: lastError });
              return { meta: { changes: 1 } };
            }
            if (query.includes("SET status='UNCERTAIN'") && query.includes('recovery_notified_at=?')) {
              const [updatedAt, notifiedAt, lastError, provider, messageId, token] = args;
              const row = events.get([provider,messageId].join(':'));
              if (!row || row.processing_token !== token || row.status !== 'PROCESSING') return { meta: { changes: 0 } };
              Object.assign(row, { status: 'UNCERTAIN', processing_token: null, updated_at: updatedAt,
                recovery_notified_at: notifiedAt, last_error: lastError });
              return { meta: { changes: 1 } };
            }
            throw new Error('Unexpected recovery SQL: ' + sql);
          }
        };
      }};
    }
  };
}

async function staleEvent(overrides = {}) {
  const payload_json = await encryptInboundPayload({ sender: '+27123456789', messageText: 'Show my Drive files',
    replayableText: true, buttonPayload: null, location: null }, TEST_ENCRYPTION_SECRET);
  return {
    provider: 'GREEN_API', message_id: 'message-1', status: 'UNCERTAIN',
    updated_at: 1, processing_token: null, processing_phase: 'SAFE_PREPARATION',
    recovery_attempts: 0, recovery_notified_at: null,
    payload_json,
    ...overrides
  };
}


test('approved external execution is checkpointed before the provider side effect', async () => {
  const calls = [];
  const service = {
    async approveAndExecute(input) {
      calls.push('provider-effect');
      return { state: 'SUCCEEDED', input };
    }
  };
  wrapInboundExecutionService(service, async () => { calls.push('durable-side-effect-checkpoint'); });
  const result = await service.approveAndExecute({ executionId: 'execution-1' });
  assert.deepEqual(calls, ['durable-side-effect-checkpoint', 'provider-effect']);
  assert.equal(result.state, 'SUCCEEDED');

  let unsafeProviderCalled = false;
  const unsafeService = {
    async approveAndExecute() { unsafeProviderCalled = true; }
  };
  wrapInboundExecutionService(unsafeService, async () => { throw new Error('checkpoint failed'); });
  await assert.rejects(unsafeService.approveAndExecute(), /checkpoint failed/);
  assert.equal(unsafeProviderCalled, false, 'provider call must not run if durable checkpoint fails');
});

test('a crashed safe text event replays through one normal-path effect and a second reconciler pass does not repeat it', async () => {
  const db = recoveryDb([await staleEvent()]);
  let effects = 0;
  let replays = 0;
  let notices = 0;
  let releases = 0;
  const dependencies = {
    now: 10 * 60 * 1000,
    encryptionSecret: TEST_ENCRYPTION_SECRET,
    staleAfterMs: 5 * 60 * 1000,
    async acquireSenderLock({ sender }) { assert.equal(sender, '+27123456789'); return { token: 'sender-lock' }; },
    async releaseSenderLock(lock) { assert.equal(lock.token, 'sender-lock'); releases++; },
    async replay({ provider, messageId, token, senderLock }) {
      assert.equal(senderLock.token, 'sender-lock');
      replays++;
      const row = db.events.get([provider,messageId].join(':'));
      assert.equal(row.processing_token, token);
      if (!row.effectRecorded) { row.effectRecorded = true; effects++; }
      Object.assign(row, { status: 'COMPLETED', processing_token: null });
      return { status: 200 };
    },
    async notify() { notices++; return true; }
  };
  const first = await reconcileStaleWhatsAppInboundEvents(db, dependencies);
  const second = await reconcileStaleWhatsAppInboundEvents(db, dependencies);
  assert.equal(first.replayed, 1);
  assert.equal(second.examined, 0);
  assert.equal(replays, 1);
  assert.equal(effects, 1);
  assert.equal(notices, 0);
  assert.equal(releases, 1);
});


test('explicitly retryable stale events are reclaimed through the same normal path', async () => {
  const db = recoveryDb([await staleEvent({ status: 'RETRYABLE' })]);
  let replayed = 0;
  const result = await reconcileStaleWhatsAppInboundEvents(db, {
    now: 10 * 60 * 1000,
    encryptionSecret: TEST_ENCRYPTION_SECRET,
    async replay() {
      replayed++;
      Object.assign(db.events.get('GREEN_API:message-1'), { status: 'COMPLETED', processing_token: null });
    },
    async notify() { return false; }
  });
  assert.equal(result.replayed, 1);
  assert.equal(replayed, 1);
});

test('an event with a prior side effect is not replayed and receives the exact resend message once', async () => {
  const db = recoveryDb([await staleEvent({ processing_phase: 'SIDE_EFFECT' })]);
  let replays = 0;
  const messages = [];
  const dependencies = {
    now: 10 * 60 * 1000,
    encryptionSecret: TEST_ENCRYPTION_SECRET,
    async replay() { replays++; return { status: 200 }; },
    async notify(input) { messages.push(input.text); return true; }
  };
  const first = await reconcileStaleWhatsAppInboundEvents(db, dependencies);
  const second = await reconcileStaleWhatsAppInboundEvents(db, dependencies);
  assert.equal(first.notified, 1);
  assert.equal(second.examined, 0);
  assert.equal(replays, 0);
  assert.deepEqual(messages, [WHATSAPP_INBOUND_RESEND_MESSAGE]);
});


test('a live sender lock prevents the reconciler from claiming or replaying a stale event', async () => {
  const db = recoveryDb([await staleEvent()]);
  let replayCalls = 0;
  const result = await reconcileStaleWhatsAppInboundEvents(db, {
    now: 10 * 60 * 1000,
    encryptionSecret: TEST_ENCRYPTION_SECRET,
    async acquireSenderLock() { return null; },
    async replay() { replayCalls++; },
    async notify() { return true; }
  });
  const row = db.events.get('GREEN_API:message-1');
  assert.equal(result.skipped, 1);
  assert.equal(replayCalls, 0);
  assert.equal(row.status, 'UNCERTAIN');
  assert.equal(row.recovery_attempts, 0);
});

test('events that exceed the replay attempt cap are quarantined and ask the sender to resend', async () => {
  const db = recoveryDb([await staleEvent({ recovery_attempts: 3 })]);
  let replays = 0;
  const messages = [];
  const result = await reconcileStaleWhatsAppInboundEvents(db, {
    now: 10 * 60 * 1000,
    encryptionSecret: TEST_ENCRYPTION_SECRET,
    async replay() { replays++; },
    async notify(input) { messages.push(input.text); return true; }
  });
  assert.equal(result.replayed, 0);
  assert.equal(result.notified, 1);
  assert.equal(replays, 0);
  assert.deepEqual(messages, [WHATSAPP_INBOUND_RESEND_MESSAGE]);
});



test('a recovery batch sends at most one resend notice per sender', async () => {
  const db = recoveryDb(await Promise.all([
    staleEvent({ message_id: 'message-1', processing_phase: 'SIDE_EFFECT' }),
    staleEvent({ message_id: 'message-2', processing_phase: 'SIDE_EFFECT', updated_at: 2 }),
    staleEvent({ message_id: 'message-3', processing_phase: 'SIDE_EFFECT', updated_at: 3 })
  ]));
  const messages = [];
  const result = await reconcileStaleWhatsAppInboundEvents(db, {
    now: 10 * 60 * 1000,
    encryptionSecret: TEST_ENCRYPTION_SECRET,
    async replay() { assert.fail('unsafe events must not replay'); },
    async notify(input) { messages.push(input.text); return true; }
  });
  assert.equal(result.notified, 1);
  assert.equal(messages.length, 1);
  assert.equal([...db.events.values()].filter(row => row.recovery_notified_at != null).length, 3);
  const next = await reconcileStaleWhatsAppInboundEvents(db, {
    now: 11 * 60 * 1000,
    encryptionSecret: TEST_ENCRYPTION_SECRET,
    async replay() { assert.fail('unsafe events must not replay'); },
    async notify(input) { messages.push(input.text); return true; }
  });
  assert.equal(next.examined, 0);
  assert.equal(messages.length, 1);
});



test('an uncertain resend outcome is not retried for duplicate sender events in the same batch', async () => {
  const db = recoveryDb(await Promise.all([
    staleEvent({ message_id: 'message-a', processing_phase: 'SIDE_EFFECT' }),
    staleEvent({ message_id: 'message-b', processing_phase: 'SIDE_EFFECT', updated_at: 2 })
  ]));
  let noticeAttempts = 0;
  const result = await reconcileStaleWhatsAppInboundEvents(db, {
    now: 10 * 60 * 1000,
    encryptionSecret: TEST_ENCRYPTION_SECRET,
    async replay() { assert.fail('unsafe events must not replay'); },
    async notify() { noticeAttempts++; throw new Error('provider outcome uncertain'); }
  });
  assert.equal(noticeAttempts, 1);
  assert.equal(result.skipped, 2);
  assert.equal([...db.events.values()].filter(row => row.recovery_notified_at != null).length, 2);
});


test('Green-API recovery uses the same legacy no-token authorization policy as live inbound webhooks', async () => {
  assert.equal(await verifyGreenApiWebhookAuthorization('', undefined), true);
  assert.equal(await verifyGreenApiWebhookAuthorization('', 'Bearer unexpected-token'), false);
  const configuredSecret = 'configured-webhook-secret-32-chars';
  assert.equal(await verifyGreenApiWebhookAuthorization(configuredSecret, undefined), false);
  assert.equal(await verifyGreenApiWebhookAuthorization(configuredSecret, `Bearer ${configuredSecret}`), true);
});
