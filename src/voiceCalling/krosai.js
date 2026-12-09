/**
 * KrosAI outbound calling adapter.
 *
 * This is infrastructure only. Callers must obtain explicit user approval
 * before invoking it; this module enforces that requirement as a second gate.
 * No call is placed unless all credentials and a verified agent/number exist.
 */

const KROSAI_API_URL = 'https://api.krosai.com/v1/calls';

export function isE164PhoneNumber(value) {
  return /^\+[1-9]\d{7,14}$/.test(String(value || '').trim());
}

export async function startKrosAiOutboundCall({
  env,
  toNumber,
  authorized,
  purpose,
  metadata = {},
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
  if (!String(purpose || '').trim()) {
    return { success: false, status: 'CALL_PURPOSE_REQUIRED' };
  }

  const safeMetadata = {
    source: 'mrai',
    purpose: String(purpose).trim().slice(0, 240),
    ...Object.fromEntries(
      Object.entries(metadata || {}).filter(([key, value]) =>
        /^[a-zA-Z0-9_-]{1,40}$/.test(key) &&
        typeof value !== 'object' &&
        value !== undefined &&
        value !== null
      ).slice(0, 20)
    )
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
    return { success: false, status: 'KROSAI_NETWORK_ERROR' };
  }

  let payload = {};
  try { payload = await response.json(); } catch (_) {}

  if (!response.ok) {
    // Do not return provider response bodies; they may contain sensitive details.
    return {
      success: false,
      status: 'KROSAI_CALL_REJECTED',
      httpStatus: response.status
    };
  }

  const callId = payload?.id || payload?.call?.id || payload?.data?.id;
  if (!callId) {
    return { success: false, status: 'KROSAI_UNCONFIRMED_RESPONSE' };
  }

  return { success: true, status: 'CALL_REQUEST_ACCEPTED', callId: String(callId) };
}
