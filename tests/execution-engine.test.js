import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentExecutionEngine } from '../src/lib/executionEngine.js';

function fakeDb(row = null) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => row,
          run: async () => { calls.push({ sql, args }); return { meta: { changes: 1 } }; }
        };
      }};
    }
  };
}

test('universal execution requires explicit actor-bound approval and provider proof', async () => {
  const db = fakeDb();
  const engine = new AgentExecutionEngine(db, {
    idFactory: () => 'exec_test_1',
    clock: () => '2026-12-08T12:00:00.000Z'
  });
  const prepared = await engine.prepare({
    actorId: 'user_1', destination: 'DHA', action: 'SUBMIT_APPLICATION',
    payload: { form: 'BI-9', applicant: 'A Person' }, summary: 'Submit passport application'
  });
  assert.equal(prepared.status, 'AWAITING_APPROVAL');
  assert.ok(db.calls[0].sql.includes('INSERT INTO agent_executions'));
});

test('execution refuses approval for a different payload or actor', async () => {
  const payload = { form: 'BI-9' };
  const { hashExecutionPayload } = await import('../src/lib/executionEngine.js');
  const hash = await hashExecutionPayload(payload);
  const db = fakeDb({
    execution_id: 'exec_1', actor_id: 'user_1', destination: 'DHA',
    action: 'SUBMIT', status: 'AWAITING_APPROVAL', payload_json: JSON.stringify(payload),
    payload_hash: hash, expires_at: '2026-12-09T00:00:00.000Z'
  });
  const engine = new AgentExecutionEngine(db, { clock: () => '2026-12-08T12:00:00.000Z' });
  const wrongActor = await engine.executeApproved('exec_1', {
    approved: true, actorId: 'user_2', payloadHash: hash, approvedAt: '2026-12-08T12:00:00.000Z'
  });
  assert.equal(wrongActor.status, 'EXPLICIT_APPROVAL_REQUIRED');
  const wrongHash = await engine.executeApproved('exec_1', {
    approved: true, actorId: 'user_1', payloadHash: 'wrong', approvedAt: '2026-12-08T12:00:00.000Z'
  });
  assert.equal(wrongHash.status, 'APPROVAL_PAYLOAD_MISMATCH');
});

test('missing adapter and unverified provider response never become completed', async () => {
  const payload = { request: 'submit' };
  const { hashExecutionPayload } = await import('../src/lib/executionEngine.js');
  const hash = await hashExecutionPayload(payload);
  const row = {
    execution_id: 'exec_2', actor_id: 'user_2', destination: 'SARS',
    action: 'FILE_RETURN', status: 'AWAITING_APPROVAL', payload_json: JSON.stringify(payload),
    payload_hash: hash, expires_at: '2026-12-09T00:00:00.000Z'
  };
  const noAdapter = new AgentExecutionEngine(fakeDb(row), { clock: () => '2026-12-08T12:00:00.000Z' });
  const approval = { approved: true, actorId: 'user_2', payloadHash: hash, approvedAt: '2026-12-08T12:00:00.000Z' };
  assert.equal((await noAdapter.executeApproved('exec_2', approval)).status, 'PROVIDER_NOT_CONNECTED');

  const unverified = new AgentExecutionEngine(fakeDb(row), {
    clock: () => '2026-12-08T12:00:00.000Z',
    adapters: { SARS: { execute: async () => ({ success: true, completed: true }) } }
  });
  assert.equal((await unverified.executeApproved('exec_2', approval)).status, 'UNVERIFIED_PROVIDER_RESPONSE');
});


test('official portal handoff is actor-bound and creates a long-lived portal state', async () => {
  const row = {
    actor_id: 'user_3', status: 'AWAITING_APPROVAL',
    expires_at: '2026-12-08T12:10:00.000Z'
  };
  const db = fakeDb(row);
  const engine = new AgentExecutionEngine(db, { clock: () => '2026-12-08T12:00:00.000Z' });
  const denied = await engine.beginPortalHandoff('exec_3', 'other_user', 'https://www.sars.gov.za/');
  assert.equal(denied.status, 'EXECUTION_NOT_FOUND');
  const allowed = await engine.beginPortalHandoff('exec_3', 'user_3', 'https://www.sars.gov.za/');
  assert.equal(allowed.status, 'AWAITING_USER_PORTAL');
  assert.ok(db.calls[0].sql.includes("status='AWAITING_USER_PORTAL'"));
  assert.match(db.calls[0].args[1], /^2027-01-07/);
});

