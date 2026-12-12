function normalizePaystackTransactionId(value) {
  let id;
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) return null;
    id = String(value);
  } else {
    id = String(value ?? '').trim();
    if (!/^[1-9][0-9]{0,19}$/.test(id)) return null;
  }
  try { return BigInt(id) <= 18446744073709551615n ? id : null; }
  catch { return null; }
}

async function readPaystackJsonLimited(response, maxBytes = 16 * 1024) {
  const declared = Number(response?.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('Paystack response exceeds the permitted size.');
  if (!response?.body?.getReader) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error('Paystack response exceeds the permitted size.');
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid Paystack response.');
    return parsed;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('Paystack response exceeds the permitted size.');
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid Paystack response.');
  return parsed;
}

export class PaystackPaymentGateway {
  constructor(secretKey, fetchImpl = globalThis.fetch) {
    this.secretKey = secretKey || 'sk_test_mock_paystack_key';
    this.fetchImpl = fetchImpl;
  }

  async verifyWebhookSignature(rawBody, signature) {
    if (!signature || !rawBody) return false;

    // A placeholder/test key can never authenticate a real provider webhook.
    if (this.secretKey === 'sk_test_mock_paystack_key') return false;

    try {
      const encoder = new TextEncoder();
      const keyData = encoder.encode(this.secretKey);
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyData,
        { name: 'HMAC', hash: 'SHA-512' },
        false,
        ['verify', 'sign']
      );

      // Paystack signs the exact raw request body with an SHA-512 HMAC.
      // Require the canonical 128-character hexadecimal digest before decoding;
      // permissive parseInt chunking can otherwise accept malformed encodings.
      if (typeof signature !== 'string' || !/^[a-fA-F0-9]{128}$/.test(signature)) return false;
      const signatureBytes = new Uint8Array(
        signature.match(/.{2}/g).map(byte => Number.parseInt(byte, 16))
      );

      return await crypto.subtle.verify(
        'HMAC',
        cryptoKey,
        signatureBytes,
        encoder.encode(rawBody)
      );
    } catch (err) {
      return false;
    }
  }

  /**
   * Start a single customer payment with a per-order flat split.
   * Merchant and courier subaccounts receive their exact quoted costs;
   * mrAI retains the 20% courier markup as the platform remainder.
   */
  async initializeFoodSplitPayment({
    email,
    reference,
    foodSubtotalCents,
    courierCostCents,
    courierMarginCents,
    restaurantSubaccount,
    courierSubaccount,
    callbackUrl,
    metadata = {}
  }) {
    if (!this.secretKey || this.secretKey === 'sk_test_mock_paystack_key') {
      throw new Error('A real Paystack secret key is required for food checkout.');
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new TypeError('A valid customer email is required by Paystack.');
    }
    if (!reference || !/^[A-Za-z0-9.=-]{8,100}$/.test(reference)) {
      throw new TypeError('A valid unique payment reference is required.');
    }
    const food = Number(foodSubtotalCents);
    const courier = Number(courierCostCents);
    const margin = Number(courierMarginCents);
    for (const [name, value] of [['food subtotal', food], ['courier cost', courier], ['courier margin', margin]]) {
      if (!Number.isSafeInteger(value) || value < 0 || (name !== 'courier margin' && value <= 0)) {
        throw new TypeError(`Invalid ${name} in Paystack split.`);
      }
    }
    if (!restaurantSubaccount || !courierSubaccount || restaurantSubaccount === courierSubaccount) {
      throw new TypeError('Distinct restaurant and courier Paystack subaccounts are required.');
    }
    const marginRatePercent = food < 10000 ? 10 : 20;
    if (margin !== Math.round(courier * marginRatePercent / 100)) {
      throw new TypeError(`Delivery split margin must equal ${marginRatePercent}% of the verified courier quote for this goods subtotal.`);
    }
    const amount = food + courier + margin;
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new RangeError('Invalid food order payment total.');
    }

    const payload = {
      email,
      amount,
      currency: 'ZAR',
      reference,
      callback_url: callbackUrl,
      metadata: { ...metadata, order_type: 'FOOD_DELIVERY', reference },
      split: {
        name: `mrAI food order ${reference}`,
        type: 'flat',
        currency: 'ZAR',
        bearer_type: 'account',
        subaccounts: [
          { subaccount: restaurantSubaccount, share: food },
          { subaccount: courierSubaccount, share: courier }
        ]
      }
    };

    const response = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const result = await readPaystackJsonLimited(response);
    let authorization;
    try { authorization = new URL(result?.data?.authorization_url); } catch {}
    if (!response.ok || result.status !== true || authorization?.protocol !== 'https:' ||
        authorization?.hostname !== 'checkout.paystack.com' || authorization.username || authorization.password ||
        String(result.data?.reference || '') !== String(reference)) {
      throw new Error(result.message || `Paystack initialization failed (HTTP ${response.status}).`);
    }
    return {
      success: true,
      gateway: 'PAYSTACK',
      reference: result.data.reference,
      authorizationUrl: result.data.authorization_url,
      amountCents: amount,
      status: 'PENDING'
    };
  }

  /**
   * Initialize a separate delivery-only payment after the customer approves
   * an expired-quote replacement. The already-paid food subtotal is used only
   * to determine the agreed margin tier; it is never charged again. The
   * courier receives the exact new quote and the platform retains the margin.
   */
  async initializeFoodDeliveryRecoveryPayment({
    email, reference, orderId, approvalId, goodsSubtotalCents,
    courierCostCents, courierMarginCents, courierSubaccount, callbackUrl
  }) {
    if (!this.secretKey || this.secretKey === 'sk_test_mock_paystack_key') {
      throw new Error('A real Paystack secret key is required for food delivery recovery.');
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new TypeError('A valid customer email is required by Paystack.');
    }
    if (!reference || !/^[A-Za-z0-9._=-]{8,100}$/.test(reference) ||
        !/^[A-Za-z0-9._:-]{8,100}$/.test(String(orderId || '')) ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(String(approvalId || ''))) {
      throw new TypeError('A unique recovery payment reference and exact order approval are required.');
    }
    const goods = Number(goodsSubtotalCents);
    const courier = Number(courierCostCents);
    const margin = Number(courierMarginCents);
    if (!Number.isSafeInteger(goods) || goods <= 0 ||
        !Number.isSafeInteger(courier) || courier <= 0 ||
        !Number.isSafeInteger(margin) || margin < 0 ||
        margin !== Math.round(courier * (goods < 10000 ? 10 : 20) / 100)) {
      throw new TypeError('Recovery delivery price does not match the verified goods tier and courier quote.');
    }
    if (!/^ACCT_[A-Za-z0-9]{6,}$/.test(String(courierSubaccount || ''))) {
      throw new TypeError('A verified courier Paystack subaccount is required.');
    }
    const amount = courier + margin;
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new RangeError('Invalid delivery recovery payment amount.');

    const payload = {
      email,
      amount,
      currency: 'ZAR',
      reference,
      ...(callbackUrl ? { callback_url: callbackUrl } : {}),
      metadata: {
        order_type: 'FOOD_DELIVERY_RECOVERY',
        order_id: String(orderId),
        approval_id: String(approvalId),
        reference
      },
      split: {
        name: `mrAI delivery recovery ${reference}`,
        type: 'flat',
        currency: 'ZAR',
        bearer_type: 'account',
        subaccounts: [{ subaccount: String(courierSubaccount), share: courier }]
      }
    };

    if (typeof this.fetchImpl !== 'function') throw new Error('Paystack network client is unavailable.');
    const response = await this.fetchImpl('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const result = await readPaystackJsonLimited(response);
    let authorization;
    try { authorization = new URL(result?.data?.authorization_url); } catch {}
    const invalidResponseReason = !response.ok ? 'HTTP_ERROR'
      : result.status !== true ? 'PROVIDER_STATUS_FALSE'
      : authorization?.protocol !== 'https:' ? 'AUTHORIZATION_URL_PROTOCOL_INVALID'
      : authorization?.hostname !== 'checkout.paystack.com' ? 'AUTHORIZATION_URL_HOST_INVALID'
      : authorization.username || authorization.password ? 'AUTHORIZATION_URL_CREDENTIALS_PRESENT'
      : String(result.data?.reference || '') !== String(reference) ? `PAYMENT_REFERENCE_MISMATCH:${String(result.data?.reference || 'MISSING')}!=${String(reference)}`
      : null;
    if (invalidResponseReason) {
      throw new Error(result.message || `Paystack recovery initialization failed: ${invalidResponseReason} (HTTP ${response.status}).`);
    }
    return {
      success: true, gateway: 'PAYSTACK', reference: result.data.reference,
      authorizationUrl: result.data.authorization_url, amountCents: amount, status: 'PENDING'
    };
  }

  /**
   * Register a merchant or courier payout destination directly with Paystack.
   * Only the generated subaccount code should be retained by mrAI.
   */
  async createPayoutSubaccount({ businessName, settlementBank, accountNumber, email, phone }) {
    if (!this.secretKey || this.secretKey === 'sk_test_mock_paystack_key') {
      throw new Error('A real Paystack secret key is required to register payout accounts.');
    }
    if (!businessName || !settlementBank || !/^\d{6,20}$/.test(String(accountNumber || ''))) {
      throw new TypeError('Business name, bank code and valid account number are required.');
    }

    const response = await fetch('https://api.paystack.co/subaccount', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        business_name: businessName,
        settlement_bank: settlementBank,
        account_number: String(accountNumber),
        percentage_charge: 0,
        ...(email ? { primary_contact_email: email } : {}),
        ...(phone ? { primary_contact_phone: phone } : {})
      })
    });
    const result = await readPaystackJsonLimited(response);
    if (!response.ok || result.status !== true || !result.data?.subaccount_code) {
      throw new Error(result.message || `Paystack subaccount registration failed (HTTP ${response.status}).`);
    }
    return {
      success: true,
      subaccountCode: result.data.subaccount_code,
      businessName: result.data.business_name
    };
  }

  /**
   * Verify the final payment status and amount directly with Paystack.
   * A browser return or WhatsApp button is never payment evidence.
   */
  async verifyFoodPayment({ reference, expectedAmountCents }) {
    if (!this.secretKey || this.secretKey === 'sk_test_mock_paystack_key') {
      throw new Error('A real Paystack secret key is required to verify food payments.');
    }
    if (!reference || !Number.isSafeInteger(Number(expectedAmountCents)) || Number(expectedAmountCents) <= 0) {
      throw new TypeError('A payment reference and expected amount are required.');
    }

    const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${this.secretKey}` }
    });
    const result = await readPaystackJsonLimited(response);
    const data = result.data || {};
    if (!response.ok || result.status !== true) {
      throw new Error(result.message || `Paystack verification failed (HTTP ${response.status}).`);
    }
    return {
      verified: data.status === 'success' &&
        String(data.reference || '') === String(reference) &&
        Number(data.amount) === Number(expectedAmountCents) &&
        String(data.currency || '').toUpperCase() === 'ZAR',
      reference: data.reference,
      amountCents: Number(data.amount || 0),
      currency: data.currency,
      status: data.status,
      transactionId: normalizePaystackTransactionId(data.id),
      // Keep Paystack's actual split evidence intact for deterministic validation.
      split: data.split && typeof data.split === 'object' ? data.split : null,
      metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata : null,
      feeCents: Number.isSafeInteger(data.fees) && data.fees >= 0 ? data.fees : null,
      paidAt: data.paid_at || null
    };
  }

  async verifyFoodWebhookSignature(rawBody, signature) {
    if (!this.secretKey || this.secretKey === 'sk_test_mock_paystack_key' || !rawBody || !signature) {
      return false;
    }
    return this.verifyWebhookSignature(rawBody, signature);
  }

  async createPaymentSession() {
    throw new Error('Payment session creation is not implemented. Use initializeFoodSplitPayment with a real Paystack account.');
  }

  async createPaymentRequest() {
    throw new Error('Payment request creation is not implemented. No payment link was created.');
  }

  async processRefund({ transactionReference, refundReference, amountCents, customerNote, merchantNote }) {
    if (!this.secretKey || this.secretKey === 'sk_test_mock_paystack_key') {
      throw new Error('A real Paystack secret key is required to submit a refund.');
    }
    const reference = String(transactionReference || '').trim();
    const amount = Number(amountCents);
    const stableRefundReference = String(refundReference || '').trim();
    if (!/^[A-Za-z0-9.=-]{8,100}$/.test(reference) ||
        !/^[A-Za-z0-9_-]{8,64}$/.test(stableRefundReference) ||
        !Number.isSafeInteger(amount) || amount <= 0 ||
        String(customerNote || '').trim().length < 5 ||
        String(merchantNote || '').trim().length < 5) {
      throw new TypeError('A verified transaction reference, positive amount and audit notes are required.');
    }

    // This call is deliberately one-shot. The caller must durably claim the
    // order's refund before invoking it and quarantine any ambiguous outcome.
    const response = await fetch('https://api.paystack.co/refund', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        transaction: reference,
        amount,
        reference: stableRefundReference,
        currency: 'ZAR',
        customer_note: String(customerNote).trim().slice(0, 120),
        merchant_note: String(merchantNote).trim().slice(0, 500)
      })
    });
    const result = await readPaystackJsonLimited(response);
    const refund = result?.data || {};
    const transactionReferenceReturned = String(
      refund?.transaction?.reference || refund?.transaction_reference || ''
    );
    const status = String(refund.status || '').toLowerCase();
    if (!response.ok || result.status !== true ||
        transactionReferenceReturned !== reference ||
        Number(refund.amount) !== amount ||
        String(refund.currency || '').toUpperCase() !== 'ZAR' ||
        !Number.isSafeInteger(Number(refund.id)) || Number(refund.id) <= 0 ||
        String(refund.reference || '') !== stableRefundReference ||
        !['pending', 'processing', 'needs-attention', 'failed', 'processed'].includes(status)) {
      throw new Error('Paystack did not return a verifiable refund acknowledgement.');
    }
    return {
      success: true,
      refundId: Number(refund.id),
      refundReference: String(refund.reference),
      transactionReference: reference,
      amountCents: Number(refund.amount),
      currency: 'ZAR',
      status
    };
  }

  async getRefundByReference(refundReference) {
    if (!this.secretKey || this.secretKey === 'sk_test_mock_paystack_key') {
      throw new Error('A real Paystack secret key is required to reconcile a refund.');
    }
    const reference = String(refundReference || '').trim();
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(reference)) {
      throw new TypeError('A valid stable refund reference is required.');
    }
    const response = await fetch(`https://api.paystack.co/refund?reference=${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${this.secretKey}` }
    });
    const result = await readPaystackJsonLimited(response);
    if (!response.ok || result.status !== true || !Array.isArray(result.data)) {
      throw new Error('Paystack refund reconciliation lookup failed.');
    }
    const matches = result.data.filter(item => String(item?.reference || '') === reference);
    if (matches.length === 0) return { found: false, refundReference: reference };
    if (matches.length !== 1) throw new Error('Paystack returned duplicate records for a supposedly unique refund reference.');
    const refund = matches[0];
    const status = String(refund.status || '').toLowerCase();
    const transactionReference = String(refund?.transaction?.reference || refund?.transaction_reference || '');
    if (!Number.isSafeInteger(Number(refund.id)) || Number(refund.id) <= 0 ||
        !Number.isSafeInteger(Number(refund.amount)) || Number(refund.amount) <= 0 ||
        String(refund.currency || '').toUpperCase() !== 'ZAR' ||
        !transactionReference ||
        !['pending', 'processing', 'needs-attention', 'failed', 'processed'].includes(status)) {
      throw new Error('Paystack returned an invalid refund reconciliation record.');
    }
    return {
      found: true, refundId: Number(refund.id), refundReference: reference,
      transactionReference, amountCents: Number(refund.amount), currency: 'ZAR', status
    };
  }

  async processSplitSettlement() {
    throw new Error('Manual split settlement is not implemented. Paystack must confirm the configured split; no settlement is claimed.');
  }
}
