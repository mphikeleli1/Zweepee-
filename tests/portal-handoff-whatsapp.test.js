import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

test('WhatsApp captures a user-reported provider reference without claiming verification', async () => {
  const row = { execution_id: 'exec_portal_1', actor_id: '27820000000', status: 'AWAITING_USER_PORTAL' };
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => row,
            run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
          };
        }
      };
    }
  };
  let saved;
  const kv = {
    get: async () => JSON.stringify({
      pendingAgentExecution: {
        executionId: 'exec_portal_1',
        destinationId: 'SARS',
        status: 'AWAITING_USER_PORTAL'
      }
    }),
    put: async (_key, value) => { saved = JSON.parse(value); }
  };
  const engine = new WhatsAppSessionEngine(kv, null, null, db, {});
  const result = await engine.handleIncomingMessage('27820000000', 'SUBMITTED: SARS-REF-12345');
  assert.equal(result.execution.status, 'USER_REPORTED_SUBMISSION');
  assert.match(result.text, /user-reported, not authority-verified/i);
  assert.equal(saved.pendingAgentExecution.userReportedReference, 'SARS-REF-12345');
  assert.ok(writes[0].sql.includes("proof_status='AWAITING_PROVIDER_VERIFICATION'"));
});

test('WhatsApp rejects a reference command when no portal handoff is pending', async () => {
  const kv = { get: async () => JSON.stringify({}), put: async () => {} };
  const engine = new WhatsAppSessionEngine(kv, null, null, null, {});
  const result = await engine.handleIncomingMessage('27820000000', 'SUBMITTED: made-up-reference');
  assert.ok(result);
  assert.equal(result.execution, undefined);
});
