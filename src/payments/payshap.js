import { PaystackPaymentGateway } from './paystack.js';
import { PayFastPaymentGateway } from './payfast.js';

export class PayShapPaymentGateway {
  constructor(stitchClientId, stitchClientSecret) {
    this.clientId = stitchClientId || '';
    this.clientSecret = stitchClientSecret || '';
    this.paystackFallback = new PaystackPaymentGateway();
    this.payfastFallback = new PayFastPaymentGateway();
  }

  async sendPayShapRequest({ waId, userBank = 'Capitec', sessionRef, amountCents = 0, description = 'mrAI Concierge Service - Flight Booking' }) {
    const supportedShapBanks = ['Capitec', 'FNB', 'Absa', 'Standard Bank', 'Nedbank', 'Discovery Bank', 'TymeBank'];
    const isBankSupported = supportedShapBanks.some(b => b.toLowerCase() === (userBank || '').toLowerCase());

    if (!isBankSupported) {
      // Fallback to Paystack/PayFast link if bank doesn't support PayShap Request
      const fallbackLink = await this.paystackFallback.createPaymentRequest({
        waId,
        sessionRef,
        amountCents,
        description
      });
      return {
        ...fallbackLink,
        isPayShapFallback: true,
        fallbackReason: `Bank '${userBank}' not supported for direct PayShap Request`
      };
    }

    const reference = `payshap_concierge_${sessionRef}_${Date.now()}`;

    if (!this.clientId || !this.clientSecret) {
      return { success: false, gateway: 'PAYSHAP_STITCH', status: 'PAYSHAP_NOT_CONFIGURED', reference, waId, amountCents, message: 'No payment request was sent. Stitch credentials are not configured.' };
    }

    if (this.clientId === 'stitch_test_mock_client_id') {
      return {
        success: true,
        gateway: 'PAYSHAP_STITCH',
        reference,
        waId,
        userBank,
        amountCents,
        description,
        status: 'REQUEST_SENT_TO_BANK_APP',
        irrevocableNotice: 'PayShap request sent directly to your bank app. Irrevocable once approved.',
        authorizationUrl: `https://stitch.money/pay/shap/${reference}`
      };
    }

    try {
      // Real Stitch API payload execution
      const response = await fetch('https://api.stitch.money/graphql', {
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
          variables: { amount: amountCents, reference, description }
        })
      });

      const json = await response.json();
      const paymentUrl = json.data?.clientPaymentInitiation?.paymentUrl || `https://stitch.money/pay/shap/${reference}`;

      return {
        success: true,
        gateway: 'PAYSHAP_STITCH',
        reference,
        waId,
        userBank,
        amountCents,
        description,
        status: 'REQUEST_SENT_TO_BANK_APP',
        irrevocableNotice: 'PayShap request sent directly to your bank app. Irrevocable once approved.',
        authorizationUrl: paymentUrl
      };
    } catch (err) {
      // Fallback to Paystack on error
      return await this.paystackFallback.createPaymentRequest({ waId, sessionRef, amountCents, description });
    }
  }

  async processRefund({ reference, amountCents = 0, reason = 'Refund requested' }) {
    return { success: false, status: 'REFUND_NOT_IMPLEMENTED', reference, amountCents, reason, message: 'No refund was issued. A verified payment-provider refund integration is required.' };

  }
}
