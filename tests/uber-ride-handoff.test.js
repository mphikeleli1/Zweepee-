import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUberRideDeepLink } from '../src/transport/uberDeepLink.js';
import { resolveOrchestrationRoute } from '../src/intentLayer.js';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';

test('Uber deep link sets current pickup and exact shared destination', () => {
  const result = buildUberRideDeepLink({
    latitude: -26.1076,
    longitude: 28.0567,
    address: 'Sandton City, Johannesburg'
  });
  assert.equal(result.ok, true);
  const url = new URL(result.url);
  assert.equal(url.origin, 'https://m.uber.com');
  assert.equal(url.pathname, '/looking');
  assert.equal(url.searchParams.get('pickup'), 'my_location');
  const dropoff = JSON.parse(url.searchParams.get('drop[0]'));
  assert.equal(dropoff.latitude, -26.1076);
  assert.equal(dropoff.longitude, 28.0567);
  assert.equal(dropoff.addressLine1, 'Sandton City, Johannesburg');
});

test('Uber deep link rejects invalid or missing destination coordinates', () => {
  assert.deepEqual(buildUberRideDeepLink({ latitude: 91, longitude: 20, address: 'Invalid' }), {
    ok: false, code: 'INVALID_DESTINATION_COORDINATES'
  });
  assert.deepEqual(buildUberRideDeepLink({ latitude: -26, longitude: 28 }), {
    ok: false, code: 'DESTINATION_LABEL_REQUIRED'
  });
});

test('Uber ride booking intent resolves only to the explicit handoff route', () => {
  const route = resolveOrchestrationRoute('UBER_RIDE_BOOKING', 'Book Uber to Sandton');
  assert.equal(route.dispatch, 'UBER_RIDE_HANDOFF');
  assert.equal(route.handler, 'UBER_RIDE_HANDOFF');
  assert.equal(route.availability, 'CONNECTED');
});

test('pending Uber handoff is included in durable WhatsApp journey state', async () => {
  let savedState = null;
  const db = {
    prepare() {
      return {
        bind(phone, stateJson) {
          return {
            async run() {
              savedState = { phone, state: JSON.parse(stateJson) };
              return { success: true };
            }
          };
        }
      };
    }
  };
  const engine = new EmploymentJourneyEngine(db);
  const pendingUberRide = {
    status: 'AWAITING_DESTINATION_PIN',
    destinationLabel: 'Sandton City',
    requestedAt: 123456789
  };
  const result = await engine.saveUniversalJourneyState('27820000000', { pendingUberRide });
  assert.equal(result.success, true);
  assert.deepEqual(savedState.state.pendingUberRide, pendingUberRide);
});
