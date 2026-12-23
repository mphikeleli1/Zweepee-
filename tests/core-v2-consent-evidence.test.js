import test from 'node:test';
import assert from 'node:assert/strict';
import { recordConsent, verifyConsent, revokeConsent } from '../src/core/policy/consentEvidence.js';

function store() {
  const rows = new Map();
  return {
    async insert(r) { if (rows.has(r.actorId + ':' + r.consentId)) return false; rows.set(r.actorId + ':' + r.consentId, structuredClone(r)); return true; },
    async get(a, id) { const r = rows.get(a + ':' + id); return r ? structuredClone(r) : null; },
    async compareAndSwap(a, id, v, next) {
      const k = a + ':' + id, current = rows.get(k);
      if (!current || current.version !== v || current.status !== 'ACTIVE') return false;
      rows.set(k, structuredClone(next)); return true;
    }
  };
}
const binding = {
  consentId: 'consent-1', actorId: 'actor-1', taskId: 'task-1',
  actionId: 'tender.document.attach', targetRef: 'task-1',
  payloadHash: 'a'.repeat(64), purpose: 'Save this file to the selected tender task',
  confirmationSource: 'EXACT_INTERACTIVE_CONSENT', expiresAt: 5000
};

test('records explicit task-bound consent and verifies only its exact scope', async () => {
  const s = store();
  const created = await recordConsent(s, binding, 1000);
  assert.equal(created.ok, true);
  const exact = await verifyConsent(s, {
    consentId: 'consent-1', actorId: 'actor-1', taskId: 'task-1',
    actionId: 'tender.document.attach', targetRef: 'task-1',
    payloadHash: 'a'.repeat(64), purpose: binding.purpose
  }, 1001);
  assert.equal(exact.ok, true);
  const otherTask = await verifyConsent(s, {
    consentId: 'consent-1', actorId: 'actor-1', taskId: 'task-2',
    actionId: 'tender.document.attach', targetRef: 'task-1',
    payloadHash: 'a'.repeat(64), purpose: binding.purpose
  }, 1001);
  assert.equal(otherTask.code, 'CONSENT_BINDING_MISMATCH');
});

test('rejects generic confirmation and expires or revokes consent', async () => {
  const s = store();
  assert.equal((await recordConsent(s, { ...binding, confirmationSource: 'FREE_TEXT_YES' }, 1000)).code, 'INVALID_CONSENT_REQUEST');
  await recordConsent(s, binding, 1000);
  assert.equal((await verifyConsent(s, {
    consentId: 'consent-1', actorId: 'actor-1', taskId: 'task-1',
    actionId: 'tender.document.attach', targetRef: 'task-1',
    payloadHash: 'a'.repeat(64), purpose: binding.purpose
  }, 5000)).code, 'CONSENT_EXPIRED');
  assert.equal((await revokeConsent(s, { actorId: 'actor-1', consentId: 'consent-1' }, 1100)).ok, true);
});
