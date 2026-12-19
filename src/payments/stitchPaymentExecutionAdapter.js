import { PayShapPaymentGateway } from './payshap.js';

const SAFE_REFERENCE = /^[A-Za-z0-9._-]{8,64}$/;

function requiredText(value, label, max = 160) {
  const text = String(value ?? '').trim();
  if (!text || text.length > max) throw new TypeError(label + ' is required and must be within the permitted length');
  return text;
}

/**
 * ExecutionService connector for a configured Stitch merchant collection flow.
 * It creates a hosted payment request for the actor; it does not debit an
 * account, transfer funds, or verify that the payer completed payment.
 */
export class StitchPaymentExecutionAdapter {
  constructor({ gateway }) {
    if (!gateway || typeof gateway.sendPayShapRequest !== 'function') {
      throw new TypeError('A configured PayShap/Stitch gateway is required');
    }
    this.gateway = gateway;
  }

  async prepare(input = {}, context = {}) {
    if (context.action !== 'payment.request') throw new Error('STITCH_PAYMENT_ACTION_NOT_SUPPORTED');
    const amountCents = Number(input.amountCents);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      throw new TypeError('A positive amount in ZAR cents is required');
    }
    const reference = requiredText(input.reference, 'A stable payment reference', 64);
    if (!SAFE_REFERENCE.test(reference)) throw new TypeError('Invalid payment reference');
    const description = requiredText(input.description || 'mrAI payment request', 'Payment description', 160);
    if (typeof context.userId !== 'string' || !context.userId.trim()) {
      throw new TypeError('The paying actor is required');
    }
    const actorDigest = new Uint8Array(await crypto.subtle.digest(
      'SHA-256', new TextEncoder().encode(JSON.stringify({
        actorId: context.userId, reference, amountCents, description, currency: 'ZAR'
      }))
    ));
    const sessionRef = 'mrai-' + [...actorDigest.slice(0, 20)]
      .map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return {
      preview: {
        provider: 'Stitch / PayShap',
        action: 'Create hosted payment request',
        amountCents,
        currency: 'ZAR',
        reference,
        description,
        payer: context.userId,
        notice: 'This creates a payment request only. The payer must approve it in their own bank app. It does not confirm that money has been paid.'
      },
      operation: {
        kind: 'stitch.payment_request',
        waId: context.userId,
        paymentReference: reference,
        sessionRef,
        amountCents,
        description
      }
    };
  }

  async execute(operation) {
    if (operation?.kind !== 'stitch.payment_request') throw new Error('STITCH_PAYMENT_OPERATION_NOT_SUPPORTED');
    const result = await this.gateway.sendPayShapRequest({
      waId: operation.waId,
      userBank: null,
      sessionRef: operation.sessionRef,
      amountCents: operation.amountCents,
      description: operation.description
    });
    if (!result?.success || result.status !== 'REQUEST_CREATED' ||
        typeof result.providerRequestId !== 'string' || !result.providerRequestId ||
        typeof result.authorizationUrl !== 'string') {
      const error = new Error('STITCH_PAYMENT_REQUEST_NOT_CONFIRMED');
      error.code = 'STITCH_PAYMENT_REQUEST_NOT_CONFIRMED';
      throw error;
    }
    return {
      provider: 'stitch-payment-request',
      requestId: result.providerRequestId,
      reference: result.reference,
      paymentReference: operation.paymentReference,
      amountCents: result.amountCents,
      currency: 'ZAR',
      authorizationUrl: result.authorizationUrl,
      status: 'REQUEST_CREATED'
    };
  }

  async verify(submission) {
    let url;
    try { url = new URL(submission?.authorizationUrl); } catch {}
    const host = url?.hostname?.toLowerCase() || '';
    const trustedHost = host === 'secure.stitch.money' || host.endsWith('.stitch.money') ||
      host === 'secure-local.stitchmoney.com' || host.endsWith('.stitchmoney.com');
    const verified = submission?.provider === 'stitch-payment-request' &&
      typeof submission.requestId === 'string' && !!submission.requestId.trim() &&
      SAFE_REFERENCE.test(String(submission.reference || '')) &&
      SAFE_REFERENCE.test(String(submission.paymentReference || '')) &&
      Number.isSafeInteger(submission.amountCents) && submission.amountCents > 0 &&
      submission.currency === 'ZAR' && submission.status === 'REQUEST_CREATED' &&
      url?.protocol === 'https:' && !url.username && !url.password && trustedHost;
    return {
      verified,
      evidence: verified ? {
        requestId: submission.requestId,
        paymentRequestReference: submission.paymentReference,
        amountCents: submission.amountCents,
        currency: 'ZAR',
        status: 'REQUEST_CREATED',
        authorizationUrl: url.toString(),
        paymentCompleted: false
      } : { status: 'REQUEST_NOT_VERIFIED', paymentCompleted: false }
    };
  }
}
