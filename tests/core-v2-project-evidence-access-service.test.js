import test from 'node:test';
import assert from 'node:assert/strict';
import { readProjectEvidence } from '../src/core/projects/projectEvidenceAccess.js';

const project = {
  projectId: 'project-1', workspaceId: 'workspace-1',
  evidenceRecords: [
    { evidenceId: 'internal-1', title: 'Site photo', kind: 'IMAGE', classification: 'INTERNAL', storageRef: 'ev:internal', sha256: 'a'.repeat(64) },
    { evidenceId: 'confidential-1', title: 'Supplier quote', kind: 'DOCUMENT', classification: 'CONFIDENTIAL', storageRef: 'ev:confidential', sha256: 'b'.repeat(64) },
    { evidenceId: 'restricted-1', title: 'Personnel file', kind: 'DOCUMENT', classification: 'RESTRICTED', storageRef: 'ev:restricted', sha256: 'c'.repeat(64) }
  ]
};
const storage = {
  async get(args) {
    return { ok: true, bytes: new Uint8Array([1, 2, 3]), byteLength: 3, contentType: 'application/pdf', sha256: args.expectedSha256 };
  }
};

test('internal evidence requires project read and reads only the registered object', async () => {
  const calls = [];
  const result = await readProjectEvidence({
    actorId: 'actor-1', project, evidenceId: 'internal-1', storage,
    authorize: async key => { calls.push(key); return key === 'project.read'; }
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ['project.read']);
  assert.equal(result.evidence.title, 'Site photo');
  assert.equal(result.evidence.storageRef, undefined);
});

test('confidential and restricted evidence require separate explicit grants', async () => {
  const denied = await readProjectEvidence({
    actorId: 'actor-1', project, evidenceId: 'confidential-1', storage,
    authorize: async key => key === 'project.read'
  });
  assert.equal(denied.code, 'PROJECT_EVIDENCE_ACCESS_NOT_AUTHORIZED');

  const allowed = await readProjectEvidence({
    actorId: 'actor-1', project, evidenceId: 'restricted-1', storage,
    authorize: async key => ['project.read', 'project.evidence.read.restricted'].includes(key)
  });
  assert.equal(allowed.ok, true);
});

test('never trusts caller-supplied object references and does not disclose missing evidence', async () => {
  let received;
  const result = await readProjectEvidence({
    actorId: 'actor-1', project, evidenceId: 'internal-1',
    storage: { async get(args) { received = args; return { ok: true, bytes: new Uint8Array(), byteLength: 0, contentType: 'text/plain', sha256: args.expectedSha256 }; } },
    authorize: async () => true
  });
  assert.equal(result.ok, true);
  assert.equal(received.storageRef, 'ev:internal');

  const missing = await readProjectEvidence({
    actorId: 'actor-1', project, evidenceId: 'missing', storage,
    authorize: async () => true
  });
  assert.equal(missing.code, 'PROJECT_EVIDENCE_NOT_FOUND');
});

test('fails closed when project read authority is absent or unavailable', async () => {
  const denied = await readProjectEvidence({ actorId: 'actor-1', project, evidenceId: 'internal-1', storage, authorize: async () => false });
  assert.equal(denied.code, 'PROJECT_ACCESS_NOT_AUTHORIZED');
  const unavailable = await readProjectEvidence({ actorId: 'actor-1', project, evidenceId: 'internal-1', storage, authorize: async () => { throw new Error('offline'); } });
  assert.equal(unavailable.code, 'PROJECT_AUTHORITY_CHECK_UNAVAILABLE');
});
