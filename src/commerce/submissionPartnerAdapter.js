import { externalSideEffectsDisabled, recordPreviewDryRun } from '../lib/sideEffectPolicy.js';
const encoder = new TextEncoder();

async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function safeEqualHex(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  let mismatch = 0;
  for (let i = 0; i < 64; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}

/**
 * Generic adapter for an explicitly contracted and authorised filing partner.
 * This does not connect to a government portal by itself. A partner must
 * implement the documented request/response contract and share credentials.
 */
export class HttpSubmissionPartnerAdapter {
  constructor(env = {}, fetchImpl = globalThis.fetch) {
    this.env = env;
    this.endpoint = String(env.SUBMISSION_PARTNER_URL || '').trim().replace(/\/+$/, '');
    this.token = env.SUBMISSION_PARTNER_TOKEN || '';
    this.secret = env.SUBMISSION_PARTNER_HMAC_SECRET || '';
    this.destinations = new Set(
      String(env.SUBMISSION_PARTNER_DESTINATIONS || '')
        .split(',').map((item) => item.trim().toUpperCase()).filter(Boolean)
    );
    this.fetch = fetchImpl;
  }

  isConfigured() {
    if (!this.endpoint || !this.token || !this.secret || !this.destinations.size) return false;
    try {
      const url = new URL(this.endpoint);
      return url.protocol === 'https:' && !url.username && !url.password &&
        !url.search && !url.hash;
    } catch {
      return false;
    }
  }

  async execute({ executionId, destination, action, payload, actorId, idempotencyKey } = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('submission_partner.execute', { destinationPresent: Boolean(destination), action: String(action || '').slice(0, 80) });
    const destinationId = String(destination || '').toUpperCase();
    if (!this.isConfigured() || !this.destinations.has(destinationId)) {
      return { verified: false, completed: false, status: 'PARTNER_NOT_CONFIGURED_FOR_DESTINATION' };
    }
    if (![executionId, action, actorId, idempotencyKey].every((v) => typeof v === 'string' && v.trim()) ||
        !payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { verified: false, completed: false, status: 'INVALID_PARTNER_REQUEST' };
    }

    const sentAt = new Date().toISOString();
    const body = JSON.stringify({
      schemaVersion: 1, executionId, destination: destinationId,
      action, payload, sentAt
    });
    const requestSignature = await hmacHex(this.secret, sentAt + '.' + body);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let response;
    try {
      response = await this.fetch(this.endpoint + '/v1/submissions', {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + this.token,
          'Idempotency-Key': idempotencyKey,
          'X-MRAI-Sent-At': sentAt,
          'X-MRAI-Signature': requestSignature
        },
        body
      });
    } catch {
      return { verified: false, completed: false, status: 'PARTNER_NETWORK_ERROR' };
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      return { verified: false, completed: false, status: 'PARTNER_REJECTED', httpStatus: response.status };
    }
    const declaredSize = Number(response.headers.get('content-length') || 0);
    if (declaredSize > 16384) {
      return { verified: false, completed: false, status: 'PARTNER_RESPONSE_TOO_LARGE' };
    }
    const raw = await response.text();
    if (!raw || raw.length > 16384) {
      return { verified: false, completed: false, status: 'INVALID_PARTNER_RESPONSE' };
    }
    const signature = response.headers.get('X-MRAI-Response-Signature') || '';
    const expected = await hmacHex(this.secret, raw);
    if (!safeEqualHex(signature, expected)) {
      return { verified: false, completed: false, status: 'INVALID_PARTNER_SIGNATURE' };
    }

    let receipt;
    try { receipt = JSON.parse(raw); } catch {
      return { verified: false, completed: false, status: 'INVALID_PARTNER_RESPONSE' };
    }
    if (receipt.executionId !== executionId || receipt.status !== 'SUBMITTED' ||
        typeof receipt.providerReference !== 'string' || !receipt.providerReference.trim() ||
        typeof receipt.confirmedAt !== 'string' || !Number.isFinite(Date.parse(receipt.confirmedAt)) ||
        typeof receipt.sourceUrl !== 'string' || !/^https:\/\//i.test(receipt.sourceUrl)) {
      return { verified: false, completed: false, status: 'PARTNER_DID_NOT_CONFIRM_SUBMISSION' };
    }

    return {
      verified: true,
      completed: true,
      status: 'SUBMITTED',
      evidence: {
        providerReference: receipt.providerReference,
        confirmedAt: receipt.confirmedAt,
        sourceUrl: receipt.sourceUrl,
        partnerId: receipt.partnerId || 'AUTHORISED_FILING_PARTNER',
        verification: 'SIGNED_PARTNER_RECEIPT'
      }
    };
  }
}

export function createSubmissionPartnerAdapters(env = {}, fetchImpl = globalThis.fetch) {
  const adapter = new HttpSubmissionPartnerAdapter(env, fetchImpl);
  if (!adapter.isConfigured()) return {};
  return Object.fromEntries([...adapter.destinations].map((destination) => [destination, adapter]));
}
