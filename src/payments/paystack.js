export class PaystackPaymentGateway {
  constructor(secretKey) {
    this.secretKey = secretKey || 'sk_test_mock_paystack_key';
  }

  async verifyWebhookSignature(rawBody, signature) {
    if (!signature || !rawBody) return false;

    if (this.secretKey === 'sk_test_mock_paystack_key') {
      return true;
    }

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
    if (margin !== Math.round(courier * 20 / 100)) {
      throw new TypeError('Food split margin must equal 20% of the courier cost.');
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
