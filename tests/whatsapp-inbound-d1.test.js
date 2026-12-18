import test from 'node:test';
import assert from 'node:assert/strict';
import { claimWhatsAppInboundEvent, completeWhatsAppInboundEvent, failWhatsAppInboundEvent, markWhatsAppInboundEventPhase } from '../src/worker.js';

function statefulD1() {
  const rows = new Map();
  const db = {
    rows,
    unresolvedActions: 0,
    prepare(sql) {
      return { bind(...args) {
        return {
          async run() {
            if (sql.includes('INSERT OR IGNORE INTO whatsapp_inbound_events')) {
              const [provider, messageId, receivedAt, token, updatedAt, payload, actorId] = args;
              const key = provider + ':' + messageId;
              if (rows.has(key)) return { success: true, meta: { changes: 0 } };
              rows.set(key, { provider, message_id: messageId, received_at: receivedAt, status: 'PROCESSING', processing_token: token, updated_at: updatedAt, payload_json: payload, actor_id: actorId });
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
            if (sql.includes('SET processing_phase=CASE')) {
              const [phase, updatedAt, provider, messageId, token] = args;
              const row = rows.get(provider + ':' + messageId);
              if (!row || row.status !== 'PROCESSING' || row.processing_token !== token) return { success: true, meta: { changes: 0 } };
              if (row.processing_phase !== 'SIDE_EFFECT') row.processing_phase = phase;
              row.updated_at = updatedAt;
              return { success: true, meta: { changes: 1 } };
            }
            if (sql.includes("SET status='COMPLETED'")) {
              if (sql.includes('NOT EXISTS') && db.unresolvedActions > 0) return { success: true, meta: { changes: 0 } };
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
            if (sql.includes('SELECT status, processing_token FROM whatsapp_inbound_events')) {
              const row = rows.get(args[0] + ':' + args[1]);
              return row ? { status: row.status, processing_token: row.processing_token } : null;
            }
            if (sql.includes('SELECT COUNT(*) AS total FROM whatsapp_inbound_actions')) {
              return { total: db.unresolvedActions };
            }
            if (!sql.includes('SELECT status FROM whatsapp_inbound_events')) return null;
            const row = rows.get(args[0] + ':' + args[1]);
            return row ? { status: row.status } : null;
          },
          async all() { return { results: [] }; }
        };
      }};
    }
  };
  return db;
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
  assert.equal(db.rows.get('GREEN_API:event-1').actor_id, '27820000000');
});

test('D1 retryable event can be reclaimed once and completed; completed duplicates stay completed', async () => {
  const db = statefulD1();
  const first = await claimWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-retry');
  await failWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-retry', first.token, true, 'SAFE_PREPARATION_FAILED');
  const retry = await claimWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-retry');
  assert.equal(retry.claimed, true);
  assert.equal(retry.reclaimed, true);
  const completion = await completeWhatsAppInboundEvent(db, 'META_WEBHOOK', 'event-retry', retry.token);
  assert.equal(completion.ok, true);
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


test('D1 inbound completion is blocked atomically while outbound actions remain unresolved', async () => {
  const db = statefulD1();
  const claim = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'event-with-action');
  db.unresolvedActions = 1;
  const completion = await completeWhatsAppInboundEvent(db, 'GREEN_API', 'event-with-action', claim.token);
  assert.deepEqual(completion, { ok: false, code: 'INBOUND_ACTION_RECONCILIATION_REQUIRED' });
  assert.equal(db.rows.get('GREEN_API:event-with-action').status, 'PROCESSING');
});


test('D1 inbound completion is idempotent when Core has already durably completed the event', async () => {
  const db = statefulD1();
  const claim = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'event-core-completed');
  const first = await completeWhatsAppInboundEvent(db, 'GREEN_API', 'event-core-completed', claim.token);
  assert.equal(first.ok, true);
  const second = await completeWhatsAppInboundEvent(db, 'GREEN_API', 'event-core-completed', claim.token);
  assert.deepEqual(second, { ok: true, alreadyCompleted: true });
});

test('D1 inbound completion refuses to acknowledge a missing or stale claim', async () => {
  const db = statefulD1();
  const result = await completeWhatsAppInboundEvent(db, 'GREEN_API', 'missing-event', 'stale-token');
  assert.deepEqual(result, { ok: false, code: 'INBOUND_EVENT_COMPLETION_NOT_RECORDED' });
});

test('Worker phase marker requires the exact active event claim before continuing', async () => {
  const db = statefulD1();
  const claim = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'event-phase');
  await markWhatsAppInboundEventPhase(db, 'GREEN_API', 'event-phase', claim.token, 'SIDE_EFFECT');
  assert.equal(db.rows.get('GREEN_API:event-phase').processing_phase, 'SIDE_EFFECT');
  await assert.rejects(
    () => markWhatsAppInboundEventPhase(db, 'GREEN_API', 'event-phase', 'stale-token', 'SESSION_MUTATION'),
    /WHATSAPP_INBOUND_PHASE_NOT_RECORDED/
  );
});
