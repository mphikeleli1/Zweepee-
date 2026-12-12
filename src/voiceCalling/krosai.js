/**
 * KrosAI outbound calling adapter.
 *
 * This is infrastructure only. Callers must obtain explicit user approval
 * before invoking it; this module enforces that requirement as a second gate.
 * No call is placed unless all credentials and a verified agent/number exist.
 */

async function hashIdentifier(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

const KROSAI_API_URL = 'https://api.krosai.com/v1/calls';
const MAX_CALL_ATTEMPTS_PER_USER_PER_DAY = 5;

async function consumeDailyCallQuota(db, userId) {
  if (!db?.prepare || !/^\d{7,20}$/.test(String(userId || ''))) {
    return { allowed: false, status: 'CALL_LIMITER_UNAVAILABLE' };
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(userId))));
  const userKey = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  const day = new Date().toISOString().slice(0, 10);
  const timestamp = Math.floor(Date.now() / 1000);
  const row = await db.prepare(`
    INSERT INTO outbound_call_daily_limits (user_key, day_key, calls_count, updated_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(user_key, day_key) DO UPDATE SET
      calls_count = calls_count + 1,
      updated_at = excluded.updated_at
    WHERE calls_count < ${MAX_CALL_ATTEMPTS_PER_USER_PER_DAY}
    RETURNING calls_count
  `).bind(userKey, day, timestamp).first();
  return row ? { allowed: true, remaining: MAX_CALL_ATTEMPTS_PER_USER_PER_DAY - row.calls_count } :
    { allowed: false, status: 'DAILY_CALL_LIMIT_REACHED' };
}

export function isE164PhoneNumber(value) {
  return /^\+[1-9]\d{7,14}$/.test(String(value || '').trim());
}

