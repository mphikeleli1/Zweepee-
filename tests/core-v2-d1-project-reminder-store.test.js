import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectReminderStore } from '../src/core/projects/d1ProjectReminderStore.js';

function fakeDb() {
  const preferences = new Map();
  const reminders = new Map();
  const statements = [];
  const db = {
    preferences, reminders, statements,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql, values,
            async run() {
              statements.push({ sql, values });
              if (/INSERT INTO core_v2_project_reminder_preferences/.test(sql)) {
                const [projectId, workspaceId, actorId, enabled, receiveEscalations, channel, timeZone,
                  leadTimes, consentedAt, revokedAt, updatedAt] = values;
                preferences.set(projectId + '|' + actorId, {
                  project_id: projectId, workspace_id: workspaceId, actor_id: actorId,
                  enabled, receive_escalations: receiveEscalations, channel, time_zone: timeZone, lead_times_json: leadTimes,
                  consented_at: consentedAt, revoked_at: revokedAt, updated_at: updatedAt
                });
                return { meta: { changes: 1 } };
              }
              if (/UPDATE core_v2_project_reminder_outbox/.test(sql) &&
                  /SET state='CANCELLED'/.test(sql)) {
                const [updatedAt, projectId, actorId] = values;
                let changes = 0;
                for (const row of reminders.values()) {
                  if (row.project_id === projectId && row.recipient_actor_id === actorId &&
                      row.state === 'PENDING') {
                    row.state = 'CANCELLED'; row.updated_at = updatedAt; changes += 1;
                  }
                }
                return { meta: { changes } };
              }
              if (/UPDATE core_v2_project_reminder_outbox/.test(sql) &&
                  /SET state='UNCERTAIN'/.test(sql) && /lease_until <=/.test(sql)) {
                const [updatedAt, now] = values;
                let changes = 0;
                for (const row of reminders.values()) {
                  if (row.state === 'CLAIMED' && row.lease_until <= now) {
                    row.state = 'UNCERTAIN'; row.lease_until = null;
                    row.last_error_code = 'DELIVERY_LEASE_EXPIRED';
                    row.updated_at = updatedAt; changes += 1;
                  }
                }
                return { meta: { changes } };
              }
              if (/UPDATE core_v2_project_reminder_outbox/.test(sql) &&
                  /SET state='PENDING'/.test(sql)) {
                const [retryAt, errorCode, updatedAt, key] = values;
                const row = reminders.get(key);
                if (!row || row.state !== 'CLAIMED') return { meta: { changes: 0 } };
                Object.assign(row, { state: 'PENDING', lease_until: null, claimed_at: null,
                  scheduled_at: Math.max(row.scheduled_at, retryAt), last_error_code: errorCode,
                  updated_at: updatedAt });
                return { meta: { changes: 1 } };
              }
              if (/UPDATE core_v2_project_reminder_outbox/.test(sql) &&
                  /SET state='SENT'/.test(sql)) {
                const [sentAt, updatedAt, messageId, key] = values;
                const row = reminders.get(key);
                if (!row || row.state !== 'CLAIMED') return { meta: { changes: 0 } };
                Object.assign(row, { state: 'SENT', sent_at: sentAt, updated_at: updatedAt,
                  lease_until: null, provider_message_id: messageId, last_error_code: null });
                return { meta: { changes: 1 } };
              }
              if (/UPDATE core_v2_project_reminder_outbox/.test(sql) &&
                  /SET state='UNCERTAIN'/.test(sql)) {
                const [errorCode, updatedAt, key] = values;
                const row = reminders.get(key);
                if (!row || row.state !== 'CLAIMED') return { meta: { changes: 0 } };
                Object.assign(row, { state: 'UNCERTAIN', lease_until: null,
                  last_error_code: errorCode, updated_at: updatedAt });
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 1 } };
            },
            async all() {
              if (/SELECT dedupe_key FROM core_v2_project_reminder_outbox/.test(sql)) {
                return { results: [...reminders.values()]
                  .filter((row) => row.project_id === values[0] && row.state === 'PENDING')
                  .map((row) => ({ dedupe_key: row.dedupe_key })) };
              }
              if (/FROM core_v2_project_reminder_preferences/.test(sql)) {
                return { results: [...preferences.values()]
                  .filter((row) => row.project_id === values[0] && row.enabled === 1) };
              }
              return { results: [] };
            },
            async first() {
              if (/UPDATE core_v2_project_reminder_outbox/.test(sql) &&
                  /RETURNING dedupe_key/.test(sql)) {
                const [claimedAt, leaseUntil, updatedAt, dueBefore] = values;
                const row = [...reminders.values()]
                  .filter((item) => item.state === 'PENDING' && item.scheduled_at <= dueBefore)
                  .sort((a, b) => a.scheduled_at - b.scheduled_at)[0];
                if (!row) return null;
                Object.assign(row, { state: 'CLAIMED', claimed_at: claimedAt,
                  lease_until: leaseUntil, attempt_count: row.attempt_count + 1,
                  updated_at: updatedAt });
                return { ...row };
              }
              return null;
            }
          };
        }
      };
    },
    async batch(batchStatements) {
      for (const statement of batchStatements) {
        const sql = statement.sql;
        const values = statement.values;
        if (/INSERT OR IGNORE INTO core_v2_project_reminder_outbox/.test(sql)) {
          const [key, projectId, workspaceId, workItemId, actorId, kind, dueAt,
            scheduledAt, createdAt, updatedAt] = values;
          if (!reminders.has(key)) reminders.set(key, {
            dedupe_key: key, project_id: projectId, workspace_id: workspaceId,
            work_item_id: workItemId, recipient_actor_id: actorId, reminder_kind: kind,
            due_at: dueAt, scheduled_at: scheduledAt, state: 'PENDING',
            attempt_count: 0, lease_until: null, created_at: createdAt, updated_at: updatedAt
          });
        } else if (/SET state='CANCELLED'/.test(sql)) {
          const [updatedAt, key, projectId] = values;
          const row = reminders.get(key);
          if (row && row.project_id === projectId && row.state === 'PENDING') {
            row.state = 'CANCELLED'; row.updated_at = updatedAt;
          }
        }
      }
      return [];
    }
  };
  return db;
}

