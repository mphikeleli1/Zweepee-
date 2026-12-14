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

test('WhatsApp STATUS reports user-reported references as unverified', async () => {
  const row = {
    execution_id: 'exec_portal_2', destination: 'SASSA',
    status: 'USER_REPORTED_SUBMISSION',
    user_reported_reference: 'SASSA-REF-77',
    provider_reference: null,
    evidence_json: null,
    created_at: '2026-12-08T12:00:00.000Z'
  };
  const db = {
    prepare() {
      return { bind() { return {
        first: async () => row,
        run: async () => ({ success: true, meta: { changes: 1 } })
      }; } };
    }
  };
  const kv = {
    get: async () => JSON.stringify({
      pendingAgentExecution: { executionId: 'exec_portal_2', destinationId: 'SASSA' }
    }),
    put: async () => {}
  };
  const engine = new WhatsAppSessionEngine(kv, null, null, db, {});
  const result = await engine.handleIncomingMessage('27820000000', 'STATUS');
  assert.match(result.text, /USER_REPORTED_SUBMISSION/);
  assert.match(result.text, /SASSA-REF-77/);
  assert.match(result.text, /not independently verified/);
});

test('WhatsApp ignores a reference command when no portal handoff is pending', async () => {
  const kv = { get: async () => JSON.stringify({}), put: async () => {} };
  const engine = new WhatsAppSessionEngine(kv, null, null, null, {});
  const result = await engine.handleIncomingMessage('27820000000', 'SUBMITTED: made-up-reference');
  assert.ok(result);
  assert.equal(result.execution, undefined);
});


test('an unrelated message cannot bypass a real pending authority approval checkpoint', async () => {
  let saved;
  const kv = {
    get: async () => JSON.stringify({
      pendingAgentExecution: {
        executionId: 'exec_portal_gate',
        destinationId: 'SARS',
        status: 'AWAITING_USER_APPROVAL'
      }
    }),
    put: async (_key, value) => { saved = JSON.parse(value); }
  };
  const db = { prepare() { return { bind() { return { first: async () => null, run: async () => ({ meta: { changes: 1 } }) }; } }; } };
  const engine = new WhatsAppSessionEngine(kv, null, null, db, {});
  const result = await engine.handleIncomingMessage('27820000000', 'Find me a drone specialist pilot job');
  assert.match(result.text, /awaiting your decision/i);
  assert.match(result.text, /SUBMIT/);
  assert.equal(result.execution, undefined);
  assert.equal(saved, undefined, 'the approval checkpoint is not cleared or rewritten');
});

test('CANCEL clears a pending authority approval without submitting anything', async () => {
  let saved;
  const kv = {
    get: async () => JSON.stringify({
      pendingAgentExecution: {
        executionId: 'exec_portal_cancel',
        destinationId: 'SARS',
        status: 'AWAITING_USER_APPROVAL'
      }
    }),
    put: async (_key, value) => { saved = JSON.parse(value); }
  };
  const db = { prepare() { return { bind() { return { first: async () => null, run: async () => ({ meta: { changes: 1 } }) }; } }; } };
  const engine = new WhatsAppSessionEngine(kv, null, null, db, {});
  const result = await engine.handleIncomingMessage('27820000000', 'CANCEL');
  assert.match(result.text, /approval cancelled/i);
  assert.equal(saved.pendingAgentExecution, undefined);
  assert.equal(result.execution, undefined);
});
