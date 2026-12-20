import test from 'node:test';
import assert from 'node:assert/strict';
import { AeronologyAdapter } from '../src/commerce/aeronologyAdapter.js';
import { CheckinAdapter } from '../src/commerce/checkinAdapter.js';
import { TripManagementEngine } from '../src/commerce/tripManagement.js';
import { FlightIssuer } from '../src/commerce/flightIssue.js';
import { CheckinWorker } from '../src/commerce/checkinWorker.js';
import { transcribeVoiceNote } from '../src/voice.js';

test('preview mode blocks flight and check-in provider calls and records dry-run events', async () => {
  const env = { DISABLE_EXTERNAL_SIDE_EFFECTS: 'true' };
  let providerCalls = 0;
  const originalInfo = console.info;
  const logs = [];
  console.info = (...args) => logs.push(args.join(' '));
  try {
    const flights = new AeronologyAdapter({
      env,
      apiKey: 'preview-only-key',
      client: {
        searchFlights: async () => { providerCalls++; return { success: true, offers: [] }; },
        issueTicket: async () => { providerCalls++; return { success: true }; },
        getBookingStatus: async () => { providerCalls++; return { success: true }; },
        getFlightStatus: async () => { providerCalls++; return { success: true }; }
      }
    });
    const checkin = new CheckinAdapter({
      env,
      apiKey: 'preview-only-key',
      webhookSecret: 'preview-webhook-secret',
      client: {
        verifyWebhook: async () => { providerCalls++; return true; },
        registerPassengerForAutoCheckin: async () => { providerCalls++; return { success: true }; },
        getCheckinStatus: async () => { providerCalls++; return { success: true }; }
      }
    });
    const trip = new TripManagementEngine(flights, null, { env, checkinAdapter: checkin });

    const search = await trip.searchMultiAirlineFlights({ origin: 'JNB', destination: 'CPT' });
    const ticket = await flights.issueTicket({ offerId: 'offer-1' });
    const registration = await trip.executeAutoCheckIn({ pnr: 'ABC123', passengerLastName: 'Example' });
    const directRegistration = await checkin.registerPassengerForAutoCheckin({ pnr: 'ABC123', passengerLastName: 'Example' });
    const webhook = await checkin.receiveBoardingPassWebhook({ pnr: 'ABC123', boardingPassUrl: 'https://example.com/boarding-pass.pdf' });
    const issuer = new FlightIssuer(flights, checkin, { env });
    const issued = await issuer.processAndIssueTicket({ offerId: 'offer-1', passengerDetails: { firstName: 'A', lastName: 'B' }, paymentReference: 'paid-ref', approved: true });
    const checkinWorker = new CheckinWorker({ storedPnrs: new Map() }, checkin, { env });
    const batch = await checkinWorker.runScheduledCheckinBatch();
    const voice = await transcribeVoiceNote({ ...env, AI: { run: async () => { providerCalls++; return { text: 'hello' }; } } }, { url: 'https://api.green-api.com/media/voice.ogg' }, async () => { providerCalls++; throw new Error('must not fetch'); });

    assert.equal(providerCalls, 0);
    for (const result of [search, ticket, registration, directRegistration, webhook, issued, batch]) {
      assert.equal(result.status, 'PREVIEW_SIDE_EFFECT_BLOCKED');
      assert.equal(result.dryRun, true);
    }
    assert.equal(logs.some(line => line.includes('[mrai-preview-dry-run]') && line.includes('"action":"flight.search"')), true);
    assert.equal(logs.some(line => line.includes('[mrai-preview-dry-run]') && line.includes('"action":"flight.issue_ticket"')), true);
    assert.equal(logs.some(line => line.includes('[mrai-preview-dry-run]') && line.includes('"action":"checkin.execute_auto_checkin"')), true);
    assert.equal(logs.some(line => line.includes('[mrai-preview-dry-run]') && line.includes('"action":"checkin.register_passenger"')), true);
    assert.equal(logs.some(line => line.includes('[mrai-preview-dry-run]') && line.includes('"action":"checkin.scheduled_batch"')), true);
    assert.equal(logs.some(line => line.includes('[mrai-preview-dry-run]') && line.includes('"action":"checkin.receive_boarding_pass_webhook"')), true);
    assert.equal(voice.reason, 'PREVIEW_SIDE_EFFECT_BLOCKED');
    assert.equal(voice.dryRun, true);
    assert.equal(logs.some(line => line.includes('[mrai-preview-dry-run]') && line.includes('"action":"voice.download_and_transcribe"')), true);
  } finally {
    console.info = originalInfo;
  }
});
