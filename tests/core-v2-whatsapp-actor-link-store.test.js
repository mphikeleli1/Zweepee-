import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1WhatsAppActorLinkStore } from '../src/core/identity/d1WhatsAppActorLinkStore.js';

function fakeDb() {
  const invitations = new Map();
  const links = new Map();
  const events = new Map();
  const key = (provider, messageId) => provider + '|' + messageId;
  function prepared(sql, values = []) {
    return {
      async run() {
        if (sql.includes("UPDATE core_v2_whatsapp_actor_link_invitations") &&
            sql.includes("SET status='REVOKED'")) {
          let changes = 0;
          for (const row of invitations.values()) {
            if (row.actorId === values[0] && row.status === 'OPEN') {
              row.status = 'REVOKED'; changes += 1;
            }
          }
          return { meta: { changes } };
        }
        if (sql.includes('INSERT INTO core_v2_whatsapp_actor_link_invitations')) {
          const [invitationId, projectId, workspaceId, actorId, codeHash,
            expiresAt, createdByActorId, createdAt] = values;
          if (links.get(actorId)?.status === 'ACTIVE') return { meta: { changes: 0 } };
          invitations.set(codeHash, {
            invitationId, projectId, workspaceId, actorId, codeHash, expiresAt,
            createdByActorId, createdAt, status: 'OPEN',
            redeemedProvider: null, redeemedMessageId: null, redeemedAt: null
          });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE core_v2_whatsapp_actor_link_invitations") &&
            sql.includes("SET status='REDEEMED'")) {
          const [provider, messageId, redeemedAt, codeHash, now, eventProvider, eventId, token] = values;
          const invite = invitations.get(codeHash);
          const event = events.get(key(eventProvider, eventId));
          if (!invite || invite.status !== 'OPEN' || invite.expiresAt <= now ||
              links.get(invite.actorId)?.status === 'ACTIVE' ||
              !event || event.provider !== provider || event.status !== 'PROCESSING' ||
              event.processingToken !== token || event.identity_verified !== 1 ||
              !/^\d{7,15}$/.test(event.actor_id)) return { meta: { changes: 0 } };
          Object.assign(invite, {
            status: 'REDEEMED', redeemedProvider: provider,
            redeemedMessageId: messageId, redeemedAt
          });
          return { meta: { changes: 1 } };
        }
        if (sql.includes('INSERT INTO core_v2_whatsapp_actor_links')) {
          const [provider, messageId, verifiedAt, createdAt, codeHash,
            redeemedProvider, redeemedMessageId, redeemedAt,
            eventProvider, eventId, token] = values;
          const invite = invitations.get(codeHash);
          const event = events.get(key(eventProvider, eventId));
          if (!invite || invite.status !== 'REDEEMED' ||
              invite.redeemedProvider !== redeemedProvider ||
              invite.redeemedMessageId !== redeemedMessageId ||
              invite.redeemedAt !== redeemedAt ||
              !event || event.status !== 'PROCESSING' ||
              event.processingToken !== token || event.identity_verified !== 1 ||
              links.has(invite.actorId)) return { meta: { changes: 0 } };
          links.set(invite.actorId, {
            actor_id: invite.actorId, provider, inbound_message_id: messageId,
            verified_at: verifiedAt, status: 'ACTIVE', created_at: createdAt,
            revoked_at: null, revoked_by_actor_id: null
          });
          return { meta: { changes: 1 } };
        }
        if (sql.includes("UPDATE core_v2_whatsapp_actor_links") &&
            sql.includes("SET status='REVOKED'")) {
          const [revokedAt, revokedByActorId, actorId] = values;
          const row = links.get(actorId);
          if (!row || row.status !== 'ACTIVE') return { meta: { changes: 0 } };
          Object.assign(row, { status: 'REVOKED', revoked_at: revokedAt, revoked_by_actor_id: revokedByActorId });
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 0 } };
      },
      async first() {
        if (sql.includes('SELECT actor_id, identity_verified') &&
            sql.includes('FROM whatsapp_inbound_events')) {
          const [provider, messageId, token] = values;
          const event = events.get(key(provider, messageId));
          return event && event.processingToken === token
            ? { actor_id: event.actor_id, identity_verified: event.identity_verified }
            : null;
        }
        if (sql.includes('SELECT l.actor_id') &&
            sql.includes('FROM core_v2_whatsapp_actor_links l') &&
            !sql.includes('SELECT l.actor_id, l.provider')) {
          const [provider, cutoff, sender, senderChat] = values;
          for (const link of links.values()) {
            const event = events.get(key(link.provider, link.inbound_message_id));
            if (link.provider === provider && link.status === 'ACTIVE' &&
                event?.status === 'COMPLETED' && event.identity_verified === 1 &&
                event.updated_at >= cutoff && [sender, senderChat].includes(event.actor_id)) {
              return { actor_id: link.actor_id };
            }
          }
          return null;
        }
        if (sql.includes('SELECT status, expires_at FROM core_v2_whatsapp_actor_link_invitations')) {
          const row = invitations.get(values[0]);
          return row ? { status: row.status, expires_at: row.expiresAt } : null;
        }
        if (sql.includes('SELECT actor_id FROM core_v2_whatsapp_actor_links')) {
          const row = [...links.values()].find(item =>
            item.provider === values[0] && item.inbound_message_id === values[1] && item.status === 'ACTIVE');
          return row ? { actor_id: row.actor_id } : null;
        }
        if (sql.includes('SELECT l.actor_id, l.provider')) {
          const [actorId, cutoff] = values;
          const link = links.get(actorId);
          if (!link || link.status !== 'ACTIVE' || link.provider !== 'GREEN_API') return null;
          const event = events.get(key(link.provider, link.inbound_message_id));
          if (!event || event.status !== 'COMPLETED' || event.identity_verified !== 1 ||
              event.updated_at < cutoff) return null;
          return {
            actor_id: actorId, provider: link.provider,
            inbound_message_id: link.inbound_message_id,
            verified_sender: event.actor_id, proof_updated_at: event.updated_at
          };
        }
        return null;
      }
    };
  }
  return {
    invitations, links, events,
    prepare(sql) { return { bind(...values) { return prepared(sql, values); } }; },
    async batch(statements) {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    }
  };
}

