const encoder = new TextEncoder();

const DESTINATION_ACTIONS = Object.freeze({
  HOME_AFFAIRS: new Set(['SUBMIT_APPLICATION']),
  SASSA: new Set(['SUBMIT_APPLICATION']),
  NSFAS: new Set(['SUBMIT_APPLICATION']),
  SARS: new Set(['SUBMIT_TAX_FILING']),
  CIPC: new Set(['SUBMIT_CIPC_FILING']),
  MUNICIPAL: new Set(['SUBMIT_MUNICIPAL_REQUEST']),
  CCMA: new Set(['SUBMIT_CCMA_REFERRAL'])
});

function isSupportedFilingAction(destination, action) {
  return DESTINATION_ACTIONS[String(destination || '').toUpperCase()]?.has(String(action || '').trim()) === true;
}

async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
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

/** Contracted filing partner connector. It never talks to government portals directly. */
export class HttpSubmissionPartnerAdapter {
  constructor(env = {}, fetchImpl = globalThis.fetch) {
    this.endpoint = String(env.SUBMISSION_PARTNER_URL || '').trim().replace(/\/+$/, '');
    this.token = env.SUBMISSION_PARTNER_TOKEN || '';
    this.secret = env.SUBMISSION_PARTNER_HMAC_SECRET || '';
    this.destinations = new Set(String(env.SUBMISSION_PARTNER_DESTINATIONS || '')
      .split(',').map((item) => item.trim().toUpperCase()).filter(Boolean));
    this.fetch = fetchImpl;
    this.supportsIdempotencyKey = true;
  }

  isConfigured() {
    if (!this.endpoint || typeof this.token !== 'string' || this.token.length < 16 ||
        typeof this.secret !== 'string' || this.secret.length < 32 || !this.destinations.size ||
        typeof this.fetch !== 'function') return false;
    try {
      const url = new URL(this.endpoint);
      return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
    } catch { return false; }
  }

