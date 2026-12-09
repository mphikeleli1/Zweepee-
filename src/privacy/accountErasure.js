const digitsOnly = (value) => String(value || '').replace(/[^0-9]/g, '');

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function deletePrefix(store, prefix) {
  if (!store) return 0;
  if (typeof store.list !== 'function' || typeof store.delete !== 'function') {
    throw new Error('PERSONAL_STORAGE_LIST_DELETE_UNAVAILABLE');
  }
  let cursor;
  let deleted = 0;
  do {
    const page = await store.list({ prefix, cursor, limit: 1000 });
    for (const item of page.keys || []) {
      await store.delete(item.name);
      deleted += 1;
    }
    cursor = page.list_complete ? undefined : page.cursor;
    if (!page.list_complete && !cursor) throw new Error('PERSONAL_STORAGE_LIST_INCOMPLETE');
  } while (cursor);
  return deleted;
}

/**
 * Erase the WhatsApp user's personal account data.
 * Financial/order evidence is retained only in anonymised form for reconciliation
 * and statutory recordkeeping. Business/employer records are not deleted.
 */
export async function erasePersonalAccount({ env, waId, googleOAuth = null }) {
  const phone = digitsOnly(waId);
  if (!phone || !env?.DB?.prepare || typeof env.DB.batch !== 'function') {
    return { success: false, status: 'ERASURE_STORAGE_UNAVAILABLE' };
  }

  const profileKey = 'users:' + phone;
  const profileRaw = await env.USERS_KV?.get?.(profileKey);
  let profile = {};
  try { profile = profileRaw ? JSON.parse(profileRaw) : {}; } catch { profile = {}; }
  const candidate = await env.DB.prepare(
    'SELECT candidate_id, profile_json FROM employment_candidates WHERE phone_number = ?'
  ).bind(phone).first();
  let candidateProfile = {};
  try { candidateProfile = candidate?.profile_json ? JSON.parse(candidate.profile_json) : {}; } catch { candidateProfile = {}; }

  // Remove every CV object under this account's hashed storage prefix. Scan both
  // the dedicated resume namespace and the legacy user namespace if present.
  const resumePrefix = 'job-resumes/' + await sha256Hex(phone) + '/';
  let resumeObjectsDeleted = 0;
  for (const store of [env.RESUMES_KV, env.USERS_KV]) {
    resumeObjectsDeleted += await deletePrefix(store, resumePrefix);
  }
  const explicitResumeKeys = new Set([
    profile?.jobProfile?.resumeObjectKey,
    candidateProfile?.resumeObjectKey,
    ...(Array.isArray(profile?.pendingDocuments) ? profile.pendingDocuments.map(x => x?.objectKey) : []),
    ...(Array.isArray(candidateProfile?.pendingDocuments) ? candidateProfile.pendingDocuments.map(x => x?.objectKey) : []),
    ...(Array.isArray(candidateProfile?.documents) ? candidateProfile.documents.map(x => x?.objectKey) : [])
  ].filter(key => typeof key === 'string' && key.length > 0));
  for (const key of explicitResumeKeys) {
    for (const store of [env.RESUMES_KV, env.USERS_KV]) {
      if (store?.delete) await store.delete(key);
    }
  }

  let googleAccountsRevoked = 0;
  let googleRevocationUnconfirmed = 0;
  if (googleOAuth) {
    const accounts = await googleOAuth.listAccounts(phone);
    for (const account of accounts) {
      try {
        await googleOAuth.revoke({ userId: phone, email: account.email });
        googleAccountsRevoked += 1;
      } catch {
        // Local credentials are still erased below. The user must also remove
        // mrAI access in their Google Account if Google's revoke endpoint failed.
        googleRevocationUnconfirmed += 1;
      }
    }
  }

  const statements = [
    env.DB.prepare('DELETE FROM employment_application_events WHERE application_id IN (SELECT application_id FROM employment_applications WHERE candidate_id = ?)').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_recruitment_audit WHERE application_id IN (SELECT application_id FROM employment_applications WHERE candidate_id = ?)').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_candidate_notifications WHERE candidate_id = ?').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_outreach WHERE candidate_id = ?').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_applications WHERE candidate_id = ?').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_candidates WHERE phone_number = ?').bind(phone),
    env.DB.prepare('DELETE FROM mrai_journey_state WHERE phone_number = ?').bind(phone),
    env.DB.prepare('DELETE FROM mrai_self_model WHERE actor_id = ?').bind(phone),
    env.DB.prepare('DELETE FROM mrai_executions WHERE user_id = ?').bind(phone),
    env.DB.prepare('DELETE FROM agent_executions WHERE actor_id = ?').bind(phone),
    env.DB.prepare('DELETE FROM mrai_google_oauth_states WHERE user_id = ?').bind(phone),
    env.DB.prepare('DELETE FROM mrai_google_accounts WHERE user_id = ?').bind(phone),
    // Keep financial/order evidence, but remove the customer's direct identifiers
    // and delivery address. Do not erase amounts, item details or provider references.
    env.DB.prepare("UPDATE restaurant_orders SET customer_phone = 'DELETED', delivery_address = '[REDACTED]', updated_at = ? WHERE customer_phone = ?").bind(Date.now(), phone)
  ];
  await env.DB.batch(statements);

  for (const key of [profileKey, 'bizprofile:' + phone, 'ledger:' + phone]) {
    await env.USERS_KV?.delete?.(key);
  }
  await env.SESSIONS_KV?.delete?.('session:' + phone);
  await env.SESSIONS_KV?.delete?.('interpretations:' + phone);

  return {
    success: true,
    status: googleRevocationUnconfirmed ? 'ERASED_GOOGLE_REVOCATION_UNCONFIRMED' : 'ERASED',
    resumeObjectsDeleted,
    googleAccountsRevoked,
    googleRevocationUnconfirmed,
    retainedRecords: ['Anonymised order/payment evidence required for financial reconciliation and statutory recordkeeping.'],
    followUp: googleRevocationUnconfirmed
      ? 'Remove mrAI access from your Google Account security settings; Google did not confirm every revocation.'
      : null
  };
}
