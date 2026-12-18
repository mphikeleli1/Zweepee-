import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectRecord, applyProjectCommand } from '../src/core/projects/projectDomain.js';

const actorId = 'project-owner';
const makeProject = () => createProjectRecord({
  projectId: 'procurement-project', workspaceId: 'workspace-1',
  ownerActorId: actorId, profileId: 'construction_project_practice',
  name: 'Community hall', objective: 'Deliver the approved community hall', now: 100
}).project;
const apply = (project, type, extra = {}, options = {}) => applyProjectCommand({
  project,
  command: {
    commandId: options.commandId || `command-${project.version + 1}`,
    expectedVersion: project.version, type, ...extra
  },
  context: {
    actorId, authorize: async () => true,
    ...(options.verifyApproval ? { verifyApproval: options.verifyApproval } : {})
  },
  now: 200 + project.version
});
const evidence = {
  evidenceId: 'quote-document-1', title: 'Supplier quotation',
  kind: 'DOCUMENT', storageRef: 'r2-object-1',
  sha256: 'a'.repeat(64), classification: 'CONFIDENTIAL'
};

test('registers evidence metadata without accepting document bytes or public URLs', async () => {
  let project = makeProject();
  let result = await apply(project, 'EVIDENCE_REGISTER', { evidence });
  assert.equal(result.ok, true);
  project = result.project;
  assert.equal(project.evidenceRecords[0].sha256, 'a'.repeat(64));
  assert.equal(project.evidenceRecords[0].classification, 'CONFIDENTIAL');
  const invalid = await apply(project, 'EVIDENCE_REGISTER', {
    evidence: { ...evidence, evidenceId: 'bad-evidence', storageRef: 'https://example.com/file' }
  });
  assert.equal(invalid.code, 'PROJECT_EVIDENCE_INVALID');
});

test('procurement request, supplier bid and award proposal follow a controlled evidence-backed sequence', async () => {
  let project = makeProject();
  let result = await apply(project, 'EVIDENCE_REGISTER', { evidence });
  assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'PROCUREMENT_REQUEST_CREATE', {
    request: {
      requestId: 'request-1', title: 'Cement supply',
      specification: 'Cement meeting the approved project specification',
      quantity: 120, requiredByAt: 5000
    }
  });
  assert.equal(result.ok, true); project = result.project;
  assert.equal(project.procurementRequests[0].status, 'DRAFT');
  result = await apply(project, 'PROCUREMENT_BID_RECORD', {
    bid: {
      bidId: 'bid-1', requestId: 'request-1', supplierRef: 'supplier-1',
      amountMinor: 875000, currency: 'ZAR', evidenceRef: 'quote-document-1'
    }
  });
  assert.equal(result.ok, true); project = result.project;
  assert.equal(project.procurementBids[0].amountMinor, 875000);
  result = await apply(project, 'PROCUREMENT_AWARD_PROPOSE', {
    award: {
      awardId: 'award-1', requestId: 'request-1',
      bidId: 'bid-1', approvalRef: 'approval-1'
    }
  });
  assert.equal(result.code, 'PROJECT_APPROVAL_VERIFICATION_REQUIRED');
  result = await apply(project, 'PROCUREMENT_AWARD_PROPOSE', {
    award: {
      awardId: 'award-1', requestId: 'request-1',
      bidId: 'bid-1', approvalRef: 'approval-1'
    }
  }, { verifyApproval: async ({ action, approvalRef }) =>
    action === 'project.procurement.award' && approvalRef === 'approval-1' });
  assert.equal(result.ok, true);
  assert.equal(result.project.procurementAwards[0].status, 'PROPOSED');
  assert.equal(result.project.procurementAwards[0].supplierRef, 'supplier-1');
});

test('procurement bids cannot be recorded without a linked request and evidence', async () => {
  const project = makeProject();
  const missingRequest = await apply(project, 'PROCUREMENT_BID_RECORD', {
    bid: {
      bidId: 'bid-1', requestId: 'missing-request', supplierRef: 'supplier-1',
      amountMinor: 100, currency: 'ZAR', evidenceRef: 'missing-evidence'
    }
  });
  assert.equal(missingRequest.code, 'PROJECT_PROCUREMENT_REQUEST_NOT_FOUND');
  let current = project;
  const request = await apply(current, 'PROCUREMENT_REQUEST_CREATE', {
    request: {
      requestId: 'request-1', title: 'Steel', specification: 'Grade specified by engineer',
      quantity: 10
    }
  });
  current = request.project;
  const missingEvidence = await apply(current, 'PROCUREMENT_BID_RECORD', {
    bid: {
      bidId: 'bid-1', requestId: 'request-1', supplierRef: 'supplier-1',
      amountMinor: 100, currency: 'ZAR', evidenceRef: 'missing-evidence'
    }
  });
  assert.equal(missingEvidence.code, 'PROJECT_PROCUREMENT_BID_EVIDENCE_REQUIRED');
});

test('older project records safely default newly introduced evidence and procurement collections', async () => {
  const project = makeProject();
  const { evidenceRecords, procurementRequests, procurementBids, procurementAwards, ...olderRecord } = project;
  const result = await applyProjectCommand({
    project: olderRecord,
    command: {
      commandId: 'old-record-evidence', expectedVersion: 1,
      type: 'EVIDENCE_REGISTER', evidence
    },
    context: { actorId, authorize: async () => true },
    now: 300
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.evidenceRecords.length, 1);
  assert.deepEqual(result.project.procurementRequests, []);
});
