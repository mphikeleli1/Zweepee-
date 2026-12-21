import { AeronologyAdapter } from './aeronologyAdapter.js';
import { CheckinAdapter } from './checkinAdapter.js';
import { externalSideEffectsDisabled, recordPreviewDryRun } from '../lib/sideEffectPolicy.js';

/** Provider-backed flight orchestration. No fabricated travel outcomes. */
export class TripManagementEngine {
  constructor(flightEngine, saStack, options = {}) {
    this.env = options.env || {};
    this.aeronology = flightEngine || new AeronologyAdapter({ ...(options.aeronology || {}), env: this.env });
    this.checkin = options.checkinAdapter || new CheckinAdapter({ ...(options.checkin || {}), env: this.env });
    this.saStack = saStack;
  }

  async searchMultiAirlineFlights(params = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('flight.search', { provider: 'AERONOLOGY_SA' });
    return this.aeronology.searchFlights(params);
  }

  async executeAutoCheckIn(params = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('checkin.execute_auto_checkin', { pnrPresent: Boolean(params.pnr) });
    if (!params.pnr || !params.passengerLastName) return { success: false, executed: false, code: 'REQUIRED_DETAILS_MISSING', error: 'A valid booking reference and passenger surname are required.' };
    const registration = await this.checkin.registerPassengerForAutoCheckin(params);
    if (!registration?.success || registration.verified !== true) return registration;
    const status = await this.checkin.getCheckinStatus({ pnr: params.pnr, onecheckinRef: registration.onecheckinRef });
    return status?.success ? { ...status, onecheckinRef: registration.onecheckinRef, verified: true } : { ...status, onecheckinRef: registration.onecheckinRef, checkinStatus: 'PENDING_PROVIDER_CONFIRMATION' };
  }

  async arrangeGroundTransfer() { return { success: false, executed: false, status: 'SERVICE_RETIRED', provider: null, voucherCode: null, driverStatus: 'NOT_BOOKED', message: 'mrAI does not operate an e-hailing fleet or arrange ground transport. No driver was booked.' }; }
  async executeHotelReconfirmation() { return { success: false, executed: false, code: 'NOT_CONFIGURED', error: 'Hotel reconfirmation is not part of the current live flight service. No hotel was contacted.' }; }

  async checkDisruptionAndAutoRebook(params = {}) {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('flight.check_disruption', { provider: 'AERONOLOGY_SA' });
    const result = await this.aeronology.getFlightStatus(params);
    if (!result?.success || result.verified !== true) return { success: false, executed: Boolean(result?.executed), autoRebooked: false, code: result?.code || 'STATUS_UNVERIFIED', error: result?.error || 'Flight status could not be verified.' };
    return { success: true, verified: true, autoRebooked: false, isDisrupted: Boolean(result.disruption), statusReport: result, noticeMessage: result.disruption ? 'Your flight may be disrupted. mrAI has not changed your booking. Please contact the airline or booking provider for rebooking or refund assistance.' : 'Your flight status was checked with the provider.' };
  }

  validatePassportAndVisaRules() { return { isValid: null, verified: false, errors: [], warnings: ['Passport and visa entry requirements must be checked against the destination country and official authorities. mrAI does not certify travel-document eligibility.'] }; }
  calculateFareRefundRules() { return { success: false, executed: false, code: 'OUT_OF_SCOPE', error: 'Refund eligibility and amounts must be confirmed by the airline or booking provider. mrAI does not calculate or process refunds.' }; }
  generateTaxInvoice() { return { success: false, executed: false, code: 'NOT_CONFIGURED', error: 'mrAI cannot issue a tax invoice until its legal entity and VAT registration details are verified and connected to invoicing.' }; }
}