export async function startKrosAiOutboundCall({
  env,
  userId,
  toNumber,
  authorized,
  purpose,
  metadata = {},
  actionId,
  fetchImpl = (...args) => fetch(...args)
}) {
  if (authorized !== true) {
    return { success: false, status: 'USER_APPROVAL_REQUIRED' };
  }

  const apiKey = String(env?.KROS_API_KEY || '').trim();
  const fromNumber = String(env?.KROSAI_FROM_NUMBER || '').trim();
  const agentId = String(env?.KROSAI_AGENT_ID || '').trim();

  if (!apiKey || !fromNumber || !agentId) {
    return { success: false, status: 'KROSAI_NOT_CONFIGURED' };
  }
  if (!isE164PhoneNumber(fromNumber) || !isE164PhoneNumber(toNumber)) {
    return { success: false, status: 'INVALID_PHONE_NUMBER' };
  }
  // Calls are currently restricted to South African destinations. Premium-rate
  // 0900 ranges are explicitly blocked; international destinations stay disabled.
  if (!fromNumber.startsWith('+27') || !toNumber.startsWith('+27') || /^\+27900/.test(toNumber)) {
    return { success: false, status: 'DESTINATION_NOT_ALLOWED' };
  }
  if (!String(purpose || '').trim()) {
    return { success: false, status: 'CALL_PURPOSE_REQUIRED' };
  }

  if (!env?.DB?.prepare || !/^[0-9a-f-]{36}$/i.test(String(actionId || ''))) {
    return { success: false, status: 'ACTION_LEDGER_UNAVAILABLE' };
  }
  const userKey = await hashIdentifier(String(userId));
  const destinationHash = await hashIdentifier(String(toNumber).trim());
  const purposeHash = await hashIdentifier(String(purpose).trim());
  const actionClaim = await env.DB.prepare(`
    INSERT INTO outbound_call_actions
      (action_id, user_key, destination_hash, purpose_hash, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'PROCESSING', ?, ?)
    ON CONFLICT(action_id) DO NOTHING
    RETURNING action_id
  `).bind(String(actionId), userKey, destinationHash, purposeHash,
    Date.now(), Date.now()).first();
  if (!actionClaim?.action_id) {
    const existing = await env.DB.prepare(`
      SELECT status, provider_call_id, user_key, destination_hash, purpose_hash
      FROM outbound_call_actions WHERE action_id = ?
    `).bind(String(actionId)).first();
    if (!existing || existing.user_key !== userKey ||
        existing.destination_hash !== destinationHash ||
        existing.purpose_hash !== purposeHash) {
      return { success: false, status: 'ACTION_IDENTITY_MISMATCH' };
    }
    return { success: false, status: existing.status === 'ACCEPTED' ? 'ACTION_ALREADY_ACCEPTED' : 'ACTION_ALREADY_CLAIMED', callId: existing.provider_call_id || null };
  }
  const quota = await consumeDailyCallQuota(env?.DB, userId);
  if (!quota.allowed) {
    await env.DB.prepare("UPDATE outbound_call_actions SET status='REJECTED', last_error_code=?, updated_at=? WHERE action_id=? AND status='PROCESSING'")
      .bind(quota.status, Date.now(), String(actionId)).run();
    return { success: false, status: quota.status };
  }

  const safeMetadata = {
    ...Object.fromEntries(
      Object.entries(metadata || {}).filter(([key, value]) =>
        /^[a-zA-Z0-9_-]{1,40}$/.test(key) &&
        !['source', 'purpose'].includes(key) &&
        typeof value !== 'object' &&
        value !== undefined &&
        value !== null
      ).slice(0, 20)
    ),
    source: 'mrai',
    purpose: String(purpose).trim().slice(0, 240)
  };

  let response;
  try {
    response = await fetchImpl(KROSAI_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        to_number: String(toNumber).trim(),
        from_number: fromNumber,
        agent_id: agentId,
        metadata: safeMetadata
      })
    });
  } catch (_) {
    await env.DB.prepare("UPDATE outbound_call_actions SET status='UNCERTAIN', last_error_code='NETWORK_OUTCOME_UNKNOWN', updated_at=? WHERE action_id=? AND status='PROCESSING'")
      .bind(Date.now(), String(actionId)).run();
    return { success: false, status: 'KROSAI_OUTCOME_UNCERTAIN' };
  }

  let payload = {};
  try { payload = await response.json(); } catch (_) {}

  if (!response.ok) {
    const state = response.status >= 500 ? 'UNCERTAIN' : 'REJECTED';
    await env.DB.prepare("UPDATE outbound_call_actions SET status=?, last_error_code=?, updated_at=? WHERE action_id=? AND status='PROCESSING'")
      .bind(state, 'HTTP_' + response.status, Date.now(), String(actionId)).run();
    // Do not return provider response bodies; they may contain sensitive details.
    return {
      success: false,
      status: response.status >= 500 ? 'KROSAI_OUTCOME_UNCERTAIN' : 'KROSAI_CALL_REJECTED',
      httpStatus: response.status
    };
  }

  const callId = payload?.id || payload?.call?.id || payload?.data?.id;
  if (!callId) {
    await env.DB.prepare("UPDATE outbound_call_actions SET status='UNCERTAIN', last_error_code='MISSING_PROVIDER_CALL_ID', updated_at=? WHERE action_id=? AND status='PROCESSING'")
      .bind(Date.now(), String(actionId)).run();
    return { success: false, status: 'KROSAI_OUTCOME_UNCERTAIN' };
  }
  let recorded;
  try {
    recorded = await env.DB.prepare("UPDATE outbound_call_actions SET status='ACCEPTED', provider_call_id=?, updated_at=? WHERE action_id=? AND status='PROCESSING'")
      .bind(String(callId).slice(0, 160), Date.now(), String(actionId)).run();
  } catch (_) {
    return { success: false, status: 'KROSAI_OUTCOME_UNCERTAIN' };
  }
  if (Number(recorded?.meta?.changes || 0) !== 1) {
    return { success: false, status: 'KROSAI_OUTCOME_UNCERTAIN' };
  }

  return { success: true, status: 'CALL_REQUEST_ACCEPTED', callId: String(callId) };
}
