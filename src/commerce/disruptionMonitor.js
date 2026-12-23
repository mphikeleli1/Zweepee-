import { hasProviderAdapterContract } from '../core/execution/providerAdapterContract.js';
import { AeronologyAdapter } from './aeronologyAdapter.js';

/**
 * Flight monitoring is notification-only. It never changes a booking.
 */
export class FlightDisruptionMonitor {
  constructor(flightIssuer, aeronologyAdapter) {
    this.flightIssuer = flightIssuer;
    this.aeronology = aeronologyAdapter || new AeronologyAdapter();
    if (!hasProviderAdapterContract(this.aeronology, ['getFlightStatus'], { identityField: 'provider' })) {
      throw new TypeError('Flight-status provider must satisfy the shared Core adapter contract');
    }
  }

  async checkFlightDisruption(pnr) {
    const record = this.flightIssuer.getPnrRecord(pnr);
    if (!record) return { success: false, code: 'PNR_NOT_FOUND', error: 'PNR not found in mrAI records.' };
    const status = await this.aeronology.getFlightStatus({
      pnr,
      flightNumber: record.flightNumber,
      departureDate: record.departureDate
    });
    if (!status?.success || status.verified !== true) {
      return { success: false, executed: Boolean(status?.executed), code: status?.code || 'STATUS_UNVERIFIED', error: status?.error || 'Flight status could not be verified.' };
    }
    return {
      success: true,
      verified: true,
      pnr,
      status: status.status,
      disruption: Boolean(status.disruption),
      notice: status.disruption
        ? 'Your flight may be disrupted. mrAI has not changed your booking. Please contact the airline or booking provider for rebooking or refund assistance.'
        : 'The provider returned the latest available flight status.'
    };
  }

  async checkFlightDisruptionAndAutoRebook(pnr) {
    const result = await this.checkFlightDisruption(pnr);
    return { ...result, autoRebooked: false, code: result.success ? 'NOTIFICATION_ONLY' : result.code };
  }
}