test('user-reported reference is never marked as provider-confirmed completion', async () => {
  const row = { actor_id: 'user_4', status: 'AWAITING_USER_PORTAL' };
  const db = fakeDb(row);
  const engine = new AgentExecutionEngine(db, { clock: () => '2026-12-08T12:00:00.000Z' });
  const result = await engine.recordUserReportedSubmission('exec_4', 'user_4', 'SARS-REF-12345');
  assert.equal(result.status, 'USER_REPORTED_SUBMISSION');
  assert.match(result.note, /not yet been independently verified/i);
  assert.ok(db.calls[0].sql.includes("status='USER_REPORTED_SUBMISSION'"));
  assert.ok(db.calls[0].sql.includes("proof_status='AWAITING_PROVIDER_VERIFICATION'"));
  assert.equal((await engine.recordUserReportedSubmission('exec_4', 'user_4', 'bad\\nref')).status, 'INVALID_PROVIDER_REFERENCE');
});


test('only a signed, fresh provider callback upgrades a user report to verified completion', async () => {
  const secret = 'test-provider-callback-secret';
  const input = {
    executionId: 'exec_callback_1',
    providerId: 'SARS_EFILING_PARTNER',
    providerReference: 'SARS-REF-900',
    confirmedAt: '2026-12-08T12:00:00.000Z',
    sourceUrl: 'https://www.sarsefiling.co.za/',
    sentAt: '2026-12-08T12:00:00.000Z'
  };
  const signed = [
    input.executionId, input.providerId, input.providerReference,
    input.confirmedAt, input.sourceUrl, input.sentAt
  ].join('|');
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(signed));
  input.signature = [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const db = fakeDb({
    actor_id: 'user_5', status: 'USER_REPORTED_SUBMISSION',
    user_reported_reference: 'SARS-REF-900', destination: 'SARS', action: 'FILE_RETURN'
  });
  const reflections = [];
  const engine = new AgentExecutionEngine(db, {
    clock: () => '2026-12-08T12:00:30.000Z',
    selfAwareness: { recordOutcome: async (actorId, event) => reflections.push({ actorId, ...event }) }
  });
  const result = await engine.confirmProviderEvidence(input, secret);
  assert.equal(result.status, 'COMPLETED');
  assert.equal(result.evidence.verification, 'SIGNED_PROVIDER_CALLBACK');
  assert.equal(reflections.length, 1);
  assert.equal(reflections[0].actorId, 'user_5');
  assert.equal(reflections[0].outcome, 'VERIFIED_COMPLETION');
  assert.equal(reflections[0].providerReference, 'SARS-REF-900');
  assert.equal(reflections[0].verified, true);
  assert.ok(db.calls[0].sql.includes("proof_status='PROVIDER_VERIFIED'"));
  const replay = await engine.confirmProviderEvidence({ ...input, signature: '0'.repeat(64) }, secret);
  assert.equal(replay.status, 'INVALID_CALLBACK_SIGNATURE');
});


test('ambiguous provider exception is marked uncertain and cannot be auto-retried', async () => {
  const payload = { request: 'submit appeal' };
  const { hashExecutionPayload } = await import('../src/lib/executionEngine.js');
  const hash = await hashExecutionPayload(payload);
  const db = fakeDb({
    execution_id: 'exec_uncertain_1', actor_id: 'user_uncertain', destination: 'CCMA',
    action: 'LODGE', status: 'AWAITING_APPROVAL', payload_json: JSON.stringify(payload),
    payload_hash: hash, expires_at: '2026-12-10T00:00:00.000Z'
  });
  const engine = new AgentExecutionEngine(db, {
    clock: () => '2026-12-09T12:00:00.000Z',
    adapters: { CCMA: { execute: async () => { throw new Error('connection lost after request'); } } }
  });
  const result = await engine.executeApproved('exec_uncertain_1', {
    approved: true,
    actorId: 'user_uncertain',
    payloadHash: hash,
    approvedAt: '2026-12-09T12:00:00.000Z'
  });
  assert.equal(result.status, 'EXECUTION_UNCERTAIN');
  assert.equal(result.executed, 'UNKNOWN');
  assert.equal(result.retryAllowed, false);
  assert.ok(db.calls.some((call) => call.sql.includes('UPDATE agent_executions SET status=?') && call.args[0] === 'EXECUTION_UNCERTAIN'));
});


