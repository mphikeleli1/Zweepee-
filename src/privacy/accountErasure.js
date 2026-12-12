import { hashApprovalPayload, consumeActionApproval } from '../lib/approvalLedger.js';

function accountErasureActorId(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^(\+?\d{10,15})(?:@(c\.us|s\.whatsapp\.net))?$/i);
  return match ? match[1].replace(/^\+/, '') : '';
}

export const ACCOUNT_ERASURE_APPROVAL_TTL_MS = 10 * 60 * 1000;

export async function createAccountErasureApproval(waId, now = Date.now()) {
  const actorId = accountErasureActorId(waId);
  if (!/^\d{10,15}$/.test(actorId)) throw new TypeError('INVALID_ERASURE_ACTOR');
  const action = 'ERASE_PERSONAL_ACCOUNT';
  const scopeVersion = 1;
  const approvalId = crypto.randomUUID();
  const payloadHash = await hashApprovalPayload({ actorId, action, resourceId: actorId, scopeVersion });
  return {
    action, scopeVersion, actorId, approvalId, payloadHash,
    requestedAt: now, expiresAt: now + ACCOUNT_ERASURE_APPROVAL_TTL_MS
  };
}

export async function isAccountErasureApprovalValid(approval, now = Date.now(), waId = null) {
  const requestedAt = Number(approval?.requestedAt);
  const expiresAt = Number(approval?.expiresAt);
  const actorId = accountErasureActorId(waId ?? approval?.actorId ?? '');
  if (approval?.action !== 'ERASE_PERSONAL_ACCOUNT' || approval.scopeVersion !== 1 ||
      !/^\d{10,15}$/.test(actorId) || actorId !== approval.actorId ||
      typeof approval.approvalId !== 'string' || !approval.approvalId ||
      !/^[a-f0-9]{64}$/i.test(String(approval.payloadHash || '')) ||
      !Number.isFinite(requestedAt) || requestedAt > now + 60 * 1000 ||
      !Number.isFinite(expiresAt) || expiresAt <= now || expiresAt <= requestedAt ||
      expiresAt - requestedAt > ACCOUNT_ERASURE_APPROVAL_TTL_MS) return false;
  const expectedHash = await hashApprovalPayload({
    actorId, action: approval.action, resourceId: actorId, scopeVersion: approval.scopeVersion
  });
  return expectedHash === approval.payloadHash;
}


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
export async function erasePersonalAccount({ env, waId, approval, googleOAuth = null }) {
  const rawId = String(waId || '').trim();
  const phone = digitsOnly(rawId);
  const identities = [...new Set([rawId, phone].filter(Boolean))];
  if (!phone || !env?.DB?.prepare || typeof env.DB.batch !== 'function') {
    return { success: false, status: 'ERASURE_STORAGE_UNAVAILABLE' };
  }
  if (!(await isAccountErasureApprovalValid(approval, Date.now(), rawId))) {
    return { success: false, status: 'ERASURE_APPROVAL_INVALID' };
  }
  const consumedApproval = await consumeActionApproval(env.DB, {
    userId: rawId, approvalId: approval.approvalId, domain: 'PRIVACY',
    action: 'ERASE_PERSONAL_ACCOUNT', resourceId: phone,
    payloadHash: approval.payloadHash, now: Date.now()
  });
  if (!consumedApproval) return { success: false, status: 'ERASURE_APPROVAL_NOT_FOUND' };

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

  const statements = [
    env.DB.prepare('DELETE FROM employment_application_events WHERE application_id IN (SELECT application_id FROM employment_applications WHERE candidate_id = ?)').bind(candidate?.candidate_id || '__no_candidate__'),
    env.DB.prepare('DELETE FROM employment_recruitment_audit WHERE application_id IN (SELECT application_id FROM employment_applications WHERE candidate_id = ?)').bind(candidate?.candidate_id || '__no_candidate__'),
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
    // The exact erasure approval was already consumed through the shared ledger.
    // Do not bulk-delete actor locks here: a different action may have been
    // reserved while external Google revocation was in progress.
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
  await env.DB.batch(statements);

  // Remove every CV object under this account's hashed storage prefix. Scan both
  // the dedicated resume namespace and the legacy user namespace if present.
  const resumePrefixes = [...new Set(await Promise.all(identities.map(async id => 'job-resumes/' + await sha256Hex(id) + '/')))];
  let resumeObjectsDeleted = 0;
  for (const store of [env.RESUMES_KV, env.USERS_KV]) {
    for (const prefix of resumePrefixes) resumeObjectsDeleted += await deletePrefix(store, prefix);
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
