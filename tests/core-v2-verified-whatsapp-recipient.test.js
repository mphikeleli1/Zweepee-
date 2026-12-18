import test from 'node:test';
import assert from 'node:assert/strict';
import {
  markWhatsAppInboundIdentityVerified,
  createD1VerifiedWhatsAppRecipientResolver
} from '../src/core/projects/verifiedWhatsAppRecipient.js';
import { createGreenApiProjectReminderSender } from '../src/core/projects/greenApiProjectReminderSender.js';

function identityDb(row = null) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              calls.push({ sql, values });
              return { meta: { changes: row?.status === 'PROCESSING' &&
                row?.provider === values[1] && row?.message_id === values[2] &&
                row?.processing_token === values[3] && row?.actor_id ? 1 : 0 } };
            },
            async first() {
              calls.push({ sql, values });
              if (!row) return null;
              const [cutoff, actorDigits, actorJid] = values;
              if (row.provider !== 'GREEN_API' || row.status !== 'COMPLETED' ||
                  row.identity_verified !== 1 || row.updated_at < cutoff ||
                  ![actorDigits, actorJid].includes(row.actor_id)) return null;
              return { actor_id: row.actor_id, provider: row.provider, updated_at: row.updated_at };
            }
          };
        }
      };
    }
  };
}

test('only the currently claimed inbound event can record verified sender proof', async () => {
  const row = {
    provider: 'GREEN_API', message_id: 'wamid-1', status: 'PROCESSING',
    processing_token: 'claim-1', actor_id: '27820000000@c.us'
  };
  const db = identityDb(row);
  const result = await markWhatsAppInboundIdentityVerified(
    db, 'GREEN_API', 'wamid-1', 'claim-1', 1000
  );
  assert.equal(result.ok, true);
  assert.equal(db.calls.length, 1);
  assert.match(db.calls[0].sql, /processing_token=\?/);
});

test('missing or stale verified inbound proof cannot resolve a WhatsApp recipient', async () => {
  const now = 10_000_000;
  const stale = identityDb({
    provider: 'GREEN_API', status: 'COMPLETED', identity_verified: 1,
    actor_id: '27820000000@c.us', updated_at: now - 91 * 24 * 60 * 60 * 1000
  });
  const resolveStale = createD1VerifiedWhatsAppRecipientResolver({ db: stale, now: () => now });
  assert.equal((await resolveStale({ actorId: '27820000000', channel: 'WHATSAPP' })).code,
    'WHATSAPP_RECIPIENT_IDENTITY_UNVERIFIED');

  const unverified = identityDb({
    provider: 'GREEN_API', status: 'COMPLETED', identity_verified: 0,
    actor_id: '27820000000@c.us', updated_at: now
  });
  const resolveUnverified = createD1VerifiedWhatsAppRecipientResolver({ db: unverified, now: () => now });
  assert.equal((await resolveUnverified({ actorId: '27820000000', channel: 'WHATSAPP' })).code,
    'WHATSAPP_RECIPIENT_IDENTITY_UNVERIFIED');
});

test('recipient resolution binds only the exact canonical phone digits to a verified direct chat', async () => {
  const db = identityDb({
    provider: 'GREEN_API', status: 'COMPLETED', identity_verified: 1,
    actor_id: '27820000000@c.us', updated_at: 9_999_000
  });
  const resolve = createD1VerifiedWhatsAppRecipientResolver({ db, now: () => 10_000_000 });
  const result = await resolve({ actorId: '27820000000', channel: 'WHATSAPP' });
  assert.deepEqual(result, {
    ok: true, actorId: '27820000000', provider: 'GREEN_API', channel: 'WHATSAPP',
    verified: true, active: true, identityVersion: '9999000',
    address: '27820000000@c.us'
  });
  assert.equal((await resolve({ actorId: 'actor-opaque-1', channel: 'WHATSAPP' })).ok, false);
  assert.equal((await resolve({ actorId: '27820000001', channel: 'WHATSAPP' })).ok, false);
});

test('Green-API sender refuses unverified providers and malformed addresses', async () => {
  let calls = 0;
  const sender = createGreenApiProjectReminderSender({
    env: { GREEN_API_INSTANCE_ID: 'instance', GREEN_API_TOKEN: 'secret', GREEN_API_URL: 'https://api.green-api.com' },
    fetchImpl: async () => { calls += 1; return new Response(JSON.stringify({ idMessage: 'provider-id' }), { status: 200 }); }
  });
  await assert.rejects(() => sender({
    provider: 'META_WEBHOOK', recipientAddress: '27820000000@c.us', message: 'Reminder'
  }), /PROJECT_REMINDER_PROVIDER_INPUT_INVALID/);
  await assert.rejects(() => sender({
    provider: 'GREEN_API', recipientAddress: '27820000000@g.us', message: 'Reminder'
  }), /PROJECT_REMINDER_PROVIDER_INPUT_INVALID/);
  assert.equal(calls, 0);
});

test('Green-API sender returns the provider delivery receipt for a direct chat', async () => {
  let request;
  const sender = createGreenApiProjectReminderSender({
    env: { GREEN_API_INSTANCE_ID: 'instance', GREEN_API_TOKEN: 'secret', GREEN_API_URL: 'https://api.green-api.com' },
    fetchImpl: async (url, init) => {
      request = { url, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ idMessage: 'provider-message-123' }), { status: 200 });
    }
  });
  const result = await sender({
    provider: 'GREEN_API', recipientAddress: '27820000000@c.us', message: 'A task is due.'
  });
  assert.equal(result.success, true);
  assert.equal(result.messageId, 'provider-message-123');
  assert.equal(request.body.chatId, '27820000000@c.us');
  assert.equal(request.body.message.includes('A task is due.'), true);
});
