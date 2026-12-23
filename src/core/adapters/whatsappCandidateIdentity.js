/**
 * Resolve a trusted WhatsApp actor to an existing candidate-owned identity.
 *
 * The phone number is used only as the authenticated WhatsApp contact key.
 * It is never treated as a candidate ID or identity ID. The opaque identity
 * must already be linked to the legacy candidate row by migration 0045.
 */
function phoneDigits(value) {
  return typeof value === 'string' ? value.replace(/[^0-9]/g, '') : '';
}

function parseProfile(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('CANDIDATE_PROFILE_DATA_INVALID');
  let parsed;
  try { parsed = JSON.parse(value); } catch { throw new Error('CANDIDATE_PROFILE_DATA_INVALID'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('CANDIDATE_PROFILE_DATA_INVALID');
  }
  return parsed;
}

export function createWhatsAppCandidateProfileResolver({ db } = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1 database is required for candidate identity resolution');
  }

  return async function resolveCandidateProfile(actorId) {
    const phone = phoneDigits(actorId);
    if (phone.length < 7 || phone.length > 15) return null;

    // New candidates are first persisted by the existing candidate-owned
    // onboarding store. Provision the opaque identity link from that exact row;
    // never derive an identity ID from the phone number.
    const linked = await db.prepare(`
      SELECT identity_id FROM employment_candidate_identities
      WHERE legacy_candidate_id = (
        SELECT candidate_id FROM employment_candidates
        WHERE phone_number = ? AND status = 'ACTIVE' LIMIT 1
      ) AND status = 'ACTIVE' LIMIT 1
    `).bind(phone).first();
    if (!linked) {
      await db.prepare(`
        INSERT OR IGNORE INTO employment_candidate_identities
          (identity_id, legacy_candidate_id, full_name, profile_json, status, created_at, updated_at)
        SELECT 'identity_' || lower(hex(randomblob(16))), candidate_id,
          full_name, profile_json, status, created_at, updated_at
        FROM employment_candidates
        WHERE phone_number = ? AND status = 'ACTIVE'
      `).bind(phone).run();
    }

    const result = await db.prepare(`
      SELECT i.identity_id, c.candidate_id, c.full_name, c.phone_number,
        c.target_role, c.location, c.profile_json, c.updated_at
      FROM employment_candidate_identities i
      JOIN employment_candidates c
        ON c.candidate_id = i.legacy_candidate_id
      WHERE c.phone_number = ?
        AND c.status = 'ACTIVE'
        AND i.status = 'ACTIVE'
      LIMIT 2
    `).bind(phone).all();

    const rows = Array.isArray(result?.results) ? result.results : [];
    // A duplicated or ambiguous mapping must never choose an arbitrary person.
    if (rows.length > 1) throw new Error('CANDIDATE_IDENTITY_MAPPING_AMBIGUOUS');
    if (rows.length === 0) return null;

    const row = rows[0];
    if (!row.identity_id || !row.candidate_id || !row.full_name ||
        phoneDigits(row.phone_number) !== phone) {
      throw new Error('CANDIDATE_IDENTITY_MAPPING_INVALID');
    }

    const profile = parseProfile(row.profile_json);
    return {
      ...profile,
      identityId: String(row.identity_id),
      candidateId: String(row.candidate_id),
      fullName: String(row.full_name),
      name: String(row.full_name),
      phone: profile.phone || ('+' + phone),
      targetRole: profile.targetRole || String(row.target_role || ''),
      location: profile.location || String(row.location || ''),
      profileUpdatedAt: Number(row.updated_at)
    };
  };
}
