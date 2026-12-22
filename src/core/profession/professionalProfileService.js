/**
 * Actor-scoped professional profile service.
 *
 * Persistence is supplied by an owner-controlled store adapter. This service
 * validates every read/write and refuses implicit selection when a person has
 * multiple active professional profiles.
 */
import {
  validateProfessionalProfile,
  resolveProfessionalContext,
  buildProfessionalTaskContext
} from './professionalContext.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function createProfessionalProfileService({ store } = {}) {
  if (!store || typeof store.listByOwner !== 'function' ||
      typeof store.save !== 'function' || typeof store.setActiveProfile !== 'function') {
    throw new TypeError('Professional profile store must implement listByOwner(), save() and setActiveProfile()');
  }

  return Object.freeze({
    async list({ actorId } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim()) return fail('PROFESSIONAL_PROFILE_OWNER_REQUIRED');
      try {
        const records = await store.listByOwner(actorId);
        if (!Array.isArray(records)) return fail('PROFESSIONAL_PROFILE_STORE_INVALID');
        const profiles = [];
        for (const record of records) {
          const checked = validateProfessionalProfile(record, { ownerId: actorId });
          if (checked.ok) profiles.push(checked.profile);
          else return fail('PROFESSIONAL_PROFILE_RECORD_INVALID', { reason: checked.code });
        }
        return { ok: true, profiles };
      } catch (_) {
        return fail('PROFESSIONAL_PROFILE_STORE_UNAVAILABLE', { retrySafe: true });
      }
    },

    async save({ actorId, profile } = {}) {
      if (!isRecord(profile)) return fail('PROFESSIONAL_PROFILE_NOT_OBJECT');
      const checked = validateProfessionalProfile(profile, { ownerId: actorId });
      if (!checked.ok) return checked;
      try {
        const saved = await store.save(actorId, checked.profile);
        return saved === true
          ? { ok: true, outcome: 'PROFESSIONAL_PROFILE_SAVED', profile: checked.profile }
          : fail('PROFESSIONAL_PROFILE_SAVE_FAILED');
      } catch (_) {
        return fail('PROFESSIONAL_PROFILE_SAVE_FAILED', { retrySafe: true });
      }
    },

    async activate({ actorId, profileId } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim() ||
          typeof profileId !== 'string' || !profileId.trim()) return fail('PROFESSIONAL_PROFILE_SELECTION_INVALID');
      const listed = await this.list({ actorId });
      if (!listed.ok) return listed;
      if (!listed.profiles.some((profile) => profile.profileId === profileId)) {
        return fail('PROFESSIONAL_PROFILE_NOT_FOUND');
      }
      try {
        const changed = await store.setActiveProfile(actorId, profileId);
        return changed === true
          ? { ok: true, outcome: 'PROFESSIONAL_PROFILE_ACTIVATED', profileId }
          : fail('PROFESSIONAL_PROFILE_ACTIVATION_FAILED');
      } catch (_) {
        return fail('PROFESSIONAL_PROFILE_ACTIVATION_FAILED', { retrySafe: true });
      }
    },

    async resolve({ actorId, task = {} } = {}) {
      const listed = await this.list({ actorId });
      if (!listed.ok) return listed;
      let selectedId = null;
      try {
        selectedId = typeof store.getActiveProfileId === 'function'
          ? await store.getActiveProfileId(actorId)
          : null;
      } catch (_) {
        return fail('PROFESSIONAL_PROFILE_SELECTION_LOOKUP_FAILED', { retrySafe: true });
      }
      const selected = resolveProfessionalContext(listed.profiles, {
        ownerId: actorId,
        ...(selectedId ? { profileId: selectedId } : {})
      });
      if (!selected.ok) return selected;
      return buildProfessionalTaskContext(selected.profile, task);
    }
  });
}