test('one-time invitation binds an existing opaque actor only after verified inbound redemption', async () => {
  const db = fakeDb();
  const store = createD1WhatsAppActorLinkStore(db);
  const issued = await store.issueInvitation({
    invitationId: 'invite-1', projectId: 'project-1', workspaceId: 'workspace-1',
    actorId: 'member:opaque-123', createdByActorId: 'owner:opaque-1',
    now: 1_000_000
  });
  assert.equal(issued.ok, true);
  assert.match(issued.code, /^[A-F0-9]{24}$/);
  assert.equal(issued.delivery, 'INVITER_MUST_SHARE_CODE_PRIVATELY');

  db.events.set('GREEN_API|inbound-1', {
    provider: 'GREEN_API', status: 'PROCESSING', processingToken: 'claim-1',
    identity_verified: 1, actor_id: '27820000000', updated_at: 1_000_100
  });
  const redeemed = await store.redeemInvitation({
    code: issued.code, provider: 'GREEN_API', messageId: 'inbound-1',
    processingToken: 'claim-1', now: 1_000_200
  });
  assert.deepEqual(redeemed, {
    ok: true, actorId: 'member:opaque-123', provider: 'GREEN_API', verifiedAt: 1_000_200
  });

  db.events.get('GREEN_API|inbound-1').status = 'COMPLETED';
  db.events.get('GREEN_API|inbound-1').updated_at = 1_000_300;
  const recipient = await store.resolveRecipient({ actorId: 'member:opaque-123', now: 1_000_400 });
  assert.deepEqual(recipient, {
    ok: true, actorId: 'member:opaque-123', provider: 'GREEN_API',
    channel: 'WHATSAPP', verified: true, active: true,
    identityVersion: '1000300', address: '27820000000@c.us'
  });
});

test('redemption rejects an unverified inbound event, wrong claim token and group chat', async () => {
  for (const [label, event] of [
    ['unverified', { identity_verified: 0, actor_id: '27820000000' }],
    ['wrong token', { identity_verified: 1, actor_id: '27820000000', processingToken: 'other' }],
    ['group', { identity_verified: 1, actor_id: '27820000000@g.us', processingToken: 'claim-1' }]
  ]) {
    const db = fakeDb();
    const store = createD1WhatsAppActorLinkStore(db);
    const issued = await store.issueInvitation({
      invitationId: 'invite-' + label, projectId: 'project-1', workspaceId: 'workspace-1',
      actorId: 'actor:opaque-1', createdByActorId: 'owner:1', now: 1000
    });
    db.events.set('GREEN_API|event-' + label, {
      provider: 'GREEN_API', status: 'PROCESSING', processingToken: 'claim-1',
      ...event, updated_at: 1000
    });
    const result = await store.redeemInvitation({
      code: issued.code, provider: 'GREEN_API', messageId: 'event-' + label,
      processingToken: 'claim-1', now: 1100
    });
    assert.equal(result.ok, false, label);
    assert.equal(db.links.size, 0, label);
  }
});

