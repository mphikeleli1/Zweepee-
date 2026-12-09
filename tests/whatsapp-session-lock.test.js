import test from 'node:test';
import assert from 'node:assert/strict';
import { withWhatsAppSessionLock } from '../src/whatsapp/sessionLock.js';

function lockDb() {
  let lock = null;
  return {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.includes('INSERT INTO whatsapp_session_locks')) {
                const [sender, token, expiresAt, acquiredAt, now] = args;
                if (!lock || lock.expiresAt <= now) {
                  lock = { sender, token, expiresAt, acquiredAt };
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              if (sql.startsWith('DELETE FROM whatsapp_session_locks')) {
                const [sender, token] = args;
                if (lock?.sender === sender && lock?.token === token) {
                  lock = null;
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              throw new Error('Unexpected SQL');
            }
          };
        }
      };
    }
  };
}

test('messages from one sender are serialized across concurrent handlers', async () => {
  const db = lockDb();
  let active = 0;
  let maximumActive = 0;
  const work = async () => {
    active++;
    maximumActive = Math.max(maximumActive, active);
    await new Promise(resolve => setTimeout(resolve, 25));
    active--;
  };
  await Promise.all([
    withWhatsAppSessionLock(db, '27820000000', work, { waitMs: 500, retryMs: 2 }),
    withWhatsAppSessionLock(db, '27820000000', work, { waitMs: 500, retryMs: 2 })
  ]);
  assert.equal(maximumActive, 1);
});

test('session lock is released after a handler throws', async () => {
  const db = lockDb();
  await assert.rejects(
    withWhatsAppSessionLock(db, '27820000001', async () => { throw new Error('handler failed'); }),
    /handler failed/
  );
  const result = await withWhatsAppSessionLock(db, '27820000001', async () => 'recovered');
  assert.equal(result, 'recovered');
});
