/**
 * Actor-scoped, read-only bridge to legacy WhatsApp journey checkpoints.
 *
 * Core actor ownership is established by the verified WhatsApp actor-link
 * store. The legacy checkpoint remains keyed by its transport phone identity.
 * This adapter joins those identities for inspection only; it never imports,
 * mutates, or transfers legacy state.
 */
const ACTOR_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const WHATSAPP_ADDRESS = /^\d{7,15}@c\.us$/;

export function createActorScopedLegacyStateReader({
  actorLinkStore,
  legacyStateReader
} = {}) {
  if (typeof actorLinkStore?.resolveRecipient !== 'function' ||
      typeof legacyStateReader?.readSnapshot !== 'function') {
    throw new TypeError('Verified actor-link and legacy state reader stores are required');
  }

  return Object.freeze({
    async readSnapshotForActor({ actorId, now } = {}) {
      if (!ACTOR_ID.test(actorId || '') ||
          !Number.isSafeInteger(now) || now < 0) {
        return { ok: false, code: 'LEGACY_ACTOR_SNAPSHOT_INPUT_INVALID' };
      }

      let identity;
      try {
        identity = await actorLinkStore.resolveRecipient({ actorId, now });
      } catch (_) {
        return {
          ok: false,
          code: 'LEGACY_ACTOR_IDENTITY_LOOKUP_UNAVAILABLE',
          retrySafe: true
        };
      }

      if (!identity?.ok || identity.actorId !== actorId ||
          !['GREEN_API', 'META_WEBHOOK'].includes(identity.provider) ||
          identity.channel !== 'WHATSAPP' ||
          identity.verified !== true || identity.active !== true ||
          typeof identity.identityVersion !== 'string' ||
          !/^\d{1,16}$/.test(identity.identityVersion) ||
          !WHATSAPP_ADDRESS.test(identity.address || '')) {
        return { ok: false, code: 'LEGACY_ACTOR_IDENTITY_NOT_VERIFIED' };
      }

      let snapshot;
      try {
        snapshot = await legacyStateReader.readSnapshot(identity.address);
      } catch (_) {
        return {
          ok: false,
          code: 'LEGACY_ACTOR_STATE_READ_UNAVAILABLE',
          retrySafe: true
        };
      }

      if (!snapshot?.ok ||
          !['LEGACY_STATE_READ', 'LEGACY_STATE_EMPTY'].includes(snapshot.outcome) ||
          snapshot.source !== 'mrai_journey_state' ||
          snapshot.actorId !== identity.address.replace(/@c\.us$/, '')) {
        return snapshot?.ok
          ? { ok: false, code: 'LEGACY_ACTOR_STATE_SOURCE_MISMATCH' }
          : snapshot;
      }

      // Deliberately replace the phone-keyed reader identity with the
      // verified Core actor ID. Keep the proof version, not the phone number.
      return Object.freeze({
        ...snapshot,
        actorId,
        sourceIdentity: Object.freeze({
          provider: identity.provider,
          channel: identity.channel,
          identityVersion: identity.identityVersion,
          verified: true
        })
      });
    }
  });
}
