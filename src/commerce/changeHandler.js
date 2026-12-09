/**
 * Booking changes are intentionally outside mrAI's flight-service scope.
 * Keep this compatibility handler so old callers receive an honest handoff.
 */
export class FlightChangeHandler {
  constructor(flightIssuer) {
    this.flightIssuer = flightIssuer;
  }

  async processFlightChangeRequest({ pnr } = {}) {
    const record = pnr ? this.flightIssuer?.getPnrRecord(pnr) : null;
    if (!record) return { success: false, executed: false, code: 'PNR_NOT_FOUND', error: 'PNR not found in mrAI records.' };
    return {
      success: false,
      executed: false,
      code: 'OUT_OF_SCOPE',
      pnr,
      status: 'AIRLINE_HANDOFF_REQUIRED',
      userNotificationText: 'I can help retrieve your booking details, but mrAI does not change or cancel flights. Please contact the airline or booking provider directly.'
    };
  }
}
