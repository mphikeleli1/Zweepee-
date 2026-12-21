import { externalSideEffectsDisabled, recordPreviewDryRun } from '../lib/sideEffectPolicy.js';

/**
 * 1Checkin adapter. No synthetic registrations, seats, check-in status,
 * boarding-pass URLs, or unverified webhook acknowledgements.
 */
export class CheckinAdapter {
  constructor(options = {}) {
    this.apiKey = options.apiKey || null;
    this.env = options.env || {};
    this.client = options.client || null;
    this.webhookSecret = options.webhookSecret || null;
  }

  unavailable(operation) {
    return { success: false, executed: false, code: 'CHECKIN_NOT_CONFIGURED', operation, error: '1Checkin is not connected. No check-in has been performed.' };
  }

  async registerPassengerForAutoCheckin(params = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('checkin.register_passenger', { pnrPresent: Boolean(params.pnr) });
    if (!this.apiKey || !this.client || typeof this.client.registerPassengerForAutoCheckin !== 'function') return this.unavailable('REGISTER');
    if (!params.pnr || !params.passengerLastName) return { success: false, executed: false, code: 'REQUIRED_DETAILS_MISSING', error: 'A valid PNR and passenger surname are required.' };
    try {
      const result = await this.client.registerPassengerForAutoCheckin(params);
      if (!result || result.success !== true || !result.onecheckinRef || !result.providerReference) {
        return { success: false, executed: true, code: 'REGISTRATION_UNCONFIRMED', error: '1Checkin did not return a verifiable registration receipt.' };
      }
      return { ...result, verified: true };
    } catch {
      return { success: false, executed: true, code: 'PROVIDER_ERROR', error: 'Check-in registration could not be confirmed.' };
    }
  }

  async getCheckinStatus(params = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('checkin.get_status', { pnrPresent: Boolean(params.pnr) });
    if (!this.apiKey || !this.client || typeof this.client.getCheckinStatus !== 'function') return this.unavailable('STATUS');
    try {
      const result = await this.client.getCheckinStatus(params);
      if (!result || result.success !== true) return { success: false, executed: true, code: 'STATUS_UNCONFIRMED', error: '1Checkin did not confirm check-in status.' };
      if (result.checkinStatus === 'CHECKED_IN' && !result.boardingPassPdfUrl) {
        return { success: false, executed: true, code: 'BOARDING_PASS_MISSING', error: 'Check-in status was returned without a boarding pass.' };
      }
      return result;
    } catch {
      return { success: false, executed: true, code: 'PROVIDER_ERROR', error: 'Check-in status could not be verified.' };
    }
  }

  async receiveBoardingPassWebhook(payload = {}, verification = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('checkin.receive_boarding_pass_webhook', { pnrPresent: Boolean(payload.pnr) });
    if (!this.webhookSecret || !this.client || typeof this.client.verifyWebhook !== 'function') {
      return { success: false, executed: false, code: 'WEBHOOK_VERIFICATION_NOT_CONFIGURED', error: 'Boarding-pass webhook authenticity cannot be verified.' };
    }
    const valid = await this.client.verifyWebhook(payload, verification, this.webhookSecret);
    if (valid !== true) return { success: false, executed: false, code: 'INVALID_WEBHOOK_SIGNATURE', error: 'Webhook signature is invalid.' };
    if (!payload.pnr || !payload.boardingPassUrl || !/^https:\/\//i.test(payload.boardingPassUrl)) {
      return { success: false, executed: false, code: 'INVALID_WEBHOOK_PAYLOAD', error: 'Webhook payload is incomplete or contains an unsafe boarding-pass URL.' };
    }
    return {
      success: true,
      verified: true,
      pnr: payload.pnr,
      onecheckinRef: payload.onecheckinRef || null,
      checkinStatus: 'BOARDING_PASS_AVAILABLE',
      boardingPassUrl: payload.boardingPassUrl
    };
  }
}
