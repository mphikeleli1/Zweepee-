export async function findEmploymentCandidateIdentityId(db, phone) {
  const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
  if (!db?.prepare || !phoneNumber) return null;
  const row = await db.prepare(`SELECT i.identity_id
    FROM employment_candidate_identities i
    JOIN employment_candidates c ON c.candidate_id=i.legacy_candidate_id
    WHERE c.phone_number=? AND i.status='ACTIVE' LIMIT 1`).bind(phoneNumber).first();
  return row?.identity_id || null;
}
