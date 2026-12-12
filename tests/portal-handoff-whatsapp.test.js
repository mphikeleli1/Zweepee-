import './legacy-session-test-adapter.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { createInterpretationEnvelope } from '../src/lib/interpretationEnvelope.js';
import { INTENT_WHITELIST } from '../src/intentLayer.js';

let sequence = 0;
function portalIntent(rawText, entities = {}) {
  const messageId = `portal-test-${++sequence}`;
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [{ intent: 'JOB_APPLICATIONS_STATUS', evidence: rawText, confidence: 0.99, entities, missing: [] }],
      active_journey_response: { is_answer: false, evidence: '', answer_value: '' }
    } },
    messageId, actorId: '27820000000', rawText, allowedIntents: INTENT_WHITELIST
  });
  assert.equal(built.ok, true);
  assert.equal(built.envelope.tasks.length, 1);
  assert.equal(built.envelope.tasks[0].intent, 'JOB_APPLICATIONS_STATUS');
  for (const [key, value] of Object.entries(entities)) assert.equal(built.envelope.tasks[0].entities[key], value);
  return { envelope: built.envelope, messageId };
}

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
  assert.equal((await engine.getSession('27820000000')).pendingAgentExecution.status, 'AWAITING_USER_PORTAL');
  const submitted = portalIntent('SUBMITTED: SARS-REF-12345', { action: 'REPORT_SUBMITTED', reference: 'SARS-REF-12345' });
  const result = await engine.handleIncomingMessage('27820000000', 'SUBMITTED: SARS-REF-12345', null, null, submitted.envelope, submitted.messageId);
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
      return { bind() { return { first: async () => row, all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 1 } }) }; } };
    }
  };
  const kv = {
    get: async () => JSON.stringify({
      pendingAgentExecution: { executionId: 'exec_portal_2', destinationId: 'SASSA' }
    }),
    put: async () => {}
  };
  const engine = new WhatsAppSessionEngine(kv, null, null, db, {});
  assert.equal((await engine.getSession('27820000000')).pendingAgentExecution.status, 'USER_REPORTED_SUBMISSION');
  const status = portalIntent('STATUS');
  const result = await engine.handleIncomingMessage('27820000000', 'STATUS', null, null, status.envelope, status.messageId);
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
