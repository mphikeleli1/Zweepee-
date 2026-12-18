import test from 'node:test';
import assert from 'node:assert/strict';
import { runProjectReminderDeliveryPage } from '../src/core/projects/projectReminderDeliveryRunner.js';

const row = {
  dedupe_key: 'project-1|work-1|27820000000|1000|0',
  project_id: 'project-1', workspace_id: 'workspace-1', work_item_id: 'work-1',
  recipient_actor_id: '27820000000', reminder_kind: 'AT_DUE',
  due_at: 1000, scheduled_at: 1000
};

function setup(overrides = {}) {
  const calls = { claims: 0, sent: [], released: [], uncertain: [], provider: [] };
  const service = {
    async claimDueProjectReminder() {
      calls.claims += 1;
      return calls.claims === 1
        ? { ok: true, reminder: row }
        : { ok: true, reminder: null };
    },
    async validateProjectReminderBeforeDispatch() {
      return { ok: true, preference: { enabled: true, receiveEscalations: false } };
    },
    async authorizeProjectReminderEscalation() { return { ok: true, allowed: true }; },
    async markProjectReminderSent(input) { calls.sent.push(input); return { ok: true }; },
    async releaseProjectReminderClaim(input) { calls.released.push(input); return { ok: true }; },
    async markProjectReminderUncertain(input) { calls.uncertain.push(input); return { ok: true }; },
    ...overrides.service
  };
  return {
    calls, service,
    options: {
      service, systemActorId: 'mrai-reminder-system', now: () => 1000,
      resolveVerifiedRecipient: async ({ actorId }) => ({
        ok: true, actorId, provider: 'GREEN_API', channel: 'WHATSAPP',
        verified: true, active: true, identityVersion: '1000',
        address: '27820000000@c.us'
      }),
      sendMessage: async (input) => {
        calls.provider.push(input);
        return { success: true, messageId: 'provider-message-1' };
      },
      ...overrides.options
    }
  };
}

test('bounded runner claims, validates, sends and persists one provider receipt', async () => {
  const { options, calls } = setup();
  const result = await runProjectReminderDeliveryPage(options);
  assert.equal(result.ok, true);
  assert.equal(result.sent, 1);
  assert.equal(calls.provider.length, 1);
  assert.equal(calls.sent[0].providerMessageId, 'provider-message-1');
  assert.equal(calls.uncertain.length, 0);
});

test('unverified actor identity is released without calling WhatsApp', async () => {
  const { options, calls } = setup({
    options: {
      async resolveVerifiedRecipient() {
        return { ok: false, code: 'WHATSAPP_RECIPIENT_IDENTITY_UNVERIFIED' };
      }
    }
  });
  const result = await runProjectReminderDeliveryPage(options);
  assert.equal(result.ok, true);
  assert.equal(result.notSent, 1);
  assert.equal(calls.provider.length, 0);
  assert.equal(calls.released.length, 1);
  assert.equal(calls.uncertain.length, 0);
});

test('ambiguous provider outcome stops the page and is never resent', async () => {
  const { options, calls } = setup({
    options: {
      async sendMessage() { throw new Error('timeout'); }
    }
  });
  const result = await runProjectReminderDeliveryPage(options);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'WHATSAPP_DELIVERY_OUTCOME_UNKNOWN');
  assert.equal(calls.provider.length, 0);
  assert.equal(calls.uncertain.length, 1);
});

test('runner refuses unbounded page sizes and malformed claims', async () => {
  const { options } = setup();
  assert.equal((await runProjectReminderDeliveryPage({ ...options, maxMessages: 26 })).code,
    'PROJECT_REMINDER_DELIVERY_RUNNER_INPUT_INVALID');
  const invalid = setup({
    service: {
      async claimDueProjectReminder() {
        return { ok: true, reminder: { ...row, recipient_actor_id: 'not a phone' } };
      }
    }
  });
  const result = await runProjectReminderDeliveryPage(invalid.options);
  assert.equal(result.code, 'PROJECT_REMINDER_DELIVERY_INPUT_INVALID');
  assert.equal(invalid.calls.provider.length, 0);
});
