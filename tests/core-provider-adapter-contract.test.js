import test from 'node:test';
import assert from 'node:assert/strict';
import { hasProviderAdapterContract } from '../src/core/execution/providerAdapterContract.js';

test('shared provider contract validates canonical identity and required operations', () => {
  const payment = {
    providerId: 'PAYSTACK',
    createSession() {},
    lookupSession() {},
    lookupPayment() {}
  };
  assert.equal(hasProviderAdapterContract(payment, ['createSession', 'lookupSession']), true);
  assert.equal(hasProviderAdapterContract(payment, ['createRefund', 'lookupRefund']), false);
  assert.equal(hasProviderAdapterContract({ ...payment, providerId: 'bad provider' }, ['lookupSession']), false);
  assert.equal(hasProviderAdapterContract({ ...payment, providerId: '' }, ['lookupSession']), false);
});

test('shared contract supports typed provider identities without weakening method checks', () => {
  const flight = { provider: 'AERONOLOGY_SA', searchFlights() {}, getFlightStatus() {} };
  assert.equal(hasProviderAdapterContract(flight, ['searchFlights', 'getFlightStatus'], { identityField: 'provider' }), true);
  assert.equal(hasProviderAdapterContract(flight, ['issueTicket'], { identityField: 'provider' }), false);
});

test('provider contract can validate actor-scoped professional tools without inventing provider IDs', () => {
  const provider = { getConnectionStatus() {}, listTools() {}, invoke() {} };
  assert.equal(hasProviderAdapterContract(provider, ['getConnectionStatus', 'listTools', 'invoke'], { requireProviderId: false }), true);
  assert.equal(hasProviderAdapterContract({ ...provider, invoke: null }, ['getConnectionStatus', 'listTools', 'invoke'], { requireProviderId: false }), false);
});
