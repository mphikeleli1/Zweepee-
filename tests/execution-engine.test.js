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

test('caller-supplied actor and payload claims cannot bypass the central approval ledger', async () => {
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
  assert.equal(wrongActor.status, 'EXACT_APPROVAL_REQUIRED');
  const wrongHash = await engine.executeApproved('exec_1', {
    approved: true, actorId: 'user_1', payloadHash: 'wrong', approvedAt: '2026-12-08T12:00:00.000Z'
  });
  assert.equal(wrongHash.status, 'EXACT_APPROVAL_REQUIRED');
});

test('stale approval rejection cannot overwrite a concurrent execution claim', async () => {
  const payload = { request: 'submit' };
  const { hashExecutionPayload } = await import('../src/lib/executionEngine.js');
  const hash = await hashExecutionPayload(payload);
  const db = fakeDb({
    execution_id: 'exec_race_1', actor_id: '27820000000', destination: 'SARS',
    action: 'SUBMIT_OR_LODGE', status: 'AWAITING_APPROVAL',
    payload_json: JSON.stringify(payload), payload_hash: hash,
    expires_at: '2026-12-13T00:00:00.000Z'
  });
  const engine = new AgentExecutionEngine(db, { clock: () => '2026-12-12T12:00:00.000Z' });
  const result = await engine.executeApproved('exec_race_1', {
    approved: true, actorId: '27820000000', payloadHash: '0'.repeat(64),
    approvedAt: '2026-12-12T12:00:00.000Z',
    actionApprovalLock: {
      domain: 'OFFICIAL_SUBMISSION', action: 'SUBMIT_OR_LODGE',
      resourceId: 'exec_race_1', payloadHash: hash,
      expiresAt: Date.parse('2026-12-13T00:00:00.000Z')
    }
  });
  assert.equal(result.status, 'APPROVAL_PAYLOAD_MISMATCH');
  const statusUpdate = db.calls.find(call => call.sql.includes('UPDATE agent_executions SET status=?'));
  assert.ok(statusUpdate.sql.includes('AND status=?'));
  assert.equal(statusUpdate.args.at(-1), 'AWAITING_APPROVAL');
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
  assert.equal((await noAdapter.executeApproved('exec_2', approval)).status, 'EXACT_APPROVAL_REQUIRED');

  const unverified = new AgentExecutionEngine(fakeDb(row), {
    clock: () => '2026-12-08T12:00:00.000Z',
    adapters: { SARS: { execute: async () => ({ success: true, completed: true }) } }
  });
  let adapterCalled = false;
  const guarded = new AgentExecutionEngine(fakeDb(row), {
    clock: () => '2026-12-08T12:00:00.000Z',
    adapters: { SARS: { execute: async () => { adapterCalled = true; return ({ success: true, completed: true }); } } }
  });
  assert.equal((await guarded.executeApproved('exec_2', approval)).status, 'EXACT_APPROVAL_REQUIRED');
  assert.equal(adapterCalled, false);
});


