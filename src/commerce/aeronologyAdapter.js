import { externalSideEffectsDisabled, recordPreviewDryRun } from '../lib/sideEffectPolicy.js';

/**
 * Aeronology flight adapter.
 *
 * No mock credentials, synthetic inventory, or fabricated booking receipts.
 * A provider client may be injected once Aeronology supplies its approved API
 * contract and credentials. Until then every live operation fails closed.
 */
export class AeronologyAdapter {
  constructor(options = {}) {
    this.apiKey = options.apiKey || null;
    this.env = options.env || {};
    this.client = options.client || null;
    this.provider = 'AERONOLOGY_SA';
  }

  isConfigured() {
    return Boolean(this.apiKey && this.client);
  }

  unavailable(operation) {
    return {
      success: false,
      executed: false,
      code: 'AERONOLOGY_NOT_CONFIGURED',
      provider: this.provider,
      operation,
      error: 'Aeronology live access is not configured. No live inventory or booking was checked and no action was taken.'
    };
  }

  async searchFlights(params = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('flight.search', { provider: this.provider });
    if (!this.isConfigured() || typeof this.client.searchFlights !== 'function') return this.unavailable('SEARCH');
    try {
      const result = await this.client.searchFlights(params);
      if (!result || result.success !== true || !Array.isArray(result.offers)) {
        return { success: false, executed: true, code: 'INVALID_PROVIDER_RESPONSE', error: 'Aeronology did not return a valid flight-offer list.' };
      }
      return { ...result, provider: this.provider, offers: result.offers.filter(o =>
        o && typeof o.offerId === 'string' && o.offerId.trim() &&
        Number.isFinite(o.priceCents) && o.priceCents >= 0 &&
        typeof o.currency === 'string' && o.currency.trim()
      ) };
    } catch (error) {
      return { success: false, executed: true, code: 'PROVIDER_ERROR', error: 'Flight search failed at the provider. Please try again.' };
    }
  }

  async issueTicket(params = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('flight.issue_ticket', { provider: this.provider, offerPresent: Boolean(params.offerId) });
    if (!this.isConfigured() || typeof this.client.issueTicket !== 'function') return this.unavailable('BOOK');
    if (!params.offerId || !params.passengerDetails || !params.passengerDetails.firstName || !params.passengerDetails.lastName) {
      return { success: false, executed: false, code: 'REQUIRED_DETAILS_MISSING', error: 'A selected live offer and complete passenger details are required.' };
    }
    if (params.approved !== true || !params.paymentReference) {
      return { success: false, executed: false, code: 'APPROVAL_OR_PAYMENT_MISSING', error: 'Explicit passenger approval and verified payment evidence are required before ticket issuance.' };
    }
    try {
      const result = await this.client.issueTicket(params);
      if (!result || result.success !== true || !result.pnr || !result.providerReference) {
        return { success: false, executed: true, code: 'BOOKING_NOT_CONFIRMED', error: 'The provider did not return a verifiable booking confirmation.' };
      }
      return { ...result, provider: this.provider, verified: true };
    } catch (error) {
      return { success: false, executed: true, code: 'PROVIDER_ERROR', error: 'Ticket issuance could not be confirmed. Check with the provider before retrying.' };
    }
  }

  async getBookingStatus(params = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('flight.booking_status', { provider: this.provider });
    if (!this.isConfigured() || typeof this.client.getBookingStatus !== 'function') return this.unavailable('BOOKING_STATUS');
    try {
      const result = await this.client.getBookingStatus(params);
      return result && result.success === true
        ? { ...result, provider: this.provider }
        : { success: false, executed: true, code: 'STATUS_UNCONFIRMED', error: 'The provider did not confirm booking status.' };
    } catch {
      return { success: false, executed: true, code: 'PROVIDER_ERROR', error: 'Booking status could not be verified.' };
    }
  }

  async getFlightStatus(params = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('flight.flight_status', { provider: this.provider });
    if (!this.isConfigured() || typeof this.client.getFlightStatus !== 'function') return this.unavailable('FLIGHT_STATUS');
    try {
      const result = await this.client.getFlightStatus(params);
      return result && result.success === true
        ? { ...result, provider: this.provider }
        : { success: false, executed: true, code: 'STATUS_UNCONFIRMED', error: 'The airline did not return a verified flight status.' };
    } catch {
      return { success: false, executed: true, code: 'PROVIDER_ERROR', error: 'Flight status could not be verified.' };
    }
  }

  // Servicing is deliberately outside mrAI's travel scope.
  async rebookFlight() { return { success: false, executed: false, code: 'OUT_OF_SCOPE', error: 'Rebooking is handled directly by the airline or booking provider.' }; }
  async refundBooking() { return { success: false, executed: false, code: 'OUT_OF_SCOPE', error: 'Refunds are handled directly by the airline or booking provider.' }; }
  async voidTicket() { return { success: false, executed: false, code: 'OUT_OF_SCOPE', error: 'Ticket cancellation or voiding is handled directly by the airline or booking provider.' }; }
  async addAncillaries() { return { success: false, executed: false, code: 'NOT_CONFIGURED', error: 'Seat and baggage add-ons are not configured.' }; }
}