const plan = (overrides = {}) => ({
  dedupeKey: 'project-1|task-1|actor-1|5000|1000',
  projectId: 'project-1', workspaceId: 'workspace-1', workItemId: 'task-1',
  recipientActorId: 'actor-1', reminderKind: 'LEAD_TIME', dueAt: 5000,
  scheduledAt: 4000, ...overrides
});

test('reminder preference storage requires valid consent and persists only scoped metadata', async () => {
  const db = fakeDb();
  const store = createD1ProjectReminderStore(db);
  const result = await store.setPreference({
    projectId: 'project-1', workspaceId: 'workspace-1', actorId: 'actor-1',
    enabled: true, receiveEscalations: true, channel: 'WHATSAPP', timeZone: 'Africa/Johannesburg',
    leadTimesMs: [1000, 0], consentedAt: 100, now: 100
  });
  assert.equal(result.ok, true);
  assert.equal(db.preferences.size, 1);
  const [saved] = await store.listEnabledPreferences('project-1');
  assert.equal(saved.actorId, 'actor-1');
  assert.deepEqual(saved.leadTimesMs, [1000, 0]);
  assert.equal(saved.consentedAt, 100);
  assert.equal(saved.receiveEscalations, true);
});

test('reminder reconciliation is idempotent and cancels stale pending entries', async () => {
  const db = fakeDb();
  const store = createD1ProjectReminderStore(db);
  assert.equal((await store.reconcileProject({
    projectId: 'project-1', workspaceId: 'workspace-1',
    plans: [plan()], now: 100
  })).ok, true);
  await store.reconcileProject({
    projectId: 'project-1', workspaceId: 'workspace-1',
    plans: [plan()], now: 200
  });
  assert.equal(db.reminders.size, 1);
  await store.reconcileProject({
    projectId: 'project-1', workspaceId: 'workspace-1',
    plans: [], now: 300
  });
  assert.equal(db.reminders.get(plan().dedupeKey).state, 'CANCELLED');
});

test('claim is single-attempt and a sent receipt is terminal', async () => {
  const db = fakeDb();
  const store = createD1ProjectReminderStore(db);
  await store.reconcileProject({
    projectId: 'project-1', workspaceId: 'workspace-1',
    plans: [plan()], now: 100
  });
  const claimed = await store.claimDue({ now: 4000, leaseMs: 5000 });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.reminder.dedupe_key, plan().dedupeKey);
  assert.equal(claimed.reminder.attempt_count, 1);
  const sent = await store.markSent({
    dedupeKey: plan().dedupeKey, now: 4100, providerMessageId: 'provider-msg-1'
  });
  assert.equal(sent.ok, true);
  const secondClaim = await store.claimDue({ now: 9000 });
  assert.equal(secondClaim.reminder, null);
});

test('expired delivery lease is quarantined as uncertain, never auto-retried', async () => {
  const db = fakeDb();
  const store = createD1ProjectReminderStore(db);
  await store.reconcileProject({
    projectId: 'project-1', workspaceId: 'workspace-1',
    plans: [plan()], now: 100
  });
  await store.claimDue({ now: 4000, leaseMs: 1000 });
  const next = await store.claimDue({ now: 6000 });
  assert.equal(next.reminder, null);
  assert.equal(db.reminders.get(plan().dedupeKey).state, 'UNCERTAIN');
  assert.equal(db.reminders.get(plan().dedupeKey).attempt_count, 1);
});

test('reminder queue rejects invalid plans and delivery outcomes outside claimed state', async () => {
  const db = fakeDb();
  const store = createD1ProjectReminderStore(db);
  const invalid = await store.reconcileProject({
    projectId: 'project-1', workspaceId: 'workspace-1',
    plans: [plan({ scheduledAt: -1 })], now: 100
  });
  assert.equal(invalid.ok, false);
  const notClaimed = await store.markSent({
    dedupeKey: plan().dedupeKey, now: 200, providerMessageId: 'provider-msg-1'
  });
  assert.equal(notClaimed.code, 'PROJECT_REMINDER_NOT_CLAIMED');
});

test('known-not-sent reminder releases its claim with a bounded retry delay', async () => {
  const db = fakeDb();
  const store = createD1ProjectReminderStore(db);
  await store.reconcileProject({
    projectId: 'project-1', workspaceId: 'workspace-1',
    plans: [plan()], now: 100
  });
  await store.claimDue({ now: 4000, leaseMs: 5000 });
  const released = await store.releaseClaim({
    dedupeKey: plan().dedupeKey, now: 4100, retryAfterMs: 300000,
    errorCode: 'RECIPIENT_IDENTITY_UNVERIFIED'
  });
  assert.equal(released.ok, true);
  const row = db.reminders.get(plan().dedupeKey);
  assert.equal(row.state, 'PENDING');
  assert.equal(row.lease_until, null);
  assert.equal(row.scheduled_at, 304100);
  assert.equal(row.last_error_code, 'RECIPIENT_IDENTITY_UNVERIFIED');
});
