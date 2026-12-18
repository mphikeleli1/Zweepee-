/**
 * Core event-store facade for a WhatsApp event already claimed by the
 * Worker's transport ledger.
 *
 * This is deliberately an adapter seam, not a second claim implementation.
 * The Worker must acquire the provider event claim first and provide its
 * exact token plus durable lifecycle callbacks. assertClaimOwnership must
 * verify the persisted provider, event, actor, content hash, token and
 * PROCESSING state—not merely trust this in-memory identity. Missing callbacks fail closed.
 */
const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);
const HASH = /^[a-f0-9]{64}$/;

function validIdentity(value) {
  return value && PROVIDERS.has(value.provider) &&
    typeof value.eventId === 'string' && value.eventId.trim() &&
    typeof value.actorId === 'string' && value.actorId.trim() &&
    typeof value.messageHash === 'string' && HASH.test(value.messageHash) &&
    typeof value.token === 'string' && value.token.trim();
}

function sameIdentity(expected, actual) {
  return actual?.provider === expected.provider &&
    actual?.eventId === expected.eventId &&
    actual?.actorId === expected.actorId &&
    actual?.messageHash === expected.messageHash;
}

export function createPreclaimedWhatsAppInboundEventStore({
  identity,
  assertClaimOwnership,
  complete,
  markRecoveryRequired,
  recordPreparedResult
} = {}) {
  if (!validIdentity(identity)) {
    throw new TypeError('A complete provider/event/actor/hash/token preclaim identity is required');
  }
  for (const [name, callback] of Object.entries({
    assertClaimOwnership, complete, markRecoveryRequired,
    recordPreparedResult
  })) {
    if (typeof callback !== 'function') {
      throw new TypeError('Preclaimed WhatsApp event store callback required: ' + name);
    }
  }

  const expected = Object.freeze({ ...identity });

  async function assertOwned(actual, token) {
    if (!sameIdentity(expected, actual) || token !== expected.token) {
      return { ok: false, code: 'INBOUND_EVENT_PRECLAIM_IDENTITY_CONFLICT' };
    }
    try {
      const owned = await assertClaimOwnership(expected);
      return owned === true
        ? { ok: true }
        : { ok: false, code: 'INBOUND_EVENT_PRECLAIM_NOT_OWNED' };
    } catch (_) {
      return { ok: false, code: 'INBOUND_EVENT_PRECLAIM_NOT_OWNED' };
    }
  }

  return Object.freeze({
    async claim(input = {}) {
      const owned = await assertOwned(input, expected.token);
      if (!owned.ok) return owned;
      // No INSERT, lease acquisition, or second event claim occurs here.
      return { ok: true, claimed: true, token: expected.token, preclaimed: true };
    },

    async recordPreparedResult(input = {}) {
      const owned = await assertOwned(input, input.token);
      if (!owned.ok) return owned;
      return await recordPreparedResult({ ...input, identity: expected });
    },

    async complete(input = {}) {
      const owned = await assertOwned(input, input.token);
      if (!owned.ok) return owned;
      return await complete({ ...input, identity: expected });
    },

    async markRecoveryRequired(input = {}) {
      const owned = await assertOwned(input, input.token);
      if (!owned.ok) return owned;
      return await markRecoveryRequired({ ...input, identity: expected });
    },

    async reclaimRecovery() {
      // A new Worker claim token must be acquired by the transport recovery
      // path before a new facade is created. Core must never mint that token.
      return { ok: false, code: 'WHATSAPP_WORKER_RECLAIM_REQUIRED' };
    }
  });
}
