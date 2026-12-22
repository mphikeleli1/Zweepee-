import test from 'node:test';
import assert from 'node:assert/strict';
import { claimWhatsAppInboundEvent, completeWhatsAppInboundEvent, failWhatsAppInboundEvent } from '../src/worker.js';

function statefulD1() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return { bind(...args) {
        return {
          async run() {
            if (sql.includes('INSERT OR IGNORE INTO whatsapp_inbound_events')) {
              const [provider, messageId, actorId, identityVerified, receivedAt, token, updatedAt, payload] = args;
              const key = provider + ':' + messageId;
              if (rows.has(key)) return { success: true, meta: { changes: 0 } };
              rows.set(key, { provider, message_id: messageId, actor_id: actorId, identity_verified: identityVerified, received_at: receivedAt, status: 'PROCESSING', processing_token: token, updated_at: updatedAt, payload_json: payload });
              return { success: true, meta: { changes: 1 } };
            }
            if (sql.includes("SET status='PROCESSING'") && sql.includes("status='RETRYABLE'")) {
              const [token, updatedAt, provider, messageId] = args;
              const row = rows.get(provider + ':' + messageId);
              if (!row || row.status !== 'RETRYABLE') return { success: true, meta: { changes: 0 } };
              Object.assign(row, { status: 'PROCESSING', processing_token: token, updated_at: updatedAt, last_error: null });
              return { success: true, meta: { changes: 1 } };
            }
            if (sql.includes("SET status='UNCERTAIN'")) {
              const [updatedAt, provider, messageId, cutoff] = args;
              const row = rows.get(provider + ':' + messageId);
              if (!row || row.status !== 'PROCESSING' || row.updated_at >= cutoff) return { success: true, meta: { changes: 0 } };
              Object.assign(row, { status: 'UNCERTAIN', processing_token: null, updated_at: updatedAt, last_error: row.last_error || 'PROCESSING_LEASE_EXPIRED' });
              return { success: true, meta: { changes: 1 } };
            }
            if (sql.includes("SET status='COMPLETED'")) {
              const [completedAt, updatedAt, provider, messageId, token] = args;
              const row = rows.get(provider + ':' + messageId);
              if (!row || row.status !== 'PROCESSING' || row.processing_token !== token) return { success: true, meta: { changes: 0 } };
              Object.assign(row, { status: 'COMPLETED', processing_token: null, completed_at: completedAt, updated_at: updatedAt });
              return { success: true, meta: { changes: 1 } };
            }
            if (sql.includes('SET status=?')) {
              const [status, updatedAt, lastError, provider, messageId, token] = args;
              const row = rows.get(provider + ':' + messageId);
              if (!row || row.status !== 'PROCESSING' || row.processing_token !== token) return { success: true, meta: { changes: 0 } };
              Object.assign(row, { status, processing_token: null, updated_at: updatedAt, last_error: lastError });
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          },
          async first() {
            if (!sql.includes('SELECT status FROM whatsapp_inbound_events')) return null;
            const row = rows.get(args[0] + ':' + args[1]);
            return row ? { status: row.status } : null;
          },
          async all() { return { results: [] }; }
        };
      }};
    }
  };
}

test('D1 duplicate insert is atomic and a duplicate in-flight event is not reclaimed', async () => {
  const db = statefulD1();
  const [first, second] = await Promise.all([
    claimWhatsAppInboundEvent(db, 'GREEN_API', 'event-1', { sender: '27820000000', messageText: 'first' }),
    claimWhatsAppInboundEvent(db, 'GREEN_API', 'event-1', { sender: '27820000000', messageText: 'first' })
  ]);
  assert.equal([first, second].filter(x => x.claimed).length, 1);
  assert.equal([first, second].filter(x => x.duplicate).length, 1);
  assert.equal(db.rows.get('GREEN_API:event-1').status, 'PROCESSING');
});

test('D1 retryable event can be reclaimed once and completed; completed duplicates stay completed', async () => {
  const db = statefulD1();
  const first = await claimWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-retry');
  await failWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-retry', first.token, true, 'SAFE_PREPARATION_FAILED');
  const retry = await claimWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-retry');
  assert.equal(retry.claimed, true);
  assert.equal(retry.reclaimed, true);
  await completeWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-retry', retry.token);
  const duplicate = await claimWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-retry');
  assert.equal(duplicate.claimed, false);
  assert.equal(duplicate.record.status, 'COMPLETED');
});

test('D1 uncertain outcomes are not automatically retried', async () => {
  const db = statefulD1();
  const first = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'event-uncertain');
  await failWhatsAppInboundEvent(db, 'GREEN_API', 'event-uncertain', first.token, false, 'SIDE_EFFECT_OUTCOME_UNKNOWN');
  const duplicate = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'event-uncertain');
  assert.equal(duplicate.claimed, false);
  assert.equal(duplicate.record.status, 'UNCERTAIN');
});


test('verified provider sender is normalised and stored against the exact inbound claim', async () => {
  const db = statefulD1();
  const claim = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'verified-event', {
    sender: '27820000000@c.us', messageText: 'Hi', identityProofVerified: true
  });
  assert.equal(claim.claimed, true);
  const row = db.rows.get('GREEN_API:verified-event');
  assert.equal(row.actor_id, '27820000000');
  assert.equal(row.identity_verified, 1);
});

test('malformed sender is never marked as verified even when provider authentication succeeded', async () => {
  const db = statefulD1();
  const claim = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'malformed-event', {
    sender: 'not-a-phone', messageText: 'Hi', identityProofVerified: true
  });
  assert.equal(claim.claimed, true);
  const row = db.rows.get('GREEN_API:malformed-event');
  assert.equal(row.actor_id, null);
  assert.equal(row.identity_verified, 0);
});


test('inbound completion confirms the exact processing token and rejects stale owners', async () => {
  const db = statefulD1();
  const first = await claimWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-fenced-complete');
  assert.equal(await completeWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-fenced-complete', 'stale-token'), false);
  assert.equal(db.rows.get('META_WEBHOOK:event-fenced-complete').status, 'PROCESSING');
  assert.equal(await completeWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-fenced-complete', first.token), true);
  assert.equal(db.rows.get('META_WEBHOOK:event-fenced-complete').status, 'COMPLETED');
  assert.equal(await completeWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-fenced-complete', first.token), false);
});


test('inbound failure outcome confirms the exact processing token before acknowledgement', async () => {
  const db = statefulD1();
  const first = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'event-fenced-failure');
  assert.equal(await failWhatsAppInboundEvent(db, 'GREEN_API', 'event-fenced-failure', 'stale-token', false, 'CORE_FAILED'), false);
  assert.equal(db.rows.get('GREEN_API:event-fenced-failure').status, 'PROCESSING');
  assert.equal(await failWhatsAppInboundEvent(db, 'GREEN_API', 'event-fenced-failure', first.token, false, 'CORE_FAILED'), true);
  assert.equal(db.rows.get('GREEN_API:event-fenced-failure').status, 'UNCERTAIN');
  assert.equal(await failWhatsAppInboundEvent(db, 'GREEN_API', 'event-fenced-failure', first.token, false, 'CORE_FAILED'), false);
});
