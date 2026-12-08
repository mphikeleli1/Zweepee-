export class PaystackPaymentGateway {
  constructor(secretKey) {
    this.secretKey = secretKey || 'sk_test_mock_paystack_key';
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

      const signatureBytes = new Uint8Array(
        signature.match(/.{1,2}/g).map(byte => parseInt(byte, 16))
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
   * Start a real food-order payment with a per-order flat split.
   * Restaurant and courier subaccounts receive their exact costs; the
   * platform account receives the remainder (the courier margin).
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
      throw new TypeError(`Food split margin must equal ${marginRatePercent}% of the courier cost for this food subtotal.`);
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
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.status !== true || !result.data?.authorization_url || !result.data?.reference) {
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
   * Register a restaurant or courier payout destination directly with Paystack.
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
    const result = await response.json().catch(() => ({}));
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
      headers: { Authorization: `Bearer ${this.secretKey}` }
    });
    const result = await response.json().catch(() => ({}));
    const data = result.data || {};
    if (!response.ok || result.status !== true) {
      throw new Error(result.message || `Paystack verification failed (HTTP ${response.status}).`);
    }
    return {
      verified: data.status === 'success' &&
        Number(data.amount) === Number(expectedAmountCents) &&
        String(data.currency || '').toUpperCase() === 'ZAR',
      reference: data.reference,
      amountCents: Number(data.amount || 0),
      currency: data.currency,
      status: data.status,
      paidAt: data.paid_at || null
    };
  }

  async verifyFoodWebhookSignature(rawBody, signature) {
    if (!this.secretKey || this.secretKey === 'sk_test_mock_paystack_key' || !rawBody || !signature) {
      return false;
    }
    return this.verifyWebhookSignature(rawBody, signature);
  }

  async createPaymentSession({ transactionId, email, amountCents, splitConfig }) {
    const paymentUrl = `https://checkout.paystack.com/pay/${transactionId}`;

    return {
      success: true,
      transactionId,
      reference: `ref_${transactionId}`,
      authorizationUrl: paymentUrl,
      amountCents,
      status: 'PENDING'
    };
  }

  async createPaymentRequest({ waId, sessionRef, amountCents = 35000, description = 'mrAI Concierge Service - Flight Booking' }) {
    const reference = `paystack_concierge_${sessionRef}_${Date.now()}`;
    const paymentUrl = `https://checkout.paystack.com/pay/${reference}`;

    return {
      success: true,
      gateway: 'PAYSTACK',
      reference,
      waId,
      amountCents,
      description,
      authorizationUrl: paymentUrl,
      status: 'PENDING'
    };
  }

  async processRefund({ reference, amountCents = 35000, reason = 'Airline system error' }) {
    return {
      success: true,
      refundId: `rf_pstk_${Date.now()}`,
      reference,
      amountCents,
      status: 'REFUNDED',
      reason,
      refundedAt: new Date().toISOString()
    };
  }

  async processSplitSettlement({ transactionId, merchantAmountCents, courierAmountCents, platformMarginCents }) {
    return {
      success: true,
      transactionId,
      transfers: [
        { recipient: 'MERCHANT', amountCents: merchantAmountCents, status: 'SUCCESS' },
        { recipient: 'COURIER', amountCents: courierAmountCents, status: 'SUCCESS' },
        { recipient: 'MYAI_PLATFORM', amountCents: platformMarginCents, status: 'RETAINED' }
      ]
    };
  }
}