  async signedRequest(path, { method = 'GET', body = null, idempotencyKey } = {}) {
    const sentAt = new Date().toISOString();
    const raw = body === null ? '' : JSON.stringify(body);
    const signature = await hmacHex(this.secret, sentAt + '.' + (raw || idempotencyKey || ''));
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await this.fetch(this.endpoint + path, {
        method, redirect: 'error', signal: controller.signal,
        headers: {
          'Authorization': 'Bearer ' + this.token,
          'X-MRAI-Sent-At': sentAt,
          'X-MRAI-Signature': signature,
          ...(body === null ? {} : { 'Content-Type': 'application/json' }),
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
        },
        ...(body === null ? {} : { body: raw })
      });
      const size = Number(response.headers.get('content-length') || 0);
      if (size > 16384) return { ok: false, code: 'PARTNER_RESPONSE_TOO_LARGE' };
      const text = await response.text();
      if (!text || text.length > 16384) return { ok: false, code: 'INVALID_PARTNER_RESPONSE' };
      const expected = await hmacHex(this.secret, text);
      if (!safeEqualHex(response.headers.get('X-MRAI-Response-Signature') || '', expected)) {
        return { ok: false, code: 'INVALID_PARTNER_SIGNATURE' };
      }
      let data;
      try { data = JSON.parse(text); } catch { return { ok: false, code: 'INVALID_PARTNER_RESPONSE' }; }
      return response.ok ? { ok: true, data } :
        { ok: false, code: 'PARTNER_REJECTED', httpStatus: response.status };
    } catch {
      return { ok: false, code: 'PARTNER_NETWORK_ERROR' };
    } finally { clearTimeout(timeout); }
  }

  async prepare(input = {}, context = {}) {
    const destination = String(input.destination || '').trim().toUpperCase();
    const action = String(context.action || input.action || '').trim();
    if (!this.isConfigured() || !this.destinations.has(destination)) throw Object.assign(
      new Error('PARTNER_NOT_CONFIGURED_FOR_DESTINATION'), { code: 'PARTNER_NOT_CONFIGURED_FOR_DESTINATION' });
    if (!isSupportedFilingAction(destination, action) || !input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) {
      throw Object.assign(new Error('INVALID_PARTNER_REQUEST'), { code: 'INVALID_PARTNER_REQUEST' });
    }
    return {
      preview: {
        title: 'Submit ' + destination + ' application',
        destination, action,
        payloadSummary: input.previewSummary || 'Review the application details before approval.',
        submissionStatus: 'NOT_SUBMITTED'
      },
      operation: { destination, action, payload: input.payload, actorId: context.userId }
    };
  }

  async execute(operation, context = {}) {
    const executionId = context.executionId;
    const idempotencyKey = context.idempotencyKey;
    if (!this.destinations.has(String(operation?.destination || '').toUpperCase()) ||
        !isSupportedFilingAction(operation?.destination, operation?.action) ||
        !executionId || idempotencyKey !== executionId) {
      throw Object.assign(new Error('INVALID_PARTNER_EXECUTION'), { code: 'INVALID_PARTNER_EXECUTION' });
    }
    const result = await this.signedRequest('/v1/submissions', {
      method: 'POST', idempotencyKey,
      body: { schemaVersion: 1, executionId, destination: operation.destination,
        action: operation.action, payload: operation.payload, actorId: operation.actorId,
        sentAt: new Date().toISOString() }
    });
    if (!result.ok) throw Object.assign(new Error(result.code), { code: result.code });
    const receipt = result.data;
    if (receipt.executionId !== executionId || receipt.status !== 'SUBMITTED' ||
        typeof receipt.providerReference !== 'string' || !receipt.providerReference.trim() ||
        typeof receipt.confirmedAt !== 'string' || !Number.isFinite(Date.parse(receipt.confirmedAt)) ||
        typeof receipt.sourceUrl !== 'string' || !/^https:\/\//i.test(receipt.sourceUrl)) {
      throw Object.assign(new Error('PARTNER_DID_NOT_CONFIRM_SUBMISSION'),
        { code: 'PARTNER_DID_NOT_CONFIRM_SUBMISSION' });
    }
    return { executionId, status: 'SUBMITTED', providerReference: receipt.providerReference,
      confirmedAt: receipt.confirmedAt, sourceUrl: receipt.sourceUrl,
      partnerId: typeof receipt.partnerId === 'string' ? receipt.partnerId : null,
      signedReceiptVerified: true };
  }

  async verify(submission, context = {}) {
    const valid = submission?.signedReceiptVerified === true &&
      submission.executionId === context.executionId && submission.status === 'SUBMITTED' &&
      typeof submission.providerReference === 'string' && !!submission.providerReference.trim() &&
      typeof submission.confirmedAt === 'string' && Number.isFinite(Date.parse(submission.confirmedAt)) &&
      typeof submission.sourceUrl === 'string' && /^https:\/\//i.test(submission.sourceUrl);
    return valid ? { verified: true, evidence: {
      reference: submission.providerReference, receiptId: submission.providerReference,
      confirmedAt: submission.confirmedAt, sourceUrl: submission.sourceUrl,
      partnerId: submission.partnerId, verification: 'SIGNED_PARTNER_RECEIPT'
    } } : { verified: false };
  }

  async lookupByIdempotencyKey(operation, context = {}) {
    if (!this.isConfigured() || !this.destinations.has(String(operation?.destination || '').toUpperCase()) ||
        !isSupportedFilingAction(operation?.destination, operation?.action)) {
      return { status: 'UNKNOWN', definitive: false };
    }
    const key = encodeURIComponent(context.idempotencyKey || context.executionId || '');
    if (!key) return { status: 'UNKNOWN', definitive: false };
    const result = await this.signedRequest('/v1/submissions/lookup?executionId=' + key,
      { idempotencyKey: context.idempotencyKey });
    if (!result.ok) return { status: 'UNKNOWN', definitive: false };
    const record = result.data;
    if (record.executionId !== context.executionId) return { status: 'UNKNOWN', definitive: false };
    if (record.status === 'FOUND' && record.submission?.status === 'SUBMITTED' &&
        record.submission.executionId === context.executionId &&
        typeof record.submission.providerReference === 'string' &&
        typeof record.submission.sourceUrl === 'string' && /^https:\/\//i.test(record.submission.sourceUrl)) {
      return { status: 'FOUND', submission: { ...record.submission, signedReceiptVerified: true } };
    }
    if (record.status === 'NOT_FOUND' && record.definitive === true) {
      return { status: 'NOT_FOUND', definitive: true };
    }
    return { status: 'UNKNOWN', definitive: false };
  }
}

export function createSubmissionPartnerAdapters(env = {}, fetchImpl = globalThis.fetch) {
  const adapter = new HttpSubmissionPartnerAdapter(env, fetchImpl);
  return adapter.isConfigured() ? { 'sa-government-submissions': adapter } : {};
}
