import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePassengerRideMessage } from '../src/transport/passengerRideFlow.js';

const geocodeFetch = async () => ({
  ok: true,
  json: async () => ({
    status: 'OK',
    results: [{
      formatted_address: 'Sandton City, Sandton, South Africa',
      geometry: { location: { lat: -26.1076, lng: 28.0567 } }
    }]
  })
});

test('Uber journey requires explicit confirmation before hand-off', async () => {
  const session = {};
  const preview = await handlePassengerRideMessage({
    text: 'Book my Uber to Sandton City',
    session,
    env: { GOOGLE_MAPS_API_KEY: 'test-key', UBER_CLIENT_ID: 'test-client' },
    fetchImpl: geocodeFetch
  });
  assert.equal(preview.action, 'AWAITING_CONFIRMATION');
  assert.ok(session.pendingPassengerRide);
  assert.match(preview.text, /Reply \*YES\*/);
  assert.doesNotMatch(preview.text, /booked successfully/i);

  const handoff = await handlePassengerRideMessage({
    text: 'YES',
    session,
    env: { GOOGLE_MAPS_API_KEY: 'test-key', UBER_CLIENT_ID: 'test-client' }
  });
  assert.equal(handoff.action, 'HANDOFF_READY');
  assert.match(handoff.url, /^https:\/\/m\.uber\.com\/looking\?/);
  assert.equal(session.pendingPassengerRide, undefined);
  assert.match(handoff.text, /not a booking confirmation/i);
});

test('declining a prepared ride clears it without generating a link', async () => {
  const session = { pendingPassengerRide: { provider: 'uber', destination: { latitude: -26, longitude: 28 } } };
  const result = await handlePassengerRideMessage({ text: 'NO', session, env: {} });
  assert.equal(result.action, 'CANCELLED');
  assert.equal(session.pendingPassengerRide, undefined);
});

test('Bolt and inDrive are not given invented hand-off links', async () => {
  for (const text of ['Get me a Bolt ride to the doctor', 'Book inDrive to OR Tambo']) {
    const result = await handlePassengerRideMessage({ text, session: {}, env: {} });
    assert.equal(result.action, 'PROVIDER_UNAVAILABLE');
    assert.doesNotMatch(result.text, /https?:\/\//i);
  }
});

test('Uber request fails safely until destination geocoding is configured', async () => {
  const session = {};
  const result = await handlePassengerRideMessage({
    text: 'Book my Uber to Sandton City',
    session,
    env: {}
  });
  assert.equal(result.action, 'DESTINATION_LOOKUP_FAILED');
  assert.equal(session.pendingPassengerRide, undefined);
});