test('expired invitations and already-linked actors cannot be rebound', async () => {
  const db = fakeDb();
  const store = createD1WhatsAppActorLinkStore(db);
  const issued = await store.issueInvitation({
    invitationId: 'invite-expired', projectId: 'project-1', workspaceId: 'workspace-1',
    actorId: 'actor:opaque-1', createdByActorId: 'owner:1', now: 1000,
    expiresInMs: 60_000
  });
  db.events.set('GREEN_API|event-1', {
    provider: 'GREEN_API', status: 'PROCESSING', processingToken: 'claim-1',
    identity_verified: 1, actor_id: '27820000000', updated_at: 2000
  });
  const expired = await store.redeemInvitation({
    code: issued.code, provider: 'GREEN_API', messageId: 'event-1',
    processingToken: 'claim-1', now: 62_000
  });
  assert.equal(expired.code, 'WHATSAPP_LINK_INVITATION_EXPIRED');

  const second = await store.issueInvitation({
    invitationId: 'invite-second', projectId: 'project-1', workspaceId: 'workspace-1',
    actorId: 'actor:opaque-1', createdByActorId: 'owner:1', now: 70_000
  });
  assert.equal(second.ok, true);
  db.events.set('GREEN_API|event-2', {
    provider: 'GREEN_API', status: 'PROCESSING', processingToken: 'claim-2',
    identity_verified: 1, actor_id: '27820000001', updated_at: 71_000
  });
  const redeemed = await store.redeemInvitation({
    code: second.code, provider: 'GREEN_API', messageId: 'event-2',
    processingToken: 'claim-2', now: 72_000
  });
  assert.equal(redeemed.ok, true);
  const third = await store.issueInvitation({
    invitationId: 'invite-third', projectId: 'project-1', workspaceId: 'workspace-1',
    actorId: 'actor:opaque-1', createdByActorId: 'owner:1', now: 73_000
  });
  assert.equal(third.code, 'WHATSAPP_ACTOR_ALREADY_LINKED');
});

test('link revocation disables recipient resolution and revokes pending invitations', async () => {
  const db = fakeDb();
  const store = createD1WhatsAppActorLinkStore(db);
  const issued = await store.issueInvitation({
    invitationId: 'invite-revoke', projectId: 'project-1', workspaceId: 'workspace-1',
    actorId: 'actor:opaque-1', createdByActorId: 'owner:1', now: 1000
  });
  db.events.set('GREEN_API|event-revoke', {
    provider: 'GREEN_API', status: 'PROCESSING', processingToken: 'claim-1',
    identity_verified: 1, actor_id: '27820000000', updated_at: 1100
  });
  const redeemed = await store.redeemInvitation({
    code: issued.code, provider: 'GREEN_API', messageId: 'event-revoke',
    processingToken: 'claim-1', now: 1200
  });
  assert.equal(redeemed.ok, true);
  db.events.get('GREEN_API|event-revoke').status = 'COMPLETED';
  const revoked = await store.revokeLink({
    actorId: 'actor:opaque-1', revokedByActorId: 'actor:opaque-1', now: 1300
  });
  assert.equal(revoked.ok, true);
  assert.equal((await store.resolveRecipient({ actorId: 'actor:opaque-1', now: 1400 })).ok, false);
});


test('current authenticated inbound resolves a linked opaque actor or its canonical phone actor', async () => {
  const db = fakeDb();
  const store = createD1WhatsAppActorLinkStore(db);
  db.events.set('GREEN_API|current-1', {
    provider: 'GREEN_API', status: 'PROCESSING', processingToken: 'claim-1',
    identity_verified: 1, actor_id: '27820000000', updated_at: 5000
  });
  const canonical = await store.resolveActorForInbound({
    provider: 'GREEN_API', messageId: 'current-1',
    processingToken: 'claim-1', senderAddress: '27820000000@c.us', now: 5100
  });
  assert.deepEqual(canonical, {
    ok: true, actorId: '27820000000', linked: false, canonicalPhoneActor: true
  });

  db.links.set('member:opaque-1', {
    actor_id: 'member:opaque-1', provider: 'GREEN_API',
    inbound_message_id: 'linked-proof', status: 'ACTIVE'
  });
  db.events.set('GREEN_API|linked-proof', {
    provider: 'GREEN_API', status: 'COMPLETED', identity_verified: 1,
    actor_id: '27820000000', updated_at: 4900
  });
  const linked = await store.resolveActorForInbound({
    provider: 'GREEN_API', messageId: 'current-1',
    processingToken: 'claim-1', senderAddress: '27820000000', now: 5200
  });
  assert.deepEqual(linked, {
    ok: true, actorId: 'member:opaque-1', linked: true, canonicalPhoneActor: false
  });
});

test('current inbound actor resolution refuses missing or unverified provider proof', async () => {
  const db = fakeDb();
  const store = createD1WhatsAppActorLinkStore(db);
  db.events.set('GREEN_API|unverified', {
    provider: 'GREEN_API', status: 'PROCESSING', processingToken: 'claim-2',
    identity_verified: 0, actor_id: '27820000000', updated_at: 5000
  });
  const result = await store.resolveActorForInbound({
    provider: 'GREEN_API', messageId: 'unverified',
    processingToken: 'claim-2', senderAddress: '27820000000', now: 5100
  });
  assert.deepEqual(result, { ok: false, code: 'WHATSAPP_INBOUND_IDENTITY_NOT_VERIFIED' });
});
