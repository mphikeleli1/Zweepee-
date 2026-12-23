import { PaystackPaymentGateway } from '../../payments/paystack.js';

const validEmail = value => typeof value === 'string' && value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validReference = value => typeof value === 'string' &&
  /^[A-Za-z0-9.=-]{8,100}$/.test(value);
const validCheckoutUrl = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'checkout.paystack.com' &&
      !url.username && !url.password;
  } catch { return false; }
};
const readJson = async response => {
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > 16384) throw new Error('PAYSTACK_RESPONSE_TOO_LARGE');
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('PAYSTACK_RESPONSE_INVALID');
  return parsed;
};

async function stableReference(idempotencyKey) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(idempotencyKey)));
  return 'MRAI' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('').slice(0, 56);
}

export function createPaystackUniversalMerchantPaymentAdapter({
  secretKey, callbackUrl, fetchImpl = globalThis.fetch, now = () => Date.now()
} = {}) {
  const gateway = new PaystackPaymentGateway(secretKey);
  const configuredCallback = (() => {
    try {
      const url = new URL(callbackUrl);
      return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
    } catch { return null; }
  })();
  const request = async (path, options = {}) => {
    if (!secretKey || secretKey === 'sk_test_mock_paystack_key') throw new Error('PAYSTACK_SECRET_NOT_CONFIGURED');
    return fetchImpl('https://api.paystack.co' + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      ...options,
      headers: {
        Authorization: 'Bearer ' + secretKey,
        ...(options.headers || {})
      }
    });
  };

  return Object.freeze({
    providerId: 'PAYSTACK',

    async lookupSession({ idempotencyKey, reference, orderId, actorId, amountCents, currency }) {
      const stable = reference || await stableReference(idempotencyKey);
      if (!validReference(stable)) return { found: false, definitive: false };
      let response;
      try { response = await request('/transaction/verify/' + encodeURIComponent(stable)); }
      catch { return { found: false, definitive: false }; }
      let payload;
      try { payload = await readJson(response); } catch { return { found: false, definitive: false }; }
      if ((response.status === 404 || response.status === 400) && payload.status === false &&
          /transaction reference not found/i.test(String(payload.message || ''))) {
        return { found: false, definitive: true, reference: stable };
      }
      if (!response.ok || payload.status !== true || !payload.data ||
          String(payload.data.reference || '') !== stable) {
        return { found: false, definitive: false };
      }
      const data = payload.data;
      let metadata = data.metadata || {};
      if (typeof metadata === 'string') {
        try { metadata = JSON.parse(metadata); } catch { return { found: true, definitive: false, reference: stable }; }
      }
      if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata) ||
          Number(data.amount) !== amountCents || String(data.currency || '').toUpperCase() !== currency ||
          String(metadata.order_id || '') !== orderId ||
          String(metadata.actor_id || '') !== actorId) {
        throw new Error('PAYSTACK_EXISTING_TRANSACTION_BINDING_MISMATCH');
      }
      // Paystack's verification response does not guarantee the original hosted
      // authorization URL. Never invent one or initialize a second transaction.
      const checkoutUrl = validCheckoutUrl(data.authorization_url) ? data.authorization_url : null;
      if (!checkoutUrl) return { found: true, definitive: true, unrecoverableCheckout: true, paid: String(data.status || '').toLowerCase() === 'success', reference: stable };
      return {
        found: true, success: true, provider: 'PAYSTACK', reference: stable,
        amountCents, currency, checkoutUrl, expiresAt: Number(metadata.checkout_expires_at)
      };
    },

    async createSession({ idempotencyKey, orderId, actorId, amountCents, currency, customerEmail, merchantName, description }) {
      if (!configuredCallback || !validEmail(customerEmail) ||
          !Number.isSafeInteger(amountCents) || amountCents <= 0 || currency !== 'ZAR' ||
          typeof orderId !== 'string' || !orderId.trim() ||
          typeof actorId !== 'string' || !actorId.trim()) {
        throw new TypeError('PAYSTACK_MERCHANT_CHECKOUT_INPUT_INVALID');
      }
      const reference = await stableReference(idempotencyKey);
      const issuedAt = now();
      const expiresAt = issuedAt + 24 * 60 * 60 * 1000;
      const response = await request('/transaction/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: customerEmail.toLowerCase(),
          amount: amountCents,
          currency: 'ZAR',
          reference,
          callback_url: configuredCallback,
          metadata: {
            source: 'mrai_core_universal_merchant',
            order_id: orderId,
            actor_id: actorId,
            merchant_name: String(merchantName || '').slice(0, 120),
            description: String(description || 'mrAI merchant order').slice(0, 160),
            checkout_expires_at: expiresAt
          }
        })
      });
      const payload = await readJson(response);
      const data = payload?.data || {};
      if (!response.ok || payload.status !== true || String(data.reference || '') !== reference ||
          !validCheckoutUrl(data.authorization_url)) {
        throw new Error('PAYSTACK_CHECKOUT_INITIALIZATION_NOT_CONFIRMED');
      }
      return {
        success: true, provider: 'PAYSTACK', reference,
        checkoutUrl: data.authorization_url, amountCents, currency: 'ZAR', expiresAt
      };
    },

    async verifyNotification({ rawPayload, signature }) {
      return gateway.verifyWebhookSignature(rawPayload, signature);
    },

    async lookupPayment({ reference }) {
      const response = await request('/transaction/verify/' + encodeURIComponent(reference));
      const payload = await readJson(response);
      const data = payload?.data || {};
      if (!response.ok || payload.status !== true || String(data.reference || '') !== reference) {
        throw new Error('PAYSTACK_PAYMENT_VERIFICATION_UNAVAILABLE');
      }
      let metadata = data.metadata || {};
      if (typeof metadata === 'string') {
        try { metadata = JSON.parse(metadata); } catch { throw new Error('PAYSTACK_PAYMENT_METADATA_INVALID'); }
      }
      if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
        throw new Error('PAYSTACK_PAYMENT_METADATA_INVALID');
      }
      return {
        success: true, provider: 'PAYSTACK', reference: String(data.reference),
        status: data.status === 'success' ? 'PAID' : String(data.status || '').toUpperCase(),
        amountCents: Number(data.amount), currency: String(data.currency || '').toUpperCase(),
        transactionId: String(data.id || ''),
        orderHint: metadata.source === 'mrai_core_universal_merchant' &&
          typeof metadata.actor_id === 'string' && metadata.actor_id.trim() &&
          typeof metadata.order_id === 'string' && metadata.order_id.trim()
          ? { actor_id: metadata.actor_id, order_id: metadata.order_id } : null
      };
    },

    async createRefund({ transactionReference, refundReference, amountCents, expectedPaymentAmountCents, customerNote, merchantNote }) {
      if (!Number.isSafeInteger(expectedPaymentAmountCents) || expectedPaymentAmountCents <= 0 ||
          !Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > expectedPaymentAmountCents) {
        throw new Error('PAYSTACK_REFUND_AMOUNT_EXCEEDS_VERIFIED_PAYMENT');
      }
      const transaction = await gateway.lookupTransactionByReference(transactionReference);
      if (transaction.status !== 'success' || transaction.amountCents !== expectedPaymentAmountCents ||
          transaction.currency !== 'ZAR') {
        throw new Error('PAYSTACK_REFUND_ORIGINAL_PAYMENT_NOT_VERIFIED');
      }
      return gateway.processRefund({
        transactionReference, refundReference, amountCents, customerNote, merchantNote
      });
    },

    async lookupRefund({ refundReference, transactionReference, expectedPaymentAmountCents }) {
      if (!Number.isSafeInteger(expectedPaymentAmountCents) || expectedPaymentAmountCents <= 0) {
        throw new Error('PAYSTACK_REFUND_EXPECTED_PAYMENT_AMOUNT_REQUIRED');
      }
      const refund = await gateway.getRefundByReference(refundReference);
      if (refund?.found !== true) return refund;
      if (typeof transactionReference !== 'string' || !transactionReference.trim()) {
        throw new Error('PAYSTACK_REFUND_ORIGINAL_TRANSACTION_REFERENCE_REQUIRED');
      }
      const transaction = await gateway.lookupTransactionByReference(transactionReference);
      if (transaction.status !== 'success' || transaction.amountCents !== expectedPaymentAmountCents ||
          transaction.currency !== 'ZAR') {
        throw new Error('PAYSTACK_REFUND_ORIGINAL_PAYMENT_NOT_VERIFIED');
      }
      if (!refund.transactionId || refund.transactionId !== transaction.transactionId) {
        throw new Error('PAYSTACK_REFUND_ORIGINAL_TRANSACTION_ID_MISMATCH');
      }
      return { ...refund, transactionReference: transaction.reference };
    }
  });
}
