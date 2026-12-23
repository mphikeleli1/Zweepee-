import { ConsortiumFlightEngine } from './consortiumFlight.js';

/**
 * Retired compatibility facade.
 * It may delegate to the shared authorised flight provider, but it cannot
 * fabricate holds, prices, ticket confirmations or release receipts.
 */
export class DuffelFlightEngine {
  constructor(apiToken, options = {}) {
    this.consortium = options.consortium || new ConsortiumFlightEngine(options);
  }

  async searchFlights(params) {
    return this.consortium.searchFlights(params);
  }

  async createHoldOrder({ offerId } = {}) {
    return {
      success: false,
      executed: false,
      code: 'FLIGHT_HOLD_NOT_SUPPORTED',
      offerId: typeof offerId === 'string' ? offerId : null,
      status: 'NOT_CREATED',
      error: 'A live provider hold operation is not configured. No fare or booking hold was created.'
    };
  }

  async payAndConfirmOrder({ orderId, passengerDetails = {}, paymentReference = '', approved = false } = {}) {
    if (!orderId || approved !== true || !paymentReference) {
      return {
        success: false,
        executed: false,
        code: 'APPROVAL_OR_PAYMENT_MISSING',
        error: 'A selected live offer, explicit passenger approval and verified payment reference are required.'
      };
    }
    const result = await this.consortium.issueTicket({
      offerId: orderId,
      passengerDetails,
      paymentReference,
      approved: true
    });
    if (result?.success !== true || result.verified !== true || !result.pnr || !result.providerReference) {
      return {
        success: false,
        executed: Boolean(result?.executed),
        code: result?.code || 'BOOKING_NOT_CONFIRMED',
        error: result?.error || 'The flight provider did not return a verifiable ticket receipt.'
      };
    }
    return {
      success: true,
      verified: true,
      orderId,
      bookingReference: result.pnr,
      providerReference: result.providerReference,
      status: 'CONFIRMED_E_TICKET_ISSUED',
      eTicketPdfUrl: result.eTicketPdfUrl || null,
      confirmedAt: result.issuedAt || null
    };
  }

  async releaseHoldOrder(orderId) {
    return {
      success: false,
      executed: false,
      code: 'FLIGHT_HOLD_RELEASE_NOT_SUPPORTED',
      orderId: typeof orderId === 'string' ? orderId : null,
      status: 'NOT_RELEASED',
      error: 'No live provider hold-release operation is configured. No release was claimed.'
    };
  }

  generateSecurePassengerFormUrl() {
    return null;
  }
}