test('official portal handoff requires prior approval and cannot renew or retarget an existing handoff', async () => {
  const unapprovedDb = fakeDb({
    actor_id: 'user_3', status: 'AWAITING_APPROVAL',
    expires_at: '2026-12-08T12:10:00.000Z', portal_url: null
  });
  const engine = new AgentExecutionEngine(unapprovedDb, { clock: () => '2026-12-08T12:00:00.000Z' });
  const wrongActor = await engine.beginPortalHandoff('exec_3', 'other_user', 'https://www.sars.gov.za/');
  assert.equal(wrongActor.status, 'EXECUTION_NOT_FOUND');
  const unapproved = await engine.beginPortalHandoff('exec_3', 'user_3', 'https://www.sars.gov.za/');
  assert.equal(unapproved.status, 'NOT_ELIGIBLE_FOR_PORTAL_HANDOFF');
  assert.equal(unapprovedDb.calls.length, 0);

  const approvedDb = fakeDb({
    actor_id: 'user_3', status: 'APPROVED',
    expires_at: '2026-12-08T12:10:00.000Z', portal_url: null
  });
  const approvedEngine = new AgentExecutionEngine(approvedDb, { clock: () => '2026-12-08T12:00:00.000Z' });
  const allowed = await approvedEngine.beginPortalHandoff('exec_3', 'user_3', 'https://www.sars.gov.za/');
  assert.equal(allowed.status, 'AWAITING_USER_PORTAL');
  assert.ok(approvedDb.calls[0].sql.includes("status='APPROVED'"));
  assert.match(approvedDb.calls[0].args[1], /^2027-01-07/);

  const existingDb = fakeDb({
    actor_id: 'user_3', status: 'AWAITING_USER_PORTAL',
    expires_at: '2027-01-07T12:00:00.000Z', portal_url: 'https://www.sars.gov.za/'
  });
  const existingEngine = new AgentExecutionEngine(existingDb, { clock: () => '2026-12-08T12:00:00.000Z' });
  const reused = await existingEngine.beginPortalHandoff('exec_3', 'user_3', 'https://www.sars.gov.za/');
  assert.equal(reused.reused, true);
  assert.equal(existingDb.calls.length, 0);
  const retargeted = await existingEngine.beginPortalHandoff('exec_3', 'user_3', 'https://evil.example/');
  assert.equal(retargeted.status, 'PORTAL_HANDOFF_ALREADY_BOUND');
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


test('legacy caller approval cannot reach a provider adapter', async () => {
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
  assert.equal(result.status, 'EXACT_APPROVAL_REQUIRED');
  assert.equal(result.executed, false);
  assert.equal(db.calls.some((call) => call.sql.includes('UPDATE agent_executions SET status=?') && call.args[0] === 'EXECUTION_UNCERTAIN'), false);
});


test('universal destinations fail closed until their exact central approval integration exists', async () => {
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
  assert.equal((await verified.executeApproved('exec_outcome_1', approval('user_dha'))).status, 'EXACT_APPROVAL_REQUIRED');

  const failed = new AgentExecutionEngine(fakeDb(baseRow('NSFAS', 'user_nsfas')), {
    selfAwareness, clock: () => '2026-12-09T12:00:00.000Z',
    adapters: { NSFAS: { execute: async () => ({ definiteFailure: true, status: 'APPLICATION_REJECTED' }) } }
  });
  assert.equal((await failed.executeApproved('exec_outcome_1', approval('user_nsfas'))).status, 'EXACT_APPROVAL_REQUIRED');

  const uncertain = new AgentExecutionEngine(fakeDb(baseRow('CCMA', 'user_ccma')), {
    selfAwareness, clock: () => '2026-12-09T12:00:00.000Z',
    adapters: { CCMA: { execute: async () => { throw new Error('connection lost'); } } }
  });
  assert.equal((await uncertain.executeApproved('exec_outcome_1', approval('user_ccma'))).status, 'EXACT_APPROVAL_REQUIRED');

  assert.deepEqual(events, []);
});


test('official submission consumes its exact approval and claims execution in one D1 batch', async () => {
  const { hashExecutionPayload } = await import('../src/lib/executionEngine.js');
  const payload = { application: 'prepared-pack', version: 3 };
  const payloadHash = await hashExecutionPayload(payload);
  const row = {
    execution_id: 'exec_atomic_1', actor_id: '27820000001', destination: 'DHA',
    action: 'SUBMIT_OR_LODGE', status: 'AWAITING_APPROVAL',
    payload_json: JSON.stringify(payload), payload_hash: payloadHash,
    expires_at: '2026-12-13T00:00:00.000Z'
  };
  const batches = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        return {
          first: async () => sql.includes('SELECT * FROM agent_executions') ? row : null,
          run: async () => ({ meta: { changes: 1 } }),
          sql, args
        };
      }};
    },
    async batch(statements) {
      batches.push(statements);
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const clock = () => '2026-12-12T08:00:00.000Z';
  const engine = new AgentExecutionEngine(db, { clock });
  const result = await engine.executeApproved('exec_atomic_1', {
    approved: true, actorId: row.actor_id, payloadHash,
    approvedAt: clock(),
    actionApprovalLock: {
      domain: 'OFFICIAL_SUBMISSION', action: 'SUBMIT_OR_LODGE',
      resourceId: row.execution_id, payloadHash,
      expiresAt: Date.parse('2026-12-12T08:10:00.000Z')
    }
  });
  assert.equal(result.status, 'PROVIDER_NOT_CONNECTED');
  assert.equal(result.approved, true);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 3);
  assert.match(batches[0][0].sql, /EXISTS\s*\(\s*SELECT 1 FROM mrai_action_approval_locks/i);
  assert.match(batches[0][1].sql, /INSERT INTO mrai_action_approval_tombstones/i);
  assert.match(batches[0][1].sql, /'CONSUMED'/i);
  assert.match(batches[0][2].sql, /DELETE FROM mrai_action_approval_locks/i);
  assert.match(batches[0][2].sql, /mrai_action_approval_tombstones/i);
  assert.equal(batches[0][0].args[16], Date.parse(clock()));
  assert.equal(batches[0][1].args[0], Date.parse(clock()));
  assert.equal(batches[0][2].args[6], Date.parse(clock()));
});

test('official submission refuses a missing or mismatched central approval without changing execution', async () => {
  const { hashExecutionPayload } = await import('../src/lib/executionEngine.js');
  const payload = { application: 'prepared-pack' };
  const payloadHash = await hashExecutionPayload(payload);
  const row = {
    execution_id: 'exec_atomic_2', actor_id: '27820000001', destination: 'DHA',
    action: 'SUBMIT_OR_LODGE', status: 'AWAITING_APPROVAL',
    payload_json: JSON.stringify(payload), payload_hash: payloadHash,
    expires_at: '2026-12-13T00:00:00.000Z'
  };
  let batchCalls = 0;
  const db = {
    prepare(sql) { return { bind() { return { first: async () => row, run: async () => ({ meta: { changes: 1 } }) }; } }; },
    async batch() { batchCalls++; return [{ meta: { changes: 0 } }, { meta: { changes: 0 } }, { meta: { changes: 0 } }]; }
  };
  const engine = new AgentExecutionEngine(db, { clock: () => '2026-12-12T08:00:00.000Z' });
  const wrongAction = await engine.executeApproved(row.execution_id, {
    approved: true, actorId: row.actor_id, payloadHash,
    approvedAt: '2026-12-12T08:00:00.000Z',
    actionApprovalLock: {
      domain: 'OFFICIAL_SUBMISSION', action: 'DELETE_ACCOUNT',
      resourceId: row.execution_id, payloadHash,
      expiresAt: Date.parse('2026-12-12T08:10:00.000Z')
    }
  });
  assert.equal(wrongAction.status, 'EXACT_APPROVAL_REQUIRED');
  assert.equal(batchCalls, 0);

  const result = await engine.executeApproved(row.execution_id, {
    approved: true, actorId: row.actor_id, payloadHash,
    approvedAt: '2026-12-12T08:00:00.000Z',
    actionApprovalLock: {
      domain: 'OFFICIAL_SUBMISSION', action: 'SUBMIT_OR_LODGE',
      resourceId: row.execution_id, payloadHash,
      expiresAt: Date.parse('2026-12-12T08:10:00.000Z')
    }
  });
  assert.equal(result.status, 'EXACT_APPROVAL_NOT_CLAIMED');
  assert.equal(batchCalls, 1);
});
