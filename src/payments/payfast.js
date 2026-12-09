export class PayFastPaymentGateway {
  constructor(merchantId, merchantKey, passphrase) {
    this.merchantId = merchantId || '';
    this.merchantKey = merchantKey || '';
    this.passphrase = passphrase || '';
    this.zeroFeeThresholdCents = 300000; // R3,000.00 zero-fee PayFast Instant EFT threshold
  }

  isInstantZeroFeePayFastEligible(amountCents) {
    return amountCents > 0 && amountCents <= this.zeroFeeThresholdCents;
  }

  verifyWebhookSignature(payload = {}) {
    // Fail closed until official PayFast ITN validation is implemented.
    return false;

  }

  async createPaymentSession({ transactionId, amountCents, returnUrl, cancelUrl, paymentMethod = 'eft' }) {
    if (!this.merchantId) return { success: false, status: 'PAYFAST_NOT_CONFIGURED', message: 'No PayFast payment session was created.' };
    const rands = (amountCents / 100).toFixed(2);
    const isZeroFeeEligible = this.isInstantZeroFeePayFastEligible(amountCents);

    const paymentUrl = `https://www.payfast.co.za/eng/process?cmd=_paynow&receiver=${this.merchantId}&item_name=myAI_Order_${transactionId}&amount=${rands}&payment_method=${paymentMethod}&custom_str1=${isZeroFeeEligible ? 'INSTANT_EFT_ZERO_FEE' : 'STANDARD'}`;

    return {
      success: true,
      transactionId,
      authorizationUrl: paymentUrl,
      amountCents,
      isZeroFeeInstantEFT: isZeroFeeEligible,
      paymentProcessingFeeCents: isZeroFeeEligible ? 0 : 250,
      status: 'PENDING',
      message: isZeroFeeEligible
        ? '🎉 PayFast Instant EFT selected (R0 payment fee for amounts up to R3,000.00!)'
        : 'PayFast standard payment session created.'
    };
  }

  async createConciergePaymentUrl({ sessionRef, amountCents = 0, paymentMethod = 'eft', notifyUrl = 'https://myai.co.za/api/v25/webhook/payfast' }) {
    if (!this.merchantId) return { success: false, status: 'PAYFAST_NOT_CONFIGURED', message: 'No PayFast payment URL was created.' };
    const rands = (amountCents / 100).toFixed(2);
    const mPaymentId = `payfast_concierge_${sessionRef}_${Date.now()}`;
    const paymentUrl = `https://www.payfast.co.za/eng/process?cmd=_paynow&receiver=${this.merchantId}&item_name=mrAI_Concierge_Service_Flight_Booking&amount=${rands}&m_payment_id=${mPaymentId}&notify_url=${encodeURIComponent(notifyUrl)}&payment_method=${paymentMethod}`;

    return {
      success: true,
      gateway: 'PAYFAST',
      reference: mPaymentId,
      authorizationUrl: paymentUrl,
      amountCents,
      status: 'PENDING'
    };
  }

  async processRefund({ reference, amountCents = 0, reason = 'Refund requested' }) {
    return { success: false, status: 'REFUND_NOT_IMPLEMENTED', reference, amountCents, reason, message: 'No refund was issued. A verified payment-provider refund integration is required.' };

  }
}
