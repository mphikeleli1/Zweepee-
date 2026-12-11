import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUberPassengerRideLink, geocodePassengerDestination, parsePassengerRideRequest } from '../src/transport/passengerRide.js';

test('Uber passenger link uses documented universal URL and explicit current pickup', () => {
  const result = buildUberPassengerRideLink({
    clientId: 'test-client',
    destination: { latitude: -26.1076, longitude: 28.0567, label: 'Sandton City', address: 'Sandton City, Johannesburg' }
  });
  assert.equal(result.ok, true);
  const url = new URL(result.url);
  assert.equal(url.origin + url.pathname, 'https://m.uber.com/looking');
  assert.equal(url.searchParams.get('client_id'), 'test-client');
  assert.equal(url.searchParams.get('pickup'), 'my_location');
  const drop = JSON.parse(url.searchParams.get('drop[0]'));
  assert.equal(drop.latitude, -26.1076);
  assert.equal(drop.longitude, 28.0567);
  assert.equal(drop.addressLine1, 'Sandton City');
});

test('Uber passenger link validates configuration and coordinates', () => {
  assert.equal(buildUberPassengerRideLink({ destination: { latitude: -26, longitude: 28 } }).code, 'UBER_NOT_CONFIGURED');
  assert.equal(buildUberPassengerRideLink({ clientId: 'x', destination: { latitude: 999, longitude: 28 } }).code, 'INVALID_DESTINATION_COORDINATES');
  assert.equal(buildUberPassengerRideLink({ clientId: 'x', destination: { latitude: -26, longitude: 28 }, pickup: { latitude: 91, longitude: 28 } }).code, 'INVALID_PICKUP_COORDINATES');
});

test('Passenger destination geocoding fails closed without a configured key', async () => {
  assert.equal((await geocodePassengerDestination('Sandton City', '')).code, 'GEOCODING_NOT_CONFIGURED');
});

test('Passenger destination geocoding accepts only verified South African coordinates', async () => {
  const fakeFetch = async (url) => {
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.get('components'), 'country:ZA');
    return { ok: true, json: async () => ({ status: 'OK', results: [{ formatted_address: 'Sandton City, Sandton, South Africa', geometry: { location: { lat: -26.1076, lng: 28.0567 } } }] }) };
  };
  const result = await geocodePassengerDestination('Sandton City', 'test-key', fakeFetch);
  assert.equal(result.ok, true);
  assert.equal(result.location.latitude, -26.1076);
  assert.equal(result.location.longitude, 28.0567);
  assert.equal(result.location.address, 'Sandton City, Sandton, South Africa');
});

test('Passenger ride request parser extracts only explicit provider and destination', () => {
  assert.deepEqual(parsePassengerRideRequest('Book my Uber to Sandton City'), { provider: 'uber', destination: 'Sandton City' });
  assert.deepEqual(parsePassengerRideRequest('Please get me a Bolt ride to the doctor'), { provider: 'bolt', destination: 'the doctor' });
  assert.deepEqual(parsePassengerRideRequest('Book inDrive to OR Tambo'), { provider: 'indrive', destination: 'OR Tambo' });
  assert.equal(parsePassengerRideRequest('Take me home'), null);
  assert.equal(parsePassengerRideRequest('Book me a ride'), null);
});
