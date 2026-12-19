import { createEncryptedVaultStore } from '../vault/encryptedVaultStore.js';
import { createVaultPinGuard } from '../vault/vaultPinGuard.js';
import { createPersonalRecordStore } from '../vault/personalRecordStore.js';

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
  const rawId = String(waId || '').trim();
  const phone = digitsOnly(rawId);
  const identities = [...new Set([rawId, phone].filter(Boolean))];
  if (!phone || !env?.DB?.prepare || typeof env.DB.batch !== 'function' ||
      !env.USERS_KV?.get || !env.USERS_KV?.delete || !env.USERS_KV?.list ||
      !env.SESSIONS_KV?.delete) {
    return { success: false, status: 'ERASURE_STORAGE_UNAVAILABLE' };
  }
  for (const store of [env.RESUMES_KV, env.USERS_KV]) {
    if (store && (typeof store.delete !== 'function' || typeof store.list !== 'function')) {
      return { success: false, status: 'ERASURE_STORAGE_UNAVAILABLE' };
    }
  }

  const profileKeys = identities.map(id => 'users:' + id);
  const profile = {};
  for (const key of profileKeys) {
    const profileRaw = await env.USERS_KV?.get?.(key);
    try { if (profileRaw) Object.assign(profile, JSON.parse(profileRaw)); } catch { /* malformed legacy profile */ }
  }
  const candidate = await env.DB.prepare(
    'SELECT candidate_id, profile_json FROM employment_candidates WHERE phone_number = ?'
  ).bind(phone).first();
  let candidateProfile = {};
  try { candidateProfile = candidate?.profile_json ? JSON.parse(candidate.profile_json) : {}; } catch { candidateProfile = {}; }
  const candidateIdentity = candidate?.candidate_id
    ? await env.DB.prepare('SELECT identity_id FROM employment_candidate_identities WHERE legacy_candidate_id=? AND status=\'ACTIVE\' LIMIT 1')
      .bind(candidate.candidate_id).first()
    : null;
  const identityId = candidateIdentity?.identity_id || '__no_candidate_identity__';
  const identityCvRows = candidateIdentity
    ? await env.DB.prepare('SELECT document_object_key FROM employment_candidate_cv_documents WHERE identity_id=?')
      .bind(identityId).all()
    : { results: [] };
  const printCvRows = candidateIdentity
    ? await env.DB.prepare('SELECT document_object_key FROM employment_cv_print_grants WHERE identity_id=?')
      .bind(identityId).all()
    : { results: [] };

  // Application packs and onboarding state can hold CV object keys that are
  // not stored in the candidate's primary profile. Read them before deleting
  // the records so every private copy can be removed in the same erasure.
  const applicationPackKeys = [];
  const applicationPackCvKeys = new Set();
  if (env.USERS_KV?.list) {
    const prefix = `employment_application_pack:${phone}:`;
    let cursor;
    do {
      const page = await env.USERS_KV.list({ prefix, cursor, limit: 1000 });
      for (const item of page.keys || []) {
        applicationPackKeys.push(item.name);
        const raw = await env.USERS_KV.get(item.name);
        try {
          const record = raw ? JSON.parse(raw) : null;
          if (typeof record?.cvStorageKey === 'string') applicationPackCvKeys.add(record.cvStorageKey);
        } catch { /* malformed pack metadata cannot supply a storage key */ }
      }
      cursor = page.list_complete ? undefined : page.cursor;
      if (!page.list_complete && !cursor) throw new Error('APPLICATION_PACK_LIST_INCOMPLETE');
    } while (cursor);
  }

  const onboardingKeys = identities.map(identity => `job_onboard:${identity}`);
  const onboardingStates = [];
  for (const key of onboardingKeys) {
    const raw = await env.USERS_KV?.get?.(key);
    try { if (raw) onboardingStates.push(JSON.parse(raw)); } catch { /* malformed legacy onboarding state */ }
  }

  let googleAccountsRevoked = 0;
  let googleRevocationUnconfirmed = 0;
  const googleRows = await env.DB.prepare(
    'SELECT user_id, email FROM mrai_google_accounts WHERE user_id IN (?, ?)'
  ).bind(rawId, phone).all();
  for (const account of googleRows.results || []) {
    if (!googleOAuth) {
      googleRevocationUnconfirmed += 1;
      continue;
    }
    try {
      await googleOAuth.revoke({ userId: account.user_id, email: account.email });
      googleAccountsRevoked += 1;
    } catch {
      // Local credentials are still erased below. The user must also remove
      // mrAI access in their Google Account if Google's revoke endpoint failed.
      googleRevocationUnconfirmed += 1;
    }
  }

  // Remove the new encrypted Vault, PIN verifier, consent settings and
  // personal activity records before reporting account erasure as complete.
  // These stores are enabled only when the dedicated secret and R2 binding exist.
  // A missing secret must not make us report success while encrypted Vault
  // documents still exist. Check the table itself first; if rows exist, fail
  // closed because the owner pseudonym cannot be derived without the secret.
  if (!env?.VAULT_DATA_ENCRYPTION_KEY) {
    // PINs, consent controls and activity records are also keyed/encrypted with
    // this secret. If any such table contains data, erasure cannot safely
    // identify or decrypt the owner's rows; do not report a false success.
    const personalTables = [
      'mrai_vault_items', 'mrai_vault_pin', 'mrai_vault_pin_sessions',
      'mrai_vault_pin_challenges', 'mrai_personal_controls', 'mrai_personal_records'
    ];
    const existingTables = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name IN (?, ?, ?, ?, ?, ?)"
    ).bind(...personalTables).all();
    for (const row of existingTables.results || []) {
      const table = personalTables.find(name => name === row.name);
      if (!table) continue;
      const count = await env.DB.prepare('SELECT COUNT(*) AS total FROM ' + table).first();
      if (Number(count?.total || 0) > 0) throw new Error('VAULT_ENCRYPTION_KEY_UNAVAILABLE_FOR_ERASURE');
    }
  } else {
    // If Vault data is enabled, never claim erasure while its document bucket
    // is unavailable. Personal activity and PIN data share the same key.
    if (!env?.MRAI_VAULT_BUCKET) throw new Error('VAULT_BUCKET_UNAVAILABLE_FOR_ERASURE');
    const vault = createEncryptedVaultStore({
      db: env.DB, bucket: env.MRAI_VAULT_BUCKET,
      encryptionSecret: env.VAULT_DATA_ENCRYPTION_KEY
    });
    const pin = createVaultPinGuard({ db: env.DB, encryptionSecret: env.VAULT_DATA_ENCRYPTION_KEY });
    const records = createPersonalRecordStore({ db: env.DB, encryptionSecret: env.VAULT_DATA_ENCRYPTION_KEY });
    // Different entry points may have retained either the original WhatsApp
    // sender form or its digits-only phone form. Erase both owner namespaces.
    for (const identity of identities) {
      await vault.eraseOwner(identity);
      await pin.erase(identity);
      await records.erase(identity);
    }
  }

  const statements = [
    env.DB.prepare('DELETE FROM employment_application_events WHERE application_id IN (SELECT application_id FROM employment_applications WHERE candidate_id = ?)').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_recruitment_audit WHERE application_id IN (SELECT application_id FROM employment_applications WHERE candidate_id = ?)').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_candidate_access_events WHERE identity_id = ?').bind(identityId),
    // Contact rows are separately stored against the candidate identity. Remove
    // them before deleting the parent identity so no phone/email survives and
    // foreign-key enforcement cannot block the erasure batch.
    env.DB.prepare('DELETE FROM employment_candidate_contacts WHERE identity_id = ?').bind(identityId),
    env.DB.prepare('DELETE FROM employment_cv_print_grants WHERE identity_id = ?').bind(identityId),
    env.DB.prepare('DELETE FROM employment_candidate_cv_documents WHERE identity_id = ?').bind(identityId),
    env.DB.prepare('DELETE FROM employment_candidate_recovery_credentials WHERE identity_id = ?').bind(identityId),
    env.DB.prepare('DELETE FROM employment_assisted_sessions WHERE identity_id = ?').bind(identityId),
    env.DB.prepare('DELETE FROM employment_assisted_access_grants WHERE identity_id = ?').bind(identityId),
    env.DB.prepare('DELETE FROM employment_candidate_identities WHERE identity_id = ?').bind(identityId),
    env.DB.prepare('DELETE FROM employment_candidate_notifications WHERE candidate_id = ?').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_outreach WHERE candidate_id = ?').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_applications WHERE candidate_id = ?').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_candidates WHERE phone_number = ?').bind(phone),
    env.DB.prepare('DELETE FROM mrai_journey_state WHERE phone_number = ?').bind(phone),
    env.DB.prepare('DELETE FROM mrai_self_model WHERE actor_id IN (?, ?)').bind(rawId, phone),
    env.DB.prepare('DELETE FROM mrai_executions WHERE user_id IN (?, ?)').bind(rawId, phone),
    env.DB.prepare('DELETE FROM agent_executions WHERE actor_id IN (?, ?)').bind(rawId, phone),
    env.DB.prepare('DELETE FROM mrai_google_oauth_states WHERE user_id IN (?, ?)').bind(rawId, phone),
    env.DB.prepare('DELETE FROM mrai_google_accounts WHERE user_id IN (?, ?)').bind(rawId, phone),
    env.DB.prepare('DELETE FROM abuse_message_events WHERE user_id IN (?, ?)').bind(rawId, phone),
    env.DB.prepare('DELETE FROM abuse_cooldowns WHERE user_id IN (?, ?)').bind(rawId, phone),
    env.DB.prepare('DELETE FROM abuse_daily_listings WHERE user_id IN (?, ?)').bind(rawId, phone),
    env.DB.prepare('DELETE FROM sentinel_approvals WHERE user_id IN (?, ?)').bind(rawId, phone),
    // Keep financial/order evidence, but remove the customer's direct identifiers
    // and delivery address. Do not erase amounts, item details or provider references.
    env.DB.prepare("UPDATE restaurant_orders SET customer_phone = 'DELETED', delivery_address = '[REDACTED]', updated_at = ? WHERE replace(replace(customer_phone, '+', ''), ' ', '') = ?").bind(Date.now(), phone),
    // Preserve the business entity, but remove the departed person's contact data
    // and pause owner-operated storefronts so they cannot keep accepting orders.
    env.DB.prepare("UPDATE restaurant_menus SET owner_phone = 'DELETED-' || restaurant_id, status = 'PAUSED', updated_at = ? WHERE replace(replace(owner_phone, '+', ''), ' ', '') = ?").bind(Date.now(), phone),
    env.DB.prepare("UPDATE employment_employers SET contact_name = NULL, contact_email = NULL, contact_phone = NULL, updated_at = ? WHERE replace(contact_phone, '+', '') = ?").bind(Date.now(), phone),
    env.DB.prepare("UPDATE employment_employer_registration_requests SET contact_name = 'Deleted account', contact_email = 'deleted+' || request_id || '@example.invalid', contact_phone = 'DELETED', updated_at = ? WHERE replace(contact_phone, '+', '') = ?").bind(Date.now(), phone),
    env.DB.prepare("UPDATE employment_employer_access_tokens SET revoked_at = ?, token_label = 'Revoked after account erasure', created_by = 'DELETED' WHERE created_by = ? AND revoked_at IS NULL").bind(Date.now(), phone),
    env.DB.prepare("UPDATE employment_recruitment_audit SET actor = 'DELETED' WHERE actor = ?").bind(phone)
  ];
  // Remove every CV object under this account's hashed storage prefix. Scan both
  // the dedicated resume namespace and the legacy user namespace if present.
  const resumePrefixes = [...new Set(await Promise.all(identities.map(async id => 'job-resumes/' + await sha256Hex(id) + '/')))];
  let resumeObjectsDeleted = 0;
  for (const store of [env.RESUMES_KV, env.USERS_KV]) {
    for (const prefix of resumePrefixes) resumeObjectsDeleted += await deletePrefix(store, prefix);
  }
  // Application-specific CVs use a candidate-ID namespace. Sweep the whole
  // namespace as well as profile-listed keys so orphaned/older CV versions
  // cannot survive merely because their metadata was missing or malformed.
  if (candidate?.candidate_id) {
    const applicationCvPrefix = `candidate-application-cv/${candidate.candidate_id}/`;
    for (const store of [env.RESUMES_KV, env.USERS_KV]) {
      resumeObjectsDeleted += await deletePrefix(store, applicationCvPrefix);
    }
  }
  const applicationDocuments = Object.values(
    candidateProfile?.applicationCvDocuments && typeof candidateProfile.applicationCvDocuments === 'object'
      ? candidateProfile.applicationCvDocuments : {}
  );
  const onboardingCvKeys = onboardingStates.flatMap(state => {
    const data = state?.data || {};
    const jobProfile = data?.jobProfile || data?.candidateProfile || {};
    return [
      data.cvObjectKey, data.resumeObjectKey, data.pendingCvDocument?.objectKey,
      jobProfile.cvObjectKey, jobProfile.resumeObjectKey
    ];
  });
  const explicitResumeKeys = new Set([
    profile?.cvObjectKey, profile?.resumeObjectKey,
    profile?.jobProfile?.cvObjectKey, profile?.jobProfile?.resumeObjectKey,
    candidateProfile?.cvObjectKey, candidateProfile?.resumeObjectKey,
    ...(Array.isArray(profile?.pendingDocuments) ? profile.pendingDocuments.map(x => x?.objectKey) : []),
    ...(Array.isArray(candidateProfile?.pendingDocuments) ? candidateProfile.pendingDocuments.map(x => x?.objectKey) : []),
    ...(Array.isArray(candidateProfile?.documents) ? candidateProfile.documents.map(x => x?.objectKey) : []),
    ...applicationDocuments.map(document => document?.objectKey),
    ...(identityCvRows.results || []).map(row => row.document_object_key),
    ...(printCvRows.results || []).map(row => row.document_object_key),
    ...onboardingCvKeys,
    ...applicationPackCvKeys
  ].filter(key => typeof key === 'string' && key.length > 0));

  // Tailored application packs retain a PDF token and its matching Word copy.
  // Remove both, even if the user had not yet approved the CV.
  for (const key of [...explicitResumeKeys]) {
    const generatedMatch = key.match(/^generated-cv\/([a-f0-9]{64})$/i);
    if (generatedMatch) explicitResumeKeys.add(`generated-cv-docx/${generatedMatch[1]}`);
  }
  for (const key of explicitResumeKeys) {
    for (const store of [env.RESUMES_KV, env.USERS_KV]) {
      if (store?.delete) await store.delete(key);
    }
  }
  for (const key of applicationPackKeys) await env.USERS_KV?.delete?.(key);
  for (const key of onboardingKeys) await env.USERS_KV?.delete?.(key);

  // Delete database records only after all discoverable CV objects and their
  // metadata have been removed. If object deletion fails, a retry can still
  // read the candidate identity/document rows and finish the cleanup.
  await env.DB.batch(statements);

  for (const identity of identities) {
    for (const key of ['users:' + identity, 'bizprofile:' + identity, 'ledger:' + identity]) {
      await env.USERS_KV?.delete?.(key);
    }
    await env.SESSIONS_KV?.delete?.('session:' + identity);
    await env.SESSIONS_KV?.delete?.('interpretations:' + identity);
    await env.SESSIONS_KV?.delete?.('ailog:' + identity);
  }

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
