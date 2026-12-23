import { hasProviderAdapterContract } from '../core/execution/providerAdapterContract.js';
import { AeronologyAdapter } from './aeronologyAdapter.js';

/** Compatibility facade over the configured Aeronology provider adapter. */
export class ConsortiumFlightEngine {
  constructor(options = {}) {
    this.aeronology = options.aeronologyAdapter || new AeronologyAdapter(options);
    if (!hasProviderAdapterContract(this.aeronology, ['searchFlights', 'issueTicket', 'getBookingStatus'], { identityField: 'provider' })) {
      throw new TypeError('Flight provider must satisfy the shared Core adapter contract');
    }
  }
  async searchFlights(params) { return this.aeronology.searchFlights(params); }
  async issueTicket(params) { return this.aeronology.issueTicket(params); }
  async retrieveOrder(params) { return this.aeronology.getBookingStatus(params); }
  async changeBooking() {
    return { success: false, executed: false, code: 'OUT_OF_SCOPE', error: 'Booking changes must be handled directly by the airline or booking provider.' };
  }
  async executeNDCCheckIn() {
    return { success: false, executed: false, code: 'CHECKIN_NOT_CONFIGURED', error: 'A live check-in provider is not configured.' };
  }
}
