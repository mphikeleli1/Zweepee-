import test from 'node:test';
import assert from 'node:assert/strict';
import { reserveActionApproval, consumeActionApproval, releaseActionApproval, hashApprovalPayload, consumeActionApprovalWithMutation, releaseActionApprovalWithMutation, reserveActionApprovalWithMutation } from '../src/lib/approvalLedger.js';

function lockDb() {
  const rows = new Map();
  const tombstones = new Map();
  const statements = [];
  const db = {
    rows,
    tombstones,
    statements,
    prepare(sql) {
      return {
        bind(...args) {
          const statement = {
            sql,
            args,
            async run() {
              if (sql.includes('INSERT INTO mrai_action_approval_locks')) {
                const [userId, approvalId, domain, action, resourceId, payloadHash, expiresAt, createdAt] = args;
                if (tombstones.has(approvalId)) return { meta: { changes: 0 } };
                if ([...rows.values()].some((row) => row.approvalId === approvalId && row.userId !== userId)) return { meta: { changes: 0 } };
                const existing = rows.get(userId);
                const sameLiveReservation = existing &&
                  existing.approvalId === approvalId && existing.domain === domain &&
                  existing.action === action && existing.resourceId === resourceId &&
                  existing.payloadHash === payloadHash && existing.expiresAt === expiresAt &&
                  existing.expiresAt > createdAt;
                if (existing && existing.expiresAt > createdAt && !sameLiveReservation) return { meta: { changes: 0 } };
                rows.set(userId, { userId, approvalId, domain, action, resourceId, payloadHash, expiresAt, createdAt });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('INSERT INTO mrai_action_approval_tombstones') && args.length === 3) {
                const [terminalAt, userId, expiredBefore] = args;
                const row = rows.get(userId);
                if (!row || row.expiresAt > expiredBefore || tombstones.has(row.approvalId)) return { meta: { changes: 0 } };
                tombstones.set(row.approvalId, { ...row, terminalState: 'EXPIRED', terminalAt });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('INSERT INTO mrai_action_approval_tombstones')) {
                const [terminalState, terminalAt, userId, approvalId, domain, action, resourceId, payloadHash, requireBefore] = args;
                const row = rows.get(userId);
                if (!row || row.approvalId !== approvalId || row.domain !== domain ||
                    row.action !== action || row.resourceId !== resourceId || row.payloadHash !== payloadHash ||
                    (requireBefore !== undefined && row.expiresAt <= requireBefore) || tombstones.has(approvalId)) {
                  return { meta: { changes: 0 } };
                }
                tombstones.set(approvalId, { ...row, terminalState, terminalAt });
                return { meta: { changes: 1 } };
              }
              if (sql.includes('DELETE FROM mrai_action_approval_locks')) {
                if (sql.includes("terminal_state = 'EXPIRED'")) {
                  const [userId, now] = args;
                  let removed = 0;
                  const row = rows.get(userId);
                  if (row && row.expiresAt <= now && tombstones.get(row.approvalId)?.terminalState === 'EXPIRED') {
                    rows.delete(userId);
                    removed = 1;
                  }
                  return { meta: { changes: removed } };
                }
                const [userId, approvalId, domain, action, resourceId, payloadHash] = args;
                const hasExpiry = args.length === 15;
                const now = hasExpiry ? args[6] : null;
                const terminalState = args[hasExpiry ? 13 : 12];
                const terminalAt = args[hasExpiry ? 14 : 13];
                const row = rows.get(userId);
                const tombstone = tombstones.get(approvalId);
                if (!row || row.approvalId !== approvalId || row.domain !== domain ||
                    row.action !== action || row.resourceId !== resourceId || row.payloadHash !== payloadHash ||
                    (hasExpiry && row.expiresAt <= now) || !tombstone ||
                    tombstone.terminalState !== terminalState || tombstone.terminalAt !== terminalAt ||
                    tombstone.payloadHash !== payloadHash) return { meta: { changes: 0 } };
                rows.delete(userId);
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            },
            async first() { return null; }
          };
          statements.push({ sql, args });
          return statement;
        }
      };
    },
    async batch(batchStatements) {
      const results = [];
      for (const statement of batchStatements) results.push(await statement.run());
      return results;
    }
  };
  return db;
}

test('only one live approval reservation can exist per actor across capabilities', async () => {
  const db = lockDb();
  const hash = await hashApprovalPayload({ to: '27820000000', text: 'exact message' });
  const first = await reserveActionApproval(db, {
    userId: '27820000000@c.us', approvalId: 'sentinel-1', domain: 'SENTINEL',
    action: 'SEND_MESSAGE', resourceId: 'MSG-1', payloadHash: hash,
    expiresAt: 2000, now: 1000
  });
  const competing = await reserveActionApproval(db, {
    userId: '27820000000', approvalId: 'execution-1', domain: 'UNIVERSAL_EXECUTION',
    action: 'gmail.send', resourceId: 'execution-1', payloadHash: 'b'.repeat(64),
    expiresAt: 3000, now: 1001
  });
  assert.equal(first, true);
  assert.equal(competing, false);
  assert.equal(db.rows.get('27820000000').approvalId, 'sentinel-1');
});

test('approval consumption requires exact actor, capability, resource, hash and unexpired window', async () => {
  const db = lockDb();
  await reserveActionApproval(db, {
    userId: '27820000001', approvalId: 'execution-2', domain: 'UNIVERSAL_EXECUTION',
    action: 'gmail.send', resourceId: 'execution-2', payloadHash: 'a'.repeat(64),
    expiresAt: 5000, now: 1000
  });
  assert.equal(await consumeActionApproval(db, {
    userId: '27820000001', approvalId: 'execution-2', domain: 'SENTINEL', action: 'gmail.send',
    resourceId: 'execution-2', payloadHash: 'a'.repeat(64), now: 2000
  }), null);
  assert.equal(await consumeActionApproval(db, {
    userId: '27820000001', approvalId: 'execution-2', domain: 'UNIVERSAL_EXECUTION', action: 'gmail.send',
    resourceId: 'another-execution', payloadHash: 'a'.repeat(64), now: 2000
  }), null);
  assert.equal(await consumeActionApproval(db, {
    userId: '27820000001', approvalId: 'execution-2', domain: 'UNIVERSAL_EXECUTION', action: 'gmail.send',
    resourceId: 'execution-2', payloadHash: 'b'.repeat(64), now: 2000
  }), null);
  assert.equal(await consumeActionApproval(db, {
    userId: '27820000001', approvalId: 'execution-2', domain: 'UNIVERSAL_EXECUTION', action: 'gmail.delete',
    resourceId: 'execution-2', payloadHash: 'a'.repeat(64), now: 2000
  }), null);
  assert.ok(await consumeActionApproval(db, {
    userId: '27820000001', approvalId: 'execution-2', domain: 'UNIVERSAL_EXECUTION', action: 'gmail.send',
    resourceId: 'execution-2', payloadHash: 'a'.repeat(64), now: 4999
  }));
  assert.equal(db.rows.size, 0);
  assert.equal(db.tombstones.get('execution-2')?.terminalState, 'CONSUMED');
  assert.equal(await reserveActionApproval(db, {
    userId: '27820000001', approvalId: 'execution-2', domain: 'UNIVERSAL_EXECUTION',
    action: 'gmail.send', resourceId: 'execution-2', payloadHash: 'a'.repeat(64),
    expiresAt: 6000, now: 5000
  }), false);
});

test('expired reservation can be replaced but an active reservation cannot be overwritten', async () => {
  const db = lockDb();
  const reserve = (approvalId, now) => reserveActionApproval(db, {
    userId: '27820000002', approvalId, domain: 'SENTINEL', action: 'SEND_MESSAGE',
    resourceId: approvalId, payloadHash: 'e'.repeat(64), expiresAt: now + 100, now
  });
  assert.equal(await reserve('old', 1000), true);
  assert.equal(await reserve('new-too-early', 1050), false);
  assert.equal(await reserve('new-after-expiry', 1100), true);
  assert.equal(db.rows.get('27820000002').approvalId, 'new-after-expiry');
  assert.equal(db.tombstones.get('old')?.terminalState, 'EXPIRED');
  assert.equal(await reserve('old', 1200), false);
});

test('release requires exact actor, approval, domain, action, resource and payload hash', async () => {
  const db = lockDb();
  await reserveActionApproval(db, {
    userId: '27820000003', approvalId: 'a1', domain: 'SENTINEL',
    action: 'SEND_MESSAGE', resourceId: 'r1', payloadHash: 'c'.repeat(64),
    expiresAt: 5000, now: 1000
  });
  const exact = {
    userId: '27820000003', approvalId: 'a1', domain: 'SENTINEL',
    action: 'SEND_MESSAGE', resourceId: 'r1', payloadHash: 'c'.repeat(64)
  };
  assert.equal(await releaseActionApproval(db, { ...exact, approvalId: 'wrong-id' }), false);
  assert.equal(await releaseActionApproval(db, { ...exact, action: 'DELETE_ACCOUNT' }), false);
  assert.equal(await releaseActionApproval(db, { ...exact, resourceId: 'other-resource' }), false);
  assert.equal(await releaseActionApproval(db, { ...exact, payloadHash: 'd'.repeat(64) }), false);
  assert.equal(await releaseActionApproval(db, exact), true);
  assert.equal(db.rows.size, 0);
  assert.equal(db.tombstones.get('a1')?.terminalState, 'RELEASED');
  assert.equal(await reserveActionApproval(db, {
    userId: '27820000003', approvalId: 'a1', domain: 'SENTINEL', action: 'SEND_MESSAGE',
    resourceId: 'r1', payloadHash: 'c'.repeat(64), expiresAt: 6000, now: 2000
  }), false);
});

test('actor canonicalisation accepts individual WhatsApp JIDs and E.164 numbers but rejects malformed or group IDs', async () => {
  const db = lockDb();
  const hash = await hashApprovalPayload({ action: 'send' });
  assert.equal(await reserveActionApproval(db, {
    userId: '27820000004@s.whatsapp.net', approvalId: 'jid', domain: 'SENTINEL',
    action: 'SEND_MESSAGE', resourceId: 'r1', payloadHash: hash, expiresAt: 5000, now: 1000
  }), true);
  assert.equal(await consumeActionApproval(db, {
    userId: '+27820000004', approvalId: 'jid', domain: 'SENTINEL',
    action: 'SEND_MESSAGE', resourceId: 'r1', payloadHash: hash, now: 2000
  }) !== null, true);
  await assert.rejects(reserveActionApproval(db, {
    userId: 'not-a-phone-27820000004', approvalId: 'bad', domain: 'SENTINEL',
    action: 'SEND_MESSAGE', resourceId: 'r2', payloadHash: hash, expiresAt: 5000, now: 1000
  }), /INVALID_APPROVAL_ACTOR_ID/);
  await assert.rejects(reserveActionApproval(db, {
    userId: '27820000004@g.us', approvalId: 'group', domain: 'SENTINEL',
    action: 'SEND_MESSAGE', resourceId: 'r3', payloadHash: hash, expiresAt: 5000, now: 1000
  }), /INVALID_APPROVAL_ACTOR_ID/);
});


test('same exact live approval reservation can be resumed after an interrupted claim', async () => {
  const db = lockDb();
  const args = {
    userId: '27820000009', approvalId: 'exec-recovery', domain: 'OFFICIAL_SUBMISSION',
    action: 'SUBMIT_OR_LODGE', resourceId: 'exec-recovery', payloadHash: 'a'.repeat(64),
    expiresAt: 9000
  };
  assert.equal(await reserveActionApproval(db, { ...args, now: 1000 }), true);
  assert.equal(await reserveActionApproval(db, { ...args, now: 2000 }), true);
  assert.equal(db.rows.get('27820000009').approvalId, 'exec-recovery');
  assert.equal(db.rows.get('27820000009').createdAt, 2000);
  assert.equal(await reserveActionApproval(db, {
    ...args, action: 'DIFFERENT_ACTION', now: 2001
  }), false);
});

test('approval reservations and consumption reject missing or malformed payload hashes', async () => {
  const db = lockDb();
  const base = {
    userId: '27820000010', approvalId: 'hash-required', domain: 'SENTINEL',
    action: 'SEND_MESSAGE', resourceId: 'message-1', expiresAt: 5000, now: 1000
  };
  await assert.rejects(reserveActionApproval(db, { ...base, payloadHash: undefined }), /payloadHash/);
  await assert.rejects(reserveActionApproval(db, { ...base, payloadHash: 'not-a-hash' }), /payloadHash/);
  await assert.rejects(consumeActionApproval(db, {
    ...base, payloadHash: undefined
  }), /payloadHash/);
  await assert.rejects(consumeActionApproval(db, {
    ...base, payloadHash: 'f'.repeat(63)
  }), /payloadHash/);
  assert.equal(db.rows.size, 0);
});


test('food delivery recovery uses a dedicated exact-action approval domain', async () => {
  const db = lockDb();
  const payload = {
    orderId: 'food-order-123',
    providerId: 'picup',
    quoteId: 'picup-quote-456',
    amountCents: 8250,
    currency: 'ZAR',
    expiresAt: 9000
  };
  const payloadHash = await hashApprovalPayload(payload);
  const approval = {
    userId: '27820000004',
    approvalId: 'food-recovery-approval-1',
    domain: 'FOOD_DELIVERY_RECOVERY',
    action: 'APPROVE_REPLACEMENT_COURIER_QUOTE',
    resourceId: payload.orderId,
    payloadHash,
    expiresAt: 8000,
    now: 1000
  };
  assert.equal(await reserveActionApproval(db, approval), true);
  assert.equal(await consumeActionApproval(db, {
    ...approval, domain: 'RESTAURANT_MENU', now: 2000
  }), null);
  assert.ok(await consumeActionApproval(db, { ...approval, now: 2000 }));
  assert.equal(db.tombstones.get(approval.approvalId)?.domain, 'FOOD_DELIVERY_RECOVERY');
  assert.equal(await reserveActionApproval(db, { ...approval, approvalId: 'food-recovery-approval-2', now: 3000 }), true);
});


test('recovery approval consumption and domain transition share one atomic batch', async () => {
  const calls = [];
  const db = {
    prepare(sql) {
      return { sql, bind(...args) { return { sql, args }; } };
    },
    async batch(statements) {
      calls.push(statements);
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const args = {
    userId: '+27820000011', approvalId: 'recovery-atomic-approval',
    domain: 'FOOD_DELIVERY_RECOVERY', action: 'APPROVE_REPLACEMENT_COURIER_QUOTE',
    resourceId: 'food-order-123', payloadHash: 'a'.repeat(64),
    expiresAt: 9000, now: 5000,
    guardSql: "SELECT 1 FROM restaurant_food_delivery_recovery_quotes WHERE approval_id=? AND offer_state='PENDING_APPROVAL'",
    guardArgs: ['recovery-atomic-approval'],
    mutationStatement: db.prepare("UPDATE restaurant_food_delivery_recovery_quotes SET offer_state='APPROVED' WHERE approval_id=? AND EXISTS (SELECT 1 FROM mrai_action_approval_tombstones WHERE terminal_state='CONSUMED')").bind('recovery-atomic-approval')
  };
  assert.equal(await consumeActionApprovalWithMutation(db, args), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 3);
  assert.match(calls[0][0].sql, /AND EXISTS \(SELECT 1 FROM restaurant_food_delivery_recovery_quotes/);
  assert.match(calls[0][1].sql, /DELETE FROM mrai_action_approval_locks/);
  assert.match(calls[0][2].sql, /mrai_action_approval_tombstones/);
});

test('recovery approval release and decline transition share one atomic batch', async () => {
  const calls = [];
  const db = {
    prepare(sql) { return { sql, bind(...args) { return { sql, args }; } }; },
    async batch(statements) {
      calls.push(statements);
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const args = {
    userId: '27820000012', approvalId: 'recovery-decline-approval',
    domain: 'FOOD_DELIVERY_RECOVERY', action: 'APPROVE_REPLACEMENT_COURIER_QUOTE',
    resourceId: 'food-order-456', payloadHash: 'b'.repeat(64), now: 6000,
    guardSql: "SELECT 1 FROM restaurant_food_delivery_recovery_quotes WHERE approval_id=? AND offer_state='PENDING_APPROVAL'",
    guardArgs: ['recovery-decline-approval'],
    mutationStatement: db.prepare("UPDATE restaurant_food_delivery_recovery_quotes SET offer_state='DECLINED' WHERE approval_id=? AND EXISTS (SELECT 1 FROM mrai_action_approval_tombstones WHERE terminal_state='RELEASED')").bind('recovery-decline-approval')
  };
  assert.equal(await releaseActionApprovalWithMutation(db, args), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].length, 3);
  assert.match(calls[0][0].sql, /terminal_state/);
  assert.match(calls[0][2].sql, /terminal_state='RELEASED'/);
});


test('approval reservation and its recovery offer are created in the same D1 transaction', async () => {
  const batches = [];
  const db = {
    prepare(sql) { return { sql, bind(...args) { return { sql, args }; } }; },
    async batch(statements) {
      batches.push(statements);
      return statements.map((_, index) => ({ meta: { changes: index < 2 ? 0 : 1 } }));
    }
  };
  const result = await reserveActionApprovalWithMutation(db, {
    userId: '+27820000013', approvalId: 'recovery-create-approval',
    domain: 'FOOD_DELIVERY_RECOVERY', action: 'APPROVE_REPLACEMENT_COURIER_QUOTE',
    resourceId: 'food-order-789', payloadHash: 'c'.repeat(64),
    expiresAt: 9000, now: 5000,
    guardSql: "SELECT 1 FROM restaurant_orders WHERE order_id=? AND recovery_quote_state='PROCESSING'",
    guardArgs: ['food-order-789'],
    mutationStatements: [
      db.prepare("INSERT INTO restaurant_food_delivery_recovery_quotes (approval_id) SELECT ? WHERE EXISTS (SELECT 1 FROM mrai_action_approval_locks WHERE approval_id=?)").bind('recovery-create-approval','recovery-create-approval'),
      db.prepare("UPDATE restaurant_orders SET recovery_quote_state='OFFERED' WHERE order_id=? AND EXISTS (SELECT 1 FROM restaurant_food_delivery_recovery_quotes WHERE approval_id=?)").bind('food-order-789','recovery-create-approval')
    ]
  });
  assert.equal(result, true);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 5);
  assert.match(batches[0][2].sql, /INSERT INTO mrai_action_approval_locks/);
  assert.match(batches[0][3].sql, /mrai_action_approval_locks/);
  assert.match(batches[0][4].sql, /recovery_quote_state='OFFERED'/);
});
