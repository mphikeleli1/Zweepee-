export class PayFastPaymentGateway {
  constructor(merchantId, merchantKey, passphrase) {
    this.merchantId = merchantId || '';
    this.merchantKey = merchantKey || '';
    this.passphrase = passphrase || '';
    this.zeroFeeThresholdCents = 300000;
  }

  isInstantZeroFeePayFastEligible(amountCents) {
    return Number.isSafeInteger(amountCents) && amountCents > 0 &&
      amountCents <= this.zeroFeeThresholdCents;
  }

  verifyWebhookSignature(payload = {}) {
    // Fail closed until complete ITN signature, source, amount and server
    // validation are implemented together.
    return false;
  }

  async createPaymentSession() {
    // PayFast's custom checkout requires a signed POST form in the documented
    // field order. Returning a query-string URL here is not a valid substitute.
    return {
      success: false,
      gateway: 'PAYFAST',
      status: 'CHECKOUT_NOT_IMPLEMENTED',
      message: 'No PayFast checkout was created. Signed hosted-checkout form submission is not implemented.'
    };
  }

  async createConciergePaymentUrl() {
    return {
      success: false,
      gateway: 'PAYFAST',
      status: 'CHECKOUT_NOT_IMPLEMENTED',
      message: 'No PayFast payment URL was created. Signed hosted-checkout form submission is not implemented.'
    };
  }

  async processRefund({ reference, amountCents = 0, reason = 'Refund requested' }) {
    return {
      success: false,
      status: 'REFUND_NOT_IMPLEMENTED',
      reference,
      amountCents,
      reason,
      message: 'No refund was issued. A verified payment-provider refund integration is required.'
    };
  }
}