test('universal destinations feed verified, definite-failure and uncertain outcomes into self-awareness', async () => {
  const { hashExecutionPayload } = await import('../src/lib/executionEngine.js');
  const payload = { form: 'application' };
  const hash = await hashExecutionPayload(payload);
  const baseRow = (destination, actorId) => ({
    execution_id: 'exec_outcome_1', actor_id: actorId, destination,
    action: 'SUBMIT_APPLICATION', status: 'AWAITING_APPROVAL',
    payload_json: JSON.stringify(payload), payload_hash: hash,
    expires_at: '2026-12-10T00:00:00.000Z'
  });
  const approval = (actorId) => ({
    approved: true, actorId, payloadHash: hash,
    approvedAt: '2026-12-09T12:00:00.000Z'
  });
  const events = [];
  const selfAwareness = {
    recordOutcome: async (actorId, event) => events.push({ actorId, ...event })
  };
  const verified = new AgentExecutionEngine(fakeDb(baseRow('DHA', 'user_dha')), {
    selfAwareness, clock: () => '2026-12-09T12:00:00.000Z',
    adapters: { DHA: { execute: async () => ({
      verified: true, completed: true,
      evidence: {
        providerReference: 'DHA-REC-77',
        confirmedAt: '2026-12-09T12:00:00.000Z',
        sourceUrl: 'https://www.dha.gov.za/receipt'
      }
    }) } }
  });
  assert.equal((await verified.executeApproved('exec_outcome_1', approval('user_dha'))).status, 'COMPLETED');

  const failed = new AgentExecutionEngine(fakeDb(baseRow('NSFAS', 'user_nsfas')), {
    selfAwareness, clock: () => '2026-12-09T12:00:00.000Z',
    adapters: { NSFAS: { execute: async () => ({ definiteFailure: true, status: 'APPLICATION_REJECTED' }) } }
  });
  assert.equal((await failed.executeApproved('exec_outcome_1', approval('user_nsfas'))).status, 'DEFINITE_PROVIDER_FAILURE');

  const uncertain = new AgentExecutionEngine(fakeDb(baseRow('CCMA', 'user_ccma')), {
    selfAwareness, clock: () => '2026-12-09T12:00:00.000Z',
    adapters: { CCMA: { execute: async () => { throw new Error('connection lost'); } } }
  });
  assert.equal((await uncertain.executeApproved('exec_outcome_1', approval('user_ccma'))).status, 'EXECUTION_UNCERTAIN');

  assert.deepEqual(events.map((event) => event.outcome), [
    'VERIFIED_COMPLETION', 'DEFINITE_FAILURE', 'OUTCOME_UNCERTAIN'
  ]);
  assert.equal(events[0].providerReference, 'DHA-REC-77');
  assert.equal(events[0].verified, true);
  assert.equal(events[1].providerReference, null);
  assert.equal(events[2].providerReference, null);
  assert.deepEqual(events.map((event) => event.destination), ['DHA', 'NSFAS', 'CCMA']);
});


test('preview mode blocks approved provider execution and records a dry-run event', async () => {
  const payload = { request: 'submit application' };
  const { hashExecutionPayload } = await import('../src/lib/executionEngine.js');
  const hash = await hashExecutionPayload(payload);
  const db = fakeDb({
    execution_id: 'exec_preview_1', actor_id: 'preview_user', destination: 'EMPLOYER',
    action: 'SUBMIT_APPLICATION', status: 'AWAITING_APPROVAL',
    payload_json: JSON.stringify(payload), payload_hash: hash,
    expires_at: '2027-01-01T00:00:00.000Z'
  });
  let providerCalls = 0;
  const originalInfo = console.info;
  const logs = [];
  console.info = (...args) => logs.push(args.join(' '));
  try {
    const engine = new AgentExecutionEngine(db, {
      clock: () => '2026-12-20T12:00:00.000Z',
      env: { DISABLE_EXTERNAL_SIDE_EFFECTS: 'true' },
      adapters: { EMPLOYER: { execute: async () => { providerCalls++; return { success: true }; } } }
    });
    const result = await engine.executeApproved('exec_preview_1', {
      approved: true, actorId: 'preview_user', payloadHash: hash,
      approvedAt: '2026-12-20T12:00:00.000Z'
    });
    assert.equal(providerCalls, 0);
    assert.equal(result.status, 'PREVIEW_SIDE_EFFECT_BLOCKED');
    assert.equal(result.dryRun, true);
    assert.equal(result.action, 'agent_execution.execute_approved');
    assert.equal(db.calls.length, 0);
    assert.equal(logs.some((line) =>
      line.includes('[mrai-preview-dry-run]') &&
      line.includes('"action":"agent_execution.execute_approved"') &&
      line.includes('"outcome":"DRY_RUN"')
    ), true);
  } finally {
    console.info = originalInfo;
  }
});
