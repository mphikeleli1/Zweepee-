import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchClaimedProjectReminder } from '../src/core/projects/projectReminderDelivery.js';

const reminder = Object.freeze({
  dedupeKey: 'reminder:project-1:work-1:actor-1:due',
  projectId: 'project-1',
  workspaceId: 'workspace-1',
  workItemId: 'work-1',
  recipientActorId: 'actor-1',
  reminderKind: 'AT_DUE',
  dueAt: 1000,
  scheduledAt: 1000
});
const recipient = Object.freeze({
  ok: true, actorId: 'actor-1', provider: 'GREEN_API',
  channel: 'WHATSAPP', verified: true, active: true,
  identityVersion: 'identity-v1', address: '27820000000@c.us'
});
function setup(overrides = {}) {
  const calls = { validate: 0, resolve: 0, authorize: 0, send: 0, sent: [], released: [], uncertain: [] };
  const deps = {
    reminder, now: 1000, systemActorId: 'mrai-reminder-system',
    async validateBeforeDispatch() {
      calls.validate += 1;
      return { ok: true, preference: { enabled: true, receiveEscalations: true } };
    },
    async resolveVerifiedRecipient() { calls.resolve += 1; return recipient; },
    async authorizeEscalation() { calls.authorize += 1; return { ok: true, allowed: true }; },
    formatMessage: () => 'A project task is due.',
    async sendMessage(input) {
      calls.send += 1;
      calls.sendInput = input;
      return { success: true, messageId: 'provider-message-1' };
    },
    async markSent(input) { calls.sent.push(input); return { ok: true }; },
    async releaseClaim(input) { calls.released.push(input); return { ok: true }; },
    async markUncertain(input) { calls.uncertain.push(input); return { ok: true }; },
    ...overrides
  };
  return { deps, calls };
}

test('dispatch revalidates project state and identity immediately before sending', async () => {
  const { deps, calls } = setup();
  const result = await dispatchClaimedProjectReminder(deps);
  assert.deepEqual(result, { ok: true, outcome: 'SENT' });
  assert.equal(calls.validate, 2);
  assert.equal(calls.resolve, 2);
  assert.equal(calls.send, 1);
  assert.equal(calls.sendInput.recipientAddress, recipient.address);
  assert.equal(calls.sent[0].providerMessageId, 'provider-message-1');
  assert.equal(calls.uncertain.length, 0);
});

test('dispatch refuses a reminder that is not yet due', async () => {
  const { deps, calls } = setup({ now: 999 });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'PROJECT_REMINDER_NOT_DUE');
  assert.equal(calls.send, 0);
});

test('dispatch fails closed when actor identity is not verified', async () => {
  const { deps, calls } = setup({
    async resolveVerifiedRecipient() {
      return { ...recipient, verified: false };
    }
  });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'PROJECT_REMINDER_RECIPIENT_IDENTITY_UNVERIFIED');
  assert.equal(calls.send, 0);
  assert.equal(calls.released.length, 1);
  assert.equal(calls.uncertain.length, 0);
});

test('dispatch stops if consent or assignment changes during final validation', async () => {
  let validations = 0;
  const { deps, calls } = setup({
    async validateBeforeDispatch() {
      validations += 1;
      return validations === 1
        ? { ok: true, preference: { enabled: true, receiveEscalations: false } }
        : { ok: false, code: 'REMINDER_ASSIGNMENT_CHANGED' };
    }
  });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'REMINDER_ASSIGNMENT_CHANGED');
  assert.equal(calls.send, 0);
  assert.equal(calls.released.length, 1);
});

test('ordinary reminder consent revoked at final check prevents send', async () => {
  let validations = 0;
  const { deps, calls } = setup({
    async validateBeforeDispatch() {
      validations += 1;
      return {
        ok: true,
        preference: { enabled: validations === 1, receiveEscalations: false }
      };
    }
  });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'PROJECT_REMINDER_CONSENT_REVOKED');
  assert.equal(calls.send, 0);
  assert.equal(calls.released.length, 1);
});

test('escalations require explicit escalation consent and current project-read authority', async () => {
  const { deps, calls } = setup({
    reminder: { ...reminder, reminderKind: 'ESCALATION' },
    async authorizeEscalation() {
      calls.authorize += 1;
      return { ok: true, allowed: false };
    }
  });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'PROJECT_REMINDER_ESCALATION_NOT_AUTHORIZED');
  assert.equal(calls.authorize, 1);
  assert.equal(calls.send, 0);
  assert.equal(calls.released.length, 1);
});

test('escalation consent revoked at final check prevents send', async () => {
  let validations = 0;
  const { deps, calls } = setup({
    reminder: { ...reminder, reminderKind: 'ESCALATION' },
    async validateBeforeDispatch() {
      validations += 1;
      return {
        ok: true,
        preference: { enabled: validations === 1, receiveEscalations: validations === 1 }
      };
    }
  });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'PROJECT_REMINDER_CONSENT_REVOKED');
  assert.equal(calls.send, 0);
  assert.equal(calls.released.length, 1);
});

test('identity version or provider address changes before send are rejected', async () => {
  let resolutions = 0;
  const { deps, calls } = setup({
    async resolveVerifiedRecipient() {
      resolutions += 1;
      return resolutions === 1 ? recipient : { ...recipient, identityVersion: 'identity-v2' };
    }
  });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'PROJECT_REMINDER_RECIPIENT_IDENTITY_CHANGED');
  assert.equal(calls.send, 0);
});

test('ambiguous provider outcome is quarantined and never marked sent', async () => {
  const { deps, calls } = setup({
    async sendMessage() { throw new Error('network timeout'); }
  });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'WHATSAPP_DELIVERY_OUTCOME_UNKNOWN');
  assert.equal(calls.sent.length, 0);
  assert.equal(calls.uncertain.length, 1);
});

test('missing provider message ID is not treated as a successful delivery', async () => {
  const { deps, calls } = setup({
    async sendMessage() { return { success: true }; }
  });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'WHATSAPP_DELIVERY_RECEIPT_UNCONFIRMED');
  assert.equal(calls.sent.length, 0);
});

test('failure to persist a delivery receipt remains uncertain and is never retried', async () => {
  const { deps, calls } = setup({
    async markSent() { return { ok: false, code: 'D1_UNAVAILABLE' }; }
  });
  const result = await dispatchClaimedProjectReminder(deps);
  assert.equal(result.code, 'PROJECT_REMINDER_RECEIPT_PERSISTENCE_UNCERTAIN');
  assert.equal(calls.send, 1);
  assert.equal(calls.uncertain.length, 1);
});

test('message preparation and malformed claim never reach the provider', async () => {
  const first = setup({ formatMessage: () => '' });
  assert.equal((await dispatchClaimedProjectReminder(first.deps)).code, 'PROJECT_REMINDER_MESSAGE_INVALID');
  assert.equal(first.calls.send, 0);

  const second = setup({ reminder: { ...reminder, recipientActorId: 'bad actor id' } });
  assert.equal((await dispatchClaimedProjectReminder(second.deps)).code, 'PROJECT_REMINDER_DELIVERY_INPUT_INVALID');
  assert.equal(second.calls.send, 0);
});
