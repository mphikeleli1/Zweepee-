import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1GovernmentPortalSessionStore } from '../src/core/transport/d1GovernmentPortalSessionStore.js';

function makeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return { bind(...args) {
        return {
          async run() {
            if (sql.includes('INSERT INTO core_v2_government_portal_sessions')) {
              const [id, actorId, taskId, destination, ciphertext, expiresAt, liveViewExpiresAt, createdAt, updatedAt] = args;
              rows.set(id, { session_record_id:id, actor_id:actorId, task_id:taskId,
                destination, secret_ciphertext:ciphertext, expires_at:expiresAt,
                live_view_expires_at:liveViewExpiresAt, status:'ACTIVE', created_at:createdAt, updated_at:updatedAt });
              return { meta:{ changes:1 } };
            }
            if (sql.includes("SET status='EXPIRED'")) {
              let changes = 0;
              for (const row of rows.values()) {
                if (row.status === 'ACTIVE' && (row.expires_at <= args[1] || row.live_view_expires_at <= args[2])) {
                  row.status = 'EXPIRED'; row.secret_ciphertext = null; row.updated_at = args[0]; changes += 1;
                }
              }
              return { meta:{ changes } };
            }
            return { meta:{ changes:0 } };
          },
          async all() {
            if (!sql.includes('SELECT session_record_id')) return { results:[] };
            return { results:[...rows.values()].filter(row =>
              row.status === 'ACTIVE' && (row.expires_at <= args[0] || row.live_view_expires_at <= args[1]))
              .map(row => ({ ...row })) };
          }
        };
      } };
    }
  };
}

test('scheduled government portal expiry closes the browser session and erases encrypted credentials', async () => {
  const now = 1_800_000_000_000;
  const db = makeDb();
  const store = createD1GovernmentPortalSessionStore({
    db, encryptionSecret:'x'.repeat(48), now:() => now, uuid:() => 'session-1'
  });
  const created = await store.create({
    actorId:'actor-1', taskId:'task-1', destination:'SASSA',
    sessionId:'browser-session-secret', targetId:'target-1',
    liveViewUrl:'https://live.browser.run/private-token',
    finalUrl:'https://services.sassa.gov.za/',
    expiresAt:now + 60_000, liveViewExpiresAt:now + 30_000
  });
  assert.equal(created.ok, true);
  const row = db.rows.get(created.sessionRecordId);
  assert.ok(row.secret_ciphertext);
  let closed = null;
  const result = await store.expire(now + 31_000, async (sessionId) => {
    closed = sessionId;
    return { success:true };
  });
  assert.equal(closed, 'browser-session-secret');
  assert.deepEqual(result, { ok:true, expired:1, sessionsClosed:1, closeFailures:0 });
  assert.equal(row.status, 'EXPIRED');
  assert.equal(row.secret_ciphertext, null);
});

test('expired portal credentials are erased even if browser close cannot be confirmed', async () => {
  const now = 1_800_000_000_000;
  const db = makeDb();
  const store = createD1GovernmentPortalSessionStore({
    db, encryptionSecret:'y'.repeat(48), now:() => now, uuid:() => 'session-2'
  });
  const created = await store.create({
    actorId:'actor-2', taskId:'task-2', destination:'SASSA',
    sessionId:'browser-session-secret-2', targetId:'target-2',
    liveViewUrl:'https://live.browser.run/private-token-2',
    expiresAt:now + 60_000, liveViewExpiresAt:now + 30_000
  });
  const row = db.rows.get(created.sessionRecordId);
  const result = await store.expire(now + 31_000, async () => ({ success:false }));
  assert.equal(result.expired, 1);
  assert.equal(result.sessionsClosed, 0);
  assert.equal(result.closeFailures, 1);
  assert.equal(row.secret_ciphertext, null);
});

test('expiry accepts Cloudflare Browser Run closing status as an explicit close acknowledgement', async () => {
  const now = 1_800_000_000_000;
  const db = makeDb();
  const store = createD1GovernmentPortalSessionStore({
    db, encryptionSecret:'q'.repeat(48), now:() => now, uuid:() => 'session-4'
  });
  const created = await store.create({
    actorId:'actor-4', taskId:'task-4', destination:'SASSA',
    sessionId:'browser-session-secret-4', targetId:'target-4',
    liveViewUrl:'https://live.browser.run/private-token-4',
    expiresAt:now + 60_000, liveViewExpiresAt:now + 30_000
  });
  const result = await store.expire(now + 31_000, async () => 'closing');
  assert.equal(result.expired, 1);
  assert.equal(result.sessionsClosed, 1);
  assert.equal(result.closeFailures, 0);
  assert.ok(created.sessionRecordId);
});

test('expiry does not count a missing browser-close confirmation as a successful close', async () => {
  const now = 1_800_000_000_000;
  const db = makeDb();
  const store = createD1GovernmentPortalSessionStore({
    db, encryptionSecret:'z'.repeat(48), now:() => now, uuid:() => 'session-3'
  });
  const created = await store.create({
    actorId:'actor-3', taskId:'task-3', destination:'SASSA',
    sessionId:'browser-session-secret-3', targetId:'target-3',
    liveViewUrl:'https://live.browser.run/private-token-3',
    expiresAt:now + 60_000, liveViewExpiresAt:now + 30_000
  });
  const row = db.rows.get(created.sessionRecordId);
  const result = await store.expire(now + 31_000, async () => undefined);
  assert.equal(result.expired, 1);
  assert.equal(result.sessionsClosed, 0);
  assert.equal(result.closeFailures, 1);
  assert.equal(row.secret_ciphertext, null);
});
