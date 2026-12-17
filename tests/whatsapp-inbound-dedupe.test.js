import test from 'node:test';
import assert from 'node:assert/strict';
import {
  claimWhatsAppInboundEvent, completeWhatsAppInboundEvent, failWhatsAppInboundEvent, markWhatsAppInboundEventPhase
} from '../src/worker.js';
import { decryptInboundPayload } from '../src/whatsapp/inboundPayloadCrypto.js';

const TEST_ENCRYPTION_SECRET = 'test-only-inbound-recovery-encryption-secret';

function fakeDb() {
  const events = new Map();
  return {
    events,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('SELECT status, processing_token FROM whatsapp_inbound_events')) {
                const [provider, messageId] = args;
                const row = events.get(provider + ':' + messageId);
                return row ? { status: row.status, processing_token: row.processing_token } : null;
              }
              if (sql.includes('SELECT status FROM whatsapp_inbound_events')) {
                const [provider, messageId] = args;
                const row = events.get(provider + ':' + messageId);
                return row ? { status: row.status } : null;
              }
              throw new Error('Unexpected SELECT in fake D1: ' + sql);
            },
            async run() {
              if (sql.includes('INSERT OR IGNORE INTO whatsapp_inbound_events')) {
                const [provider, messageId, receivedAt, token, updatedAt, payloadJson] = args;
                const key = provider + ':' + messageId;
                if (events.has(key)) return { meta: { changes: 0 } };
                events.set(key, { provider, messageId, receivedAt, status: 'PROCESSING', token, processing_token: token, updatedAt, payloadJson: payloadJson || null, processing_phase: 'SAFE_PREPARATION', recovery_attempts: 0 });
                return { meta: { changes: 1 } };
              }
              if (sql.includes("SET status='PROCESSING'") && sql.includes("status='RETRYABLE'")) {
                const [token, updatedAt, provider, messageId] = args;
                const row = events.get(provider + ':' + messageId);
                if (!row || row.status !== 'RETRYABLE') return { meta: { changes: 0 } };
                Object.assign(row, { status: 'PROCESSING', token, processing_token: token, updatedAt, last_error: null, processing_phase: 'SAFE_PREPARATION' });
                return { meta: { changes: 1 } };
              }
              if (sql.includes("SET status='UNCERTAIN'")) {
                const [updatedAt, provider, messageId, cutoff] = args;
                const row = events.get(provider + ':' + messageId);
                if (!row || row.status !== 'PROCESSING' || row.updatedAt >= cutoff) return { meta: { changes: 0 } };
                Object.assign(row, { status: 'UNCERTAIN', token: null, processing_token: null, updatedAt, last_error: 'PROCESSING_LEASE_EXPIRED' });
                return { meta: { changes: 1 } };
              }
              if (sql.includes("SET status='COMPLETED'")) {
                const [completedAt, updatedAt, provider, messageId, token] = args;
                const row = events.get(provider + ':' + messageId);
                if (!row || row.status !== 'PROCESSING' || row.token !== token) return { meta: { changes: 0 } };
                Object.assign(row, { status: 'COMPLETED', token: null, processing_token: null, completedAt, updatedAt });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('SET status=?')) {
                const [status, updatedAt, last_error, provider, messageId, token] = args;
                const row = events.get(provider + ':' + messageId);
                if (!row || row.status !== 'PROCESSING' || row.token !== token) return { meta: { changes: 0 } };
                Object.assign(row, { status, token: null, processing_token: null, updatedAt, last_error });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('SET processing_phase=CASE')) {
                const [phase, updatedAt, provider, messageId, token] = args;
                const row = events.get(provider + ':' + messageId);
                if (!row || row.status !== 'PROCESSING' || row.processing_token !== token) return { meta: { changes: 0 } };
                if (row.processing_phase !== 'SIDE_EFFECT') row.processing_phase = phase;
                row.updatedAt = updatedAt;
                return { meta: { changes: 1 } };
              }
              throw new Error('Unexpected SQL in fake D1: ' + sql);
            }
          };
        }
      };
    }
  };
}

test('first provider delivery claims a durable processing lease', async () => {
  const db = fakeDb();
  const result = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  assert.equal(result.claimed, true);
  assert.ok(result.token);
  assert.equal(db.events.get('GREEN_API:message-1').status, 'PROCESSING');
});

test('duplicate delivery is suppressed while processing and after completion', async () => {
  const db = fakeDb();
  const first = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  const during = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  assert.equal(during.claimed, false);
  await completeWhatsAppInboundEvent(db, 'GREEN_API', 'message-1', first.token);
  const after = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  assert.equal(after.claimed, false);
  assert.equal(db.events.get('GREEN_API:message-1').status, 'COMPLETED');
});

test('only explicitly safe failures can be reclaimed for retry', async () => {
  const db = fakeDb();
  const first = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  await failWhatsAppInboundEvent(db, 'GREEN_API', 'message-1', first.token, true, 'temporary read failure');
  assert.equal(db.events.get('GREEN_API:message-1').status, 'RETRYABLE');
  const retry = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  assert.equal(retry.claimed, true);
  assert.equal(retry.reclaimed, true);
  assert.notEqual(retry.token, first.token);
});

