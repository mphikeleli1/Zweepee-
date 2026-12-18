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
    (value.messageHash == null || (typeof value.messageHash === 'string' && HASH.test(value.messageHash))) &&
    typeof value.token === 'string' && value.token.trim() &&
    (value.recovery !== true || (value.previousResult && typeof value.previousResult === 'object' && !Array.isArray(value.previousResult)));
}

function sameIdentity(expected, actual, messageHash) {
  return actual?.provider === expected.provider &&
    actual?.eventId === expected.eventId &&
    actual?.actorId === expected.actorId &&
    actual?.messageHash === messageHash;
}

export function createPreclaimedWhatsAppInboundEventStore({
  identity,
  bindCoreMessageHash,
  markPhase,
  assertClaimOwnership,
  complete,
  markRecoveryRequired,
  recordPreparedResult
} = {}) {
  if (!validIdentity(identity)) {
    throw new TypeError("A complete provider/event/actor/token preclaim identity is required; Core's hash is bound during claim()");
  }
  for (const [name, callback] of Object.entries({
    bindCoreMessageHash, markPhase, assertClaimOwnership, complete,
    markRecoveryRequired, recordPreparedResult
  })) {
    if (typeof callback !== 'function') {
      throw new TypeError('Preclaimed WhatsApp event store callback required: ' + name);
    }
  }

  const expected = Object.freeze({ ...identity });
  let boundMessageHash = expected.messageHash || null;

  async function assertOwned(actual, token) {
    if (!boundMessageHash || !sameIdentity(expected, actual, boundMessageHash) || token !== expected.token) {
      return { ok: false, code: 'INBOUND_EVENT_PRECLAIM_IDENTITY_CONFLICT' };
    }
    try {
      const owned = await assertClaimOwnership({ ...expected, messageHash: boundMessageHash });
      return owned === true
        ? { ok: true }
        : { ok: false, code: 'INBOUND_EVENT_PRECLAIM_NOT_OWNED' };
    } catch (_) {
      return { ok: false, code: 'INBOUND_EVENT_PRECLAIM_NOT_OWNED' };
    }
  }

  return Object.freeze({
    async claim(input = {}) {
      if (input?.provider !== expected.provider || input?.eventId !== expected.eventId ||
          input?.actorId !== expected.actorId || typeof input?.messageHash !== 'string' ||
          !HASH.test(input.messageHash) ||
          (boundMessageHash && boundMessageHash !== input.messageHash)) {
        return { ok: false, code: 'INBOUND_EVENT_PRECLAIM_IDENTITY_CONFLICT' };
      }
      // Bind Core's normalized content hash to the already-claimed Worker event.
      // The callback must enforce actor + PROCESSING + Worker token in one D1 update.
      try {
        const bound = await bindCoreMessageHash({
          ...expected, messageHash: input.messageHash
        });
        if (!bound?.ok) return bound || { ok: false, code: 'INBOUND_EVENT_PRECLAIM_BIND_FAILED' };
        boundMessageHash = input.messageHash;
      } catch (_) {
        return { ok: false, code: 'INBOUND_EVENT_PRECLAIM_BIND_FAILED' };
      }
      const owned = await assertOwned(input, expected.token);
      if (!owned.ok) return owned;
      // No INSERT, lease acquisition, or second event claim occurs here.
      return {
        ok: true,
        claimed: true,
        token: expected.token,
        preclaimed: true,
        ...(expected.recovery === true
          ? { recovery: true, previousResult: expected.previousResult }
          : {})
      };
    },

    async markPhase(input = {}) {
      const owned = await assertOwned(input, input.token);
      if (!owned.ok) return owned;
      return await markPhase({
        identity: { ...expected, messageHash: boundMessageHash },
        phase: input.phase,
        now: input.now
      });
    },

    async recordPreparedResult(input = {}) {
      const owned = await assertOwned(input, input.token);
      if (!owned.ok) return owned;
      return await recordPreparedResult({ ...input, identity: { ...expected, messageHash: boundMessageHash } });
    },

    async complete(input = {}) {
      const owned = await assertOwned(input, input.token);
      if (!owned.ok) return owned;
      return await complete({ ...input, identity: { ...expected, messageHash: boundMessageHash } });
    },

    async markRecoveryRequired(input = {}) {
      const owned = await assertOwned(input, input.token);
      if (!owned.ok) return owned;
      return await markRecoveryRequired({ ...input, identity: { ...expected, messageHash: boundMessageHash } });
    },

    async reclaimRecovery() {
      // A new Worker claim token must be acquired by the transport recovery
      // path before a new facade is created. Core must never mint that token.
      return { ok: false, code: 'WHATSAPP_WORKER_RECLAIM_REQUIRED' };
    }
  });
}
