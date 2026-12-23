import assert from 'node:assert/strict';
import test from 'node:test';
import { createProfessionalVaultAccessAuthorizer } from '../src/core/profession/professionalVaultAccess.js';

test('Vault authorizer returns durable consent and approval evidence references', async () => {
  const authorize = createProfessionalVaultAccessAuthorizer({
    pinGuard: { async isUnlocked() { return true; } },
    resolveVaultOwner: async () => '1234567890',
    verifyConsent: async ({ action, taskId }) => ({
      ok: true, consentId: 'consent-' + action + '-' + taskId
    }),
    verifyActionApproval: async ({ action, taskId }) => ({
      ok: true, approvalId: 'approval-' + action + '-' + taskId
    })
  });
  const result = await authorize({
    actorId: 'actor-1', action: 'UPLOAD', taskId: 'tender-task-1',
    purpose: 'Tender bid preparation'
  });
  assert.equal(result.ok, true);
  assert.equal(result.consentId, 'consent-UPLOAD-tender-task-1');
  assert.equal(result.approvalId, 'approval-UPLOAD-tender-task-1');
  assert.equal(result.pinVerified, true);
  assert.equal(result.actionApproved, true);
});

test('legacy boolean Vault checks remain compatible but do not fabricate evidence IDs', async () => {
  const authorize = createProfessionalVaultAccessAuthorizer({
    pinGuard: { async isUnlocked() { return true; } },
    verifyConsent: async () => true,
    verifyActionApproval: async () => true,
    resolveVaultOwner: async () => '1234567890'
  });
  const result = await authorize({ actorId: 'actor-1', action: 'UPLOAD', taskId: 'task-1' });
  assert.equal(result.ok, true);
  assert.equal(result.consentId, undefined);
  assert.equal(result.approvalId, undefined);
});
