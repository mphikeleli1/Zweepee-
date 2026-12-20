import { externalSideEffectsDisabled, recordPreviewDryRun } from '../lib/sideEffectPolicy.js';
import { CheckinAdapter } from './checkinAdapter.js';

export class CheckinWorker {
  constructor(flightIssuer, checkinAdapter, options = {}) {
    this.env = options.env || {};
    this.flightIssuer = flightIssuer;
    this.checkinAdapter = checkinAdapter || new CheckinAdapter({ env: this.env });
  }

  async runScheduledCheckinBatch() {
    if (externalSideEffectsDisabled(this.env)) return recordPreviewDryRun('checkin.scheduled_batch', { pnrCount: this.flightIssuer?.storedPnrs?.size || 0 });
    const records = Array.from(this.flightIssuer.storedPnrs.values())
      .filter(record => record.onecheckinRef && record.checkinStatus === 'REGISTERED_FOR_CHECKIN');
    const results = [];

    for (const record of records) {
      const result = await this.checkinAdapter.getCheckinStatus({
        pnr: record.pnr,
        onecheckinRef: record.onecheckinRef
      });
      if (result?.success && result.checkinStatus === 'CHECKED_IN' && result.boardingPassPdfUrl) {
        record.checkinStatus = 'CHECKED_IN';
        record.allocatedSeat = result.allocatedSeat || null;
        record.boardingPassUrl = result.boardingPassPdfUrl;
        results.push({ pnr: record.pnr, checkedIn: true, allocatedSeat: record.allocatedSeat, boardingPassPdfUrl: record.boardingPassUrl });
      } else {
        results.push({ pnr: record.pnr, checkedIn: false, error: result?.error || 'Check-in not confirmed.' });
      }
    }

    return {
      success: true,
      processedBatchSize: records.length,
      checkedInCount: results.filter(item => item.checkedIn).length,
      results,
      timestamp: new Date().toISOString()
    };
  }
}
