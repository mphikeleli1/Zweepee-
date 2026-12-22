/**
 * Durable actor-owned professional profile persistence in Core D1.
 * The selected profile is stored separately from profile status: a person may
 * keep several ACTIVE professional profiles but must explicitly select one.
 */
const fail = (code) => ({ ok: false, code });
const validOwner = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 128;
const validProfileId = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{2,95}$/.test(value);

export function createD1ProfessionalProfileStore(db, { now = () => Date.now() } = {}) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Professional profile D1 database is required');
  }
  if (typeof now !== 'function') throw new TypeError('Professional profile clock must be a function');

  return Object.freeze({
    async listByOwner(ownerId) {
      if (!validOwner(ownerId)) throw new TypeError('Professional profile owner is required');
      const result = await db.prepare(
        'SELECT profile_json FROM mrai_professional_profiles WHERE owner_id = ? ORDER BY updated_at DESC, profile_id ASC'
      ).bind(ownerId).all();
      if (!Array.isArray(result?.results)) throw new Error('PROFESSIONAL_PROFILE_QUERY_INVALID');
      return result.results.map((row) => {
        if (typeof row.profile_json !== 'string') throw new Error('PROFESSIONAL_PROFILE_JSON_MISSING');
        return JSON.parse(row.profile_json);
      });
    },

    async save(ownerId, profile) {
      if (!validOwner(ownerId) || !profile || profile.ownerId !== ownerId ||
          !validProfileId(profile.profileId)) return false;
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return false;
      const serialized = JSON.stringify(profile);
      if (typeof serialized !== 'string' || serialized.length > 200_000) return false;
      const result = await db.prepare(`
        INSERT INTO mrai_professional_profiles
          (owner_id, profile_id, profile_json, selected, created_at, updated_at)
        VALUES (?, ?, ?, 0, ?, ?)
        ON CONFLICT(owner_id, profile_id) DO UPDATE SET
          profile_json = excluded.profile_json,
          updated_at = excluded.updated_at
      `).bind(ownerId, profile.profileId, serialized, timestamp, timestamp).run();
      return Number(result?.meta?.changes || 0) > 0;
    },

    async setActiveProfile(ownerId, profileId) {
      if (!validOwner(ownerId) || !validProfileId(profileId)) return false;
      const exists = await db.prepare(
        'SELECT 1 AS found FROM mrai_professional_profiles WHERE owner_id = ? AND profile_id = ? LIMIT 1'
      ).bind(ownerId, profileId).first();
      if (!exists) return false;
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return false;
      const results = await db.batch([
        db.prepare(
          'UPDATE mrai_professional_profiles SET selected = 0, updated_at = ? WHERE owner_id = ? AND selected = 1'
        ).bind(timestamp, ownerId),
        db.prepare(
          'UPDATE mrai_professional_profiles SET selected = 1, updated_at = ? WHERE owner_id = ? AND profile_id = ?'
        ).bind(timestamp, ownerId, profileId)
      ]);
      return Array.isArray(results) && Number(results[1]?.meta?.changes || 0) > 0;
    },

    async getActiveProfileId(ownerId) {
      if (!validOwner(ownerId)) return null;
      const row = await db.prepare(
        'SELECT profile_id FROM mrai_professional_profiles WHERE owner_id = ? AND selected = 1 LIMIT 1'
      ).bind(ownerId).first();
      return typeof row?.profile_id === 'string' ? row.profile_id : null;
    }
  });
}
