export class PayShapPaymentGateway {
  constructor(stitchClientId, stitchClientSecret, fetchImpl = globalThis.fetch) {
    this.clientId = stitchClientId || '';
    this.clientSecret = stitchClientSecret || '';
    this.fetch = fetchImpl;
  }

  async sendPayShapRequest({
    waId,
    userBank = 'Capitec',
    sessionRef,
    amountCents = 0,
    description = 'mrAI Concierge Service - Flight Booking'
  }) {
    const supportedShapBanks = ['Capitec', 'FNB', 'Absa', 'Standard Bank', 'Nedbank', 'Discovery Bank', 'TymeBank'];
    const normalizedBank = String(userBank || '').trim().toLowerCase();
    const isBankSupported = supportedShapBanks.some(bank => bank.toLowerCase() === normalizedBank);

    if (!isBankSupported) {
      return {
        success: false,
        gateway: 'PAYSHAP_STITCH',
        status: 'BANK_NOT_SUPPORTED',
        waId,
        userBank,
        amountCents,
        message: 'No PayShap request was sent. This bank is not on the supported-bank list.'
      };
    }

    if (!this.clientId || !this.clientSecret) {
      return {
        success: false,
        gateway: 'PAYSHAP_STITCH',
        status: 'PAYSHAP_NOT_CONFIGURED',
        waId,
        amountCents,
        message: 'No payment request was sent. Stitch credentials are not configured.'
      };
    }

    if (!sessionRef || !/^[A-Za-z0-9._-]{1,100}$/.test(String(sessionRef)) ||
        !Number.isSafeInteger(Number(amountCents)) || Number(amountCents) <= 0 ||
        !Number.isSafeInteger(Number(amountCents))) {
      return {
        success: false,
        gateway: 'PAYSHAP_STITCH',
        status: 'INVALID_PAYMENT_REQUEST',
        waId,
        amountCents,
        message: 'No payment request was sent. A valid reference and positive amount in cents are required.'
      };
    }

    const reference = `payshap_concierge_${sessionRef}_${crypto.randomUUID()}`;
    try {
      const response = await this.fetch('https://api.stitch.money/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.clientSecret}`
        },
        body: JSON.stringify({
          query: `
            mutation CreatePayShapRequest($amount: Int!, $reference: String!, $description: String!) {
              clientPaymentInitiation(input: { amount: $amount, reference: $reference, description: $description }) {
                paymentUrl
              }
            }
          `,
          variables: { amount: Number(amountCents), reference, description: String(description || '').slice(0, 200) }
        })
      });

      if (!response?.ok) {
        return {
          success: false,
          gateway: 'PAYSHAP_STITCH',
          status: 'PROVIDER_REJECTED',
          reference,
          waId,
          amountCents,
          message: `No payment request was confirmed by Stitch (HTTP ${Number(response?.status) || 'unknown'}).`
        };
      }

      const json = await response.json();
      const paymentUrlValue = json?.data?.clientPaymentInitiation?.paymentUrl;
      if (Array.isArray(json?.errors) && json.errors.length) {
        return {
          success: false,
          gateway: 'PAYSHAP_STITCH',
          status: 'PROVIDER_ERROR',
          reference,
          waId,
          amountCents,
          message: 'Stitch returned an error. No payment request is confirmed.'
        };
      }

      let paymentUrl;
      try {
        const parsed = new URL(paymentUrlValue);
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('unsafe URL');
        paymentUrl = parsed.toString();
      } catch {
        return {
          success: false,
          gateway: 'PAYSHAP_STITCH',
          status: 'PROVIDER_UNCONFIRMED',
          reference,
          waId,
          amountCents,
          message: 'Stitch did not return a valid secure payment URL. No payment request is confirmed.'
        };
      }

      return {
        success: true,
        gateway: 'PAYSHAP_STITCH',
        reference,
        waId,
        userBank,
        amountCents: Number(amountCents),
        description,
        status: 'REQUEST_CREATED',
        irrevocableNotice: 'The payment is irrevocable only if and when you approve it in your bank app.',
        authorizationUrl: paymentUrl
      };
    } catch (error) {
      return {
        success: false,
        gateway: 'PAYSHAP_STITCH',
        status: 'PROVIDER_UNAVAILABLE',
        waId,
        amountCents,
        message: 'No payment request is confirmed. Stitch could not be reached; please retry later.'
      };
    }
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
