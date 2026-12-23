import { hasProviderAdapterContract } from '../core/execution/providerAdapterContract.js';
import { AeronologyAdapter } from './aeronologyAdapter.js';
import { CheckinAdapter } from './checkinAdapter.js';

/**
 * Booking coordinator. A booking is stored only after a verified provider
 * receipt. The in-memory map is a short-lived cache, not durable storage.
 */
export class FlightIssuer {
  constructor(aeronologyAdapter, checkinAdapter, options = {}) {
    this.aeronology = aeronologyAdapter || new AeronologyAdapter();
    this.checkin = checkinAdapter || new CheckinAdapter();
    if (!hasProviderAdapterContract(this.aeronology, ['issueTicket'], { identityField: 'provider' }) ||
        !hasProviderAdapterContract(this.checkin, ['registerPassengerForAutoCheckin'], { requireProviderId: false })) {
      throw new TypeError('Travel providers must satisfy the shared Core adapter contract');
    }
    this.storedPnrs = new Map();
    this.persistBooking = options.persistBooking || null;
  }

  async processAndIssueTicket({ offerId, passengerDetails, paymentReference = '', approved = false } = {}) {
    if (!offerId || !passengerDetails?.firstName || !passengerDetails?.lastName) {
      return { success: false, executed: false, code: 'REQUIRED_DETAILS_MISSING', error: 'A selected offer and complete passenger details are required.' };
    }
    if (approved !== true || !paymentReference) {
      return { success: false, executed: false, code: 'APPROVAL_OR_PAYMENT_MISSING', error: 'Passenger approval and verified payment evidence are required.' };
    }

    const issueResult = await this.aeronology.issueTicket({ offerId, passengerDetails, paymentReference, approved: true });
    if (!issueResult?.success || issueResult.verified !== true || !issueResult.pnr || !issueResult.providerReference) {
      return { success: false, executed: Boolean(issueResult?.executed), code: issueResult?.code || 'BOOKING_NOT_CONFIRMED', error: issueResult?.error || 'No verifiable ticket receipt was returned.' };
    }

    const record = {
      pnr: issueResult.pnr,
      providerReference: issueResult.providerReference,
      eTicketPdfUrl: issueResult.eTicketPdfUrl || null,
      aeronologyRef: issueResult.aeronologyRef || null,
      onecheckinRef: null,
      checkinStatus: 'NOT_REGISTERED',
      boardingPassUrl: null,
      passengerLastName: passengerDetails.lastName,
      passengerFirstName: passengerDetails.firstName,
      issuedAt: issueResult.issuedAt || new Date().toISOString(),
      paymentReference
    };

    if (this.persistBooking) {
      try { await this.persistBooking(record); }
      catch { return { success: false, executed: true, code: 'BOOKING_PERSISTENCE_FAILED', error: 'The provider issued a ticket, but mrAI could not securely save its record. Contact support before taking further action.', pnr: record.pnr }; }
    }
    this.storedPnrs.set(record.pnr, record);

    // Check-in registration is a separate step and must not invalidate a real ticket.
    const registration = await this.checkin.registerPassengerForAutoCheckin({
      pnr: record.pnr,
      passengerLastName: passengerDetails.lastName
    });
    if (registration?.success && registration.verified === true) {
      record.onecheckinRef = registration.onecheckinRef;
      record.checkinStatus = 'REGISTERED_FOR_CHECKIN';
    }

    return {
      success: true,
      verified: true,
      pnr: record.pnr,
      providerReference: record.providerReference,
      eTicketPdfUrl: record.eTicketPdfUrl,
      checkinRegistration: registration?.success ? 'REGISTERED' : 'NOT_REGISTERED',
      checkinMessage: registration?.error || null,
      status: 'TICKET_ISSUED_PROVIDER_CONFIRMED',
      pnrRecord: record
    };
  }

  getPnrRecord(pnr) {
    return this.storedPnrs.get(pnr) || null;
  }
}