test('ambiguous failures are not replayed', async () => {
  const db = fakeDb();
  const first = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  await failWhatsAppInboundEvent(db, 'GREEN_API', 'message-1', first.token, false, 'send outcome unknown');
  const retry = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  assert.equal(retry.claimed, false);
  assert.equal(db.events.get('GREEN_API:message-1').status, 'UNCERTAIN');
});

test('stale processing leases become uncertain rather than replaying blindly', async () => {
  const db = fakeDb();
  const first = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  const row = db.events.get('GREEN_API:message-1');
  row.updatedAt = Date.now() - 10 * 60 * 1000;
  const retry = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  assert.equal(retry.claimed, false);
  assert.equal(row.status, 'UNCERTAIN');
});


test('scheduled recovery token can reclaim only the exact event lease it owns', async () => {
  const db = fakeDb();
  const first = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-recovery', {
    sender: '+27123456789', messageText: 'Show my Drive files', replayableText: true
  }, null, TEST_ENCRYPTION_SECRET);
  const row = db.events.get('GREEN_API:message-recovery');
  const recoveryToken = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  Object.assign(row, { processing_token: recoveryToken, token: recoveryToken, status: 'PROCESSING' });
  const recovered = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-recovery', null, recoveryToken);
  assert.equal(recovered.claimed, true);
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.token, recoveryToken);
  const wrong = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-recovery', null, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
  assert.equal(wrong.claimed, false);
  assert.ok(row.payloadJson.startsWith('enc:v1:'));
  assert.equal((await decryptInboundPayload(row.payloadJson, TEST_ENCRYPTION_SECRET)).replayableText, true);
  assert.ok(first.token);
});

test('inbound recovery phase becomes non-replayable after session mutation or side effect', async () => {
  const db = fakeDb();
  const claim = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-phase');
  await markWhatsAppInboundEventPhase(db, 'GREEN_API', 'message-phase', claim.token, 'SESSION_MUTATION');
  const row = db.events.get('GREEN_API:message-phase');
  assert.equal(row.processing_phase, 'SESSION_MUTATION');
  await markWhatsAppInboundEventPhase(db, 'GREEN_API', 'message-phase', claim.token, 'SIDE_EFFECT');
  assert.equal(row.processing_phase, 'SIDE_EFFECT');
  await markWhatsAppInboundEventPhase(db, 'GREEN_API', 'message-phase', claim.token, 'SESSION_MUTATION');
  assert.equal(row.processing_phase, 'SIDE_EFFECT', 'later checkpoints must not downgrade a side effect');
});

test('provider namespaces are independent', async () => {
  const db = fakeDb();
  assert.equal((await claimWhatsAppInboundEvent(db, 'GREEN_API', 'same-id')).claimed, true);
  assert.equal((await claimWhatsAppInboundEvent(db, 'META_WEBHOOK', 'same-id')).claimed, true);
});

test('messages without provider IDs are rejected rather than processed without deduplication', async () => {
  assert.deepEqual(await claimWhatsAppInboundEvent(null, 'GREEN_API', null), {
    claimed: false, deduplicated: true, reason: 'MISSING_EVENT_ID'
  });
});

test('invalid providers and overlong IDs fail closed', async () => {
  const db = fakeDb();
  assert.equal((await claimWhatsAppInboundEvent(db, 'UNKNOWN', 'message-1')).claimed, false);
  assert.equal((await claimWhatsAppInboundEvent(db, 'GREEN_API', 'x'.repeat(257))).claimed, false);
});

test('durable deduplication fails closed when D1 is unavailable', async () => {
  await assert.rejects(() => claimWhatsAppInboundEvent(null, 'GREEN_API', 'message-1'), /DURABLE_INBOUND_DEDUPLICATION_UNAVAILABLE/);
});
test('inbound recovery payload is encrypted at rest and decrypts only with the configured key', async () => {
  const db = fakeDb();
  const secret = TEST_ENCRYPTION_SECRET;
  const result = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-payload', {
    sender: '+27123456789', messageText: 'Please order food', buttonPayload: null,
    location: null, replayableText: true
  }, null, secret);
  assert.equal(result.claimed, true);
  const saved = db.events.get('GREEN_API:message-payload').payloadJson;
  assert.match(saved, /^enc:v1:/);
  assert.equal(saved.includes('Please order food'), false);
  assert.equal(saved.includes('+27123456789'), false);
  const decrypted = await decryptInboundPayload(saved, secret);
  assert.equal(decrypted.sender, '+27123456789');
  assert.equal(decrypted.messageText, 'Please order food');
  assert.equal(decrypted.buttonPayload, null);
  assert.equal(decrypted.location, null);
  assert.ok(Number.isFinite(decrypted.receivedAt));
  assert.equal(decrypted.replayableText, true);
  assert.equal(await decryptInboundPayload(saved, 'wrong-secret-that-is-long-enough-32'), null);
});

test('missing encryption key stores no inbound recovery payload', async () => {
  const db = fakeDb();
  await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-no-key', {
    sender: '+27123456789', messageText: 'private message', replayableText: true
  });
  assert.equal(db.events.get('GREEN_API:message-no-key').payloadJson, null);
});
