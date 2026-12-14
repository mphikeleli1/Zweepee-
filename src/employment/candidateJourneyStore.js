const MAX_STATE_BYTES = 128 * 1024;

function validDb(db) {
  return !!db?.prepare;
}

function validIdentityId(value) {
  return typeof value === 'string' && /^identity_[A-Za-z0-9_-]{8,100}$/.test(value);
}

function normaliseState(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return null;
  if (typeof state.step !== 'string' || !state.step.trim() || state.step.length > 100) return null;
  const encoded = JSON.stringify(state);
  if (new TextEncoder().encode(encoded).length > MAX_STATE_BYTES) return null;
  return encoded;
}

/**
 * Candidate-owned onboarding state. The identity ID is the owner key;
 * a WhatsApp number, helper phone, or email address is deliberately not accepted.
 */
export async function getCandidateJourneyState({ db, identityId } = {}) {
  if (!validDb(db) || !validIdentityId(identityId)) {
    return { success: false, status: 'INVALID_REQUEST', state: null };
  }
  const identity = await db.prepare(`
    SELECT identity_id FROM employment_candidate_identities
    WHERE identity_id=? AND status='ACTIVE' LIMIT 1
  `).bind(identityId).first();
  if (!identity) return { success: false, status: 'CANDIDATE_NOT_FOUND', state: null };

  const row = await db.prepare(`
    SELECT state_json, updated_at FROM employment_candidate_journey_states
    WHERE identity_id=? LIMIT 1
  `).bind(identityId).first();
  if (!row) return { success: true, status: 'EMPTY', identityId, state: { step: 'AWAITING_INTENT', data: {} }, updatedAt: null };

  let state;
  try { state = JSON.parse(row.state_json); } catch { state = null; }
  if (!state || typeof state !== 'object' || Array.isArray(state) ||
      typeof state.step !== 'string' || !state.data || typeof state.data !== 'object' || Array.isArray(state.data)) {
    return { success: false, status: 'CORRUPT_STATE', identityId, state: null };
  }
  return { success: true, status: 'RESTORED', identityId, state, updatedAt: Number(row.updated_at) || null };
}

export async function saveCandidateJourneyState({ db, identityId, state, now = Date.now() } = {}) {
  if (!validDb(db) || !validIdentityId(identityId)) return { success: false, status: 'INVALID_REQUEST' };
  const encoded = normaliseState(state);
  if (!encoded) return { success: false, status: 'INVALID_STATE' };
  const identity = await db.prepare(`
    SELECT identity_id FROM employment_candidate_identities
    WHERE identity_id=? AND status='ACTIVE' LIMIT 1
  `).bind(identityId).first();
  if (!identity) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
  await db.prepare(`
    INSERT INTO employment_candidate_journey_states (identity_id, state_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(identity_id) DO UPDATE SET state_json=excluded.state_json, updated_at=excluded.updated_at
  `).bind(identityId, encoded, now).run();
  return { success: true, status: 'SAVED', identityId, updatedAt: now };
}

export async function deleteCandidateJourneyState({ db, identityId } = {}) {
  if (!validDb(db) || !validIdentityId(identityId)) return { success: false, status: 'INVALID_REQUEST' };
  const result = await db.prepare(
    'DELETE FROM employment_candidate_journey_states WHERE identity_id=?'
  ).bind(identityId).run();
  return { success: true, status: 'DELETED', identityId, changes: Number(result?.meta?.changes) || 0 };
}

/**
 * KV-compatible adapter for the existing conversational onboarding engine.
 * It accepts only job_onboard:<identity_id> keys, so callers cannot accidentally
 * persist candidate-owned state under a helper's WhatsApp number.
 */
export class CandidateIdentityJourneyKV {
  constructor(db) {
    this.db = db;
  }

  parseKey(key) {
    const match = /^job_onboard:(identity_[A-Za-z0-9_-]{8,100})$/.exec(String(key || ''));
    return match?.[1] || null;
  }

  async get(key) {
    const identityId = this.parseKey(key);
    if (!identityId) return null;
    const result = await getCandidateJourneyState({ db: this.db, identityId });
    return result.success && result.status !== 'EMPTY' ? JSON.stringify(result.state) : null;
  }

  async put(key, value) {
    const identityId = this.parseKey(key);
    if (!identityId) throw new Error('Candidate identity journey key is invalid.');
    let state;
    try { state = JSON.parse(value); } catch { throw new Error('Candidate journey state is invalid JSON.'); }
    const result = await saveCandidateJourneyState({ db: this.db, identityId, state });
    if (!result.success) throw new Error(`Candidate journey state was not saved: ${result.status}`);
  }

  async delete(key) {
    const identityId = this.parseKey(key);
    if (!identityId) return;
    await deleteCandidateJourneyState({ db: this.db, identityId });
  }
}

/** Resolve only the pre-existing identity link; never infer identity from a helper's phone. */
export async function getCandidateIdentityIdForLegacyCandidate({ db, candidateId } = {}) {
  if (!validDb(db) || typeof candidateId !== 'string' || !candidateId.trim()) {
    return { success: false, status: 'INVALID_REQUEST' };
  }
  const row = await db.prepare(`
    SELECT identity_id FROM employment_candidate_identities
    WHERE legacy_candidate_id=? AND status='ACTIVE' LIMIT 1
  `).bind(candidateId).first();
  return row?.identity_id
    ? { success: true, status: 'IDENTITY_FOUND', identityId: row.identity_id }
    : { success: false, status: 'IDENTITY_NOT_FOUND' };
}
