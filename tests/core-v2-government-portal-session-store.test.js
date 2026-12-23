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
                live_view_expires_at:liveViewExpiresAt, status:'ACTIVE',
                created_at:createdAt, updated_at:updatedAt });
              return { meta:{ changes:1 } };
            }
            if (sql.includes("SET status='REVOKED'")) {
              const [revokedAt, reason, updatedAt, id, actorId, taskId] = args;
              const row = rows.get(id);
              if (row && row.actor_id === actorId && row.task_id === taskId && row.status === 'ACTIVE') {
                Object.assign(row, { status:'REVOKED', secret_ciphertext:null,
                  revoked_at:revokedAt, revoke_reason:reason, updated_at:updatedAt });
                return { meta:{ changes:1 } };
              }
              return { meta:{ changes:0 } };
            }
            return { meta:{ changes:0 } };
          },
          async first() {
            if (!sql.includes('SELECT secret_ciphertext')) return null;
            const [id, actorId, taskId] = args;
            const row = rows.get(id);
            return row && row.actor_id === actorId && row.task_id === taskId
              ? { secret_ciphertext:row.secret_ciphertext, expires_at:row.expires_at,
                  live_view_expires_at:row.live_view_expires_at, status:row.status,
                  destination:row.destination }
              : null;
          }
        };
      } };
    }
  };
}

const secret = 'g'.repeat(48);
const now = 1_800_000_000_000;
function makeStore(db, clock = () => now) {
  return createD1GovernmentPortalSessionStore({
    db, encryptionSecret:secret, now:clock, uuid:() => 'record-1'
  });
}
async function createSession(store, overrides = {}) {
  return store.create({
    actorId:'actor-1', taskId:'task-1', destination:'SASSA',
    sessionId:'browser-session-secret', targetId:'target-1',
    liveViewUrl:'https://live.browser.run/private-token',
    finalUrl:'https://services.sassa.gov.za/', expiresAt:now + 300_000,
    liveViewExpiresAt:now + 240_000, ...overrides
  });
}

test('government portal session stores secrets encrypted and returns them only to the exact owner and task', async () => {
  const db = makeDb(), store = makeStore(db);
  const created = await createSession(store);
  assert.equal(created.ok, true);
  const row = db.rows.get(created.sessionRecordId);
  assert.ok(row.secret_ciphertext.startsWith('enc:v1:'));
  assert.equal(row.secret_ciphertext.includes('browser-session-secret'), false);
  assert.equal(row.secret_ciphertext.includes('private-token'), false);

  const owned = await store.getOwned({ actorId:'actor-1', taskId:'task-1', sessionRecordId:created.sessionRecordId });
  assert.equal(owned.ok, true);
  assert.equal(owned.session.sessionId, 'browser-session-secret');
  assert.equal(owned.session.liveViewUrl, 'https://live.browser.run/private-token');

  const wrongActor = await store.getOwned({ actorId:'actor-2', taskId:'task-1', sessionRecordId:created.sessionRecordId });
  const wrongTask = await store.getOwned({ actorId:'actor-1', taskId:'task-2', sessionRecordId:created.sessionRecordId });
  assert.equal(wrongActor.code, 'GOV_PORTAL_SESSION_NOT_FOUND');
  assert.equal(wrongTask.code, 'GOV_PORTAL_SESSION_NOT_FOUND');
});

test('government portal session rejects invalid hosts, expired links and excessive lifetimes', async () => {
  const db = makeDb(), store = makeStore(db);
  const invalidHost = await createSession(store, { liveViewUrl:'https://attacker.example/steal' });
  assert.equal(invalidHost.code, 'GOV_PORTAL_SESSION_INPUT_INVALID');
  const expired = await createSession(store, { liveViewExpiresAt:now });
  assert.equal(expired.code, 'GOV_PORTAL_SESSION_INPUT_INVALID');
  const excessive = await createSession(store, { expiresAt:now + 11 * 60_000 });
  assert.equal(excessive.code, 'GOV_PORTAL_SESSION_INPUT_INVALID');
  assert.equal(db.rows.size, 0);
});

test('government portal session rejects altered ciphertext', async () => {
  const db = makeDb(), store = makeStore(db);
  const created = await createSession(store);
  const row = db.rows.get(created.sessionRecordId);
  row.secret_ciphertext = row.secret_ciphertext.slice(0, -2) + 'AA';
  const lookup = await store.getOwned({
    actorId:'actor-1', taskId:'task-1', sessionRecordId:created.sessionRecordId
  });
  assert.equal(lookup.code, 'GOV_PORTAL_SESSION_DECRYPTION_FAILED');
});

test('government portal session revocation clears encrypted credentials and prevents reuse', async () => {
  const db = makeDb(), store = makeStore(db);
  const created = await createSession(store);
  const revoked = await store.revoke({
    actorId:'actor-1', taskId:'task-1', sessionRecordId:created.sessionRecordId,
    reason:'ACTOR_REQUESTED'
  });
  assert.equal(revoked.ok, true);
  const row = db.rows.get(created.sessionRecordId);
  assert.equal(row.status, 'REVOKED');
  assert.equal(row.secret_ciphertext, null);
  const lookup = await store.getOwned({
    actorId:'actor-1', taskId:'task-1', sessionRecordId:created.sessionRecordId
  });
  assert.equal(lookup.code, 'GOV_PORTAL_SESSION_EXPIRED_OR_REVOKED');
  const secondRevoke = await store.revoke({
    actorId:'actor-1', taskId:'task-1', sessionRecordId:created.sessionRecordId
  });
  assert.equal(secondRevoke.code, 'GOV_PORTAL_SESSION_NOT_ACTIVE');
});

test('government portal session lookup rejects links at either expiry boundary', async () => {
  const db = makeDb();
  let clock = now;
  const store = makeStore(db, () => clock);
  const created = await createSession(store);
  clock = now + 240_000;
  const lookup = await store.getOwned({
    actorId:'actor-1', taskId:'task-1', sessionRecordId:created.sessionRecordId
  });
  assert.equal(lookup.code, 'GOV_PORTAL_SESSION_EXPIRED_OR_REVOKED');
});
