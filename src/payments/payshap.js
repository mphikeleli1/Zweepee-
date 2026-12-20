import { externalSideEffectsDisabled, recordPreviewDryRun } from '../lib/sideEffectPolicy.js';

export class PayShapPaymentGateway {
  constructor(stitchClientId, stitchClientSecret, fetchImpl = globalThis.fetch, merchantId = '', env = {}) {
    this.clientId = stitchClientId || '';
    this.clientSecret = stitchClientSecret || '';
    this.merchantId = merchantId || '';
    this.env = env;
    this.fetch = fetchImpl;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
  }

  async getClientToken() {
    if (externalSideEffectsDisabled(this.env)) {
      recordPreviewDryRun('payshap.get_client_token');
      throw new Error('PREVIEW_SIDE_EFFECT_BLOCKED');
    }
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt) return this.accessToken;
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.clientId,
      audience: 'https://secure.stitch.money/connect/token',
      scope: 'client_paymentrequest',
      client_secret: this.clientSecret
    });
    const response = await this.fetch('https://secure.stitch.money/connect/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    if (!response?.ok) throw new Error('STITCH_TOKEN_REQUEST_FAILED');
    const payload = await response.json();
    if (typeof payload?.access_token !== 'string' || !payload.access_token.trim()) {
      throw new Error('STITCH_ACCESS_TOKEN_MISSING');
    }
    const expiresIn = Number(payload.expires_in) || 3600;
    this.accessToken = payload.access_token;
    this.accessTokenExpiresAt = Date.now() + Math.max(60, expiresIn - 60) * 1000;
    return this.accessToken;
  }

  async sendPayShapRequest({
    waId,
    userBank = null,
    sessionRef,
    amountCents = 0,
    description = 'mrAI payment'
  }) {
    if (externalSideEffectsDisabled(this.env)) {
      return recordPreviewDryRun('payshap.send_payment_request', { referencePresent: Boolean(sessionRef), amountPresent: Number(amountCents) > 0 });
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
    if (!this.merchantId) {
      return {
        success: false,
        gateway: 'PAYSHAP_STITCH',
        status: 'STITCH_MERCHANT_NOT_CONFIGURED',
        waId,
        amountCents,
        message: 'No payment request was sent. A Stitch merchant ID must be configured for settlement.'
      };
    }
    const reference = String(sessionRef || '').trim();
    const cents = Number(amountCents);
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(reference) ||
        !Number.isSafeInteger(cents) || cents <= 0) {
      return {
        success: false,
        gateway: 'PAYSHAP_STITCH',
        status: 'INVALID_PAYMENT_REQUEST',
        waId,
        amountCents,
        message: 'No payment request was sent. A valid reference and positive amount in cents are required.'
      };
    }

    try {
      const digest = new Uint8Array(await crypto.subtle.digest(
        'SHA-256', new TextEncoder().encode(reference)
      ));
      const suffix = Array.from(digest.slice(0, 16), byte => byte.toString(16).padStart(2, '0')).join('');
      const idempotencyKey = 'mrai-payshap-' + suffix;
      const payerReference = ('MR' + suffix.slice(0, 10)).slice(0, 12);
      const beneficiaryReference = ('MRAI' + suffix.slice(0, 16)).slice(0, 20);
      const token = await this.getClientToken();

      const response = await this.fetch('https://api.stitch.money/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token,
          'Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify({
          query: `mutation CreatePaymentRequest($input: ClientPaymentInitiationRequestCreateInput!) {
            clientPaymentInitiationRequestCreate(input: $input) {
              paymentInitiationRequest { id url }
            }
          }`,
          variables: {
            input: {
              amount: { quantity: (cents / 100).toFixed(2), currency: 'ZAR' },
              merchantId: this.merchantId,
              payerReference,
              beneficiaryReference,
              externalReference: reference,
              metadata: { description: String(description || '').slice(0, 200), requestedBank: userBank ? String(userBank).slice(0, 80) : null }
            }
          }
        })
      });

      if (!response?.ok) {
        return {
          success: false,
          gateway: 'PAYSHAP_STITCH',
          status: 'PROVIDER_REJECTED',
          reference,
          waId,
          amountCents: cents,
          message: `No payment request was confirmed by Stitch (HTTP ${Number(response?.status) || 'unknown'}).`
        };
      }

      const payload = await response.json();
      if (Array.isArray(payload?.errors) && payload.errors.length) {
        return {
          success: false,
          gateway: 'PAYSHAP_STITCH',
          status: 'PROVIDER_ERROR',
          reference,
          waId,
          amountCents: cents,
          message: 'Stitch returned an error. No payment request is confirmed.'
        };
      }

      const paymentRequest = payload?.data?.clientPaymentInitiationRequest?.paymentInitiationRequest;
      let paymentUrl;
      try {
        const parsed = new URL(paymentRequest?.url);
        const host = parsed.hostname.toLowerCase();
        const trustedHost = host === 'secure.stitch.money' || host.endsWith('.stitch.money') ||
          host === 'secure-local.stitchmoney.com' || host.endsWith('.stitchmoney.com');
        if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !trustedHost ||
            typeof paymentRequest?.id !== 'string' || !paymentRequest.id.trim()) {
          throw new Error('untrusted provider response');
        }
        paymentUrl = parsed.toString();
      } catch {
        return {
          success: false,
          gateway: 'PAYSHAP_STITCH',
          status: 'PROVIDER_UNCONFIRMED',
          reference,
          waId,
          amountCents: cents,
          message: 'Stitch did not return a valid payment request ID and secure hosted payment URL. No payment request is confirmed.'
        };
      }

      return {
        success: true,
        gateway: 'PAYSHAP_STITCH',
        reference,
        providerRequestId: paymentRequest.id,
        waId,
        userBank,
        amountCents: cents,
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
        amountCents: cents,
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
