import test from 'node:test';
import assert from 'node:assert/strict';
import { DuffelFlightEngine } from '../src/commerce/duffelFlight.js';
import { AeronologyAdapter } from '../src/commerce/aeronologyAdapter.js';

test('retired Duffel facade never fabricates flight holds, prices or release receipts', async () => {
  const engine = new DuffelFlightEngine('unused', { aeronologyAdapter: new AeronologyAdapter() });
  const hold = await engine.createHoldOrder({ offerId: 'offer-1' });
  assert.equal(hold.success, false);
  assert.equal(hold.executed, false);
  assert.equal(hold.code, 'FLIGHT_HOLD_NOT_SUPPORTED');
  assert.equal(hold.orderId, undefined);

  const release = await engine.releaseHoldOrder('hold-1');
  assert.equal(release.success, false);
  assert.equal(release.executed, false);
  assert.equal(release.code, 'FLIGHT_HOLD_RELEASE_NOT_SUPPORTED');
});

test('retired Duffel facade requires passenger approval, verified payment and provider receipt', async () => {
  const engine = new DuffelFlightEngine('unused', { aeronologyAdapter: new AeronologyAdapter() });
  const missingApproval = await engine.payAndConfirmOrder({
    orderId: 'offer-1',
    passengerDetails: { firstName: 'Test', lastName: 'Passenger' }
  });
  assert.equal(missingApproval.success, false);
  assert.equal(missingApproval.code, 'APPROVAL_OR_PAYMENT_MISSING');

  const unconfigured = await engine.payAndConfirmOrder({
    orderId: 'offer-1',
    passengerDetails: { firstName: 'Test', lastName: 'Passenger' },
    paymentReference: 'verified-payment-ref',
    approved: true
  });
  assert.equal(unconfigured.success, false);
  assert.equal(unconfigured.code, 'AERONOLOGY_NOT_CONFIGURED');
});

test('travel compatibility facades reuse the injected Aeronology provider instance', () => {
  const sharedAdapter = new AeronologyAdapter();
  const engine = new DuffelFlightEngine('unused', { aeronologyAdapter: sharedAdapter });
  assert.equal(engine.consortium.aeronology, sharedAdapter);
});
