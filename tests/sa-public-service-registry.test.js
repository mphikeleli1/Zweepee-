import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSaPublicServiceGuide,
  resolveSaPublicServiceDestination,
  SA_PUBLIC_SERVICE_DESTINATIONS
} from '../src/lib/saPublicServiceRegistry.js';

test('public-service aliases resolve through one canonical guide registry', () => {
  assert.equal(resolveSaPublicServiceDestination('DHA'), 'HOME_AFFAIRS');
  assert.equal(resolveSaPublicServiceDestination('City of Johannesburg'), 'MUNICIPAL');
  assert.equal(resolveSaPublicServiceDestination('student funding'), 'NSFAS');
  assert.equal(resolveSaPublicServiceDestination('public tenders'), 'TENDERS');
  assert.equal(getSaPublicServiceGuide('SASSA').officialUrl, 'https://services.sassa.gov.za/portal/r/sassa/sassa/home');
});

test('unknown authorities and services never resolve to an invented guide', () => {
  assert.equal(resolveSaPublicServiceDestination('Department of Digital Transformation'), null);
  assert.equal(getSaPublicServiceGuide('Department of Digital Transformation'), null);
});

test('canonical public-service destinations always have a source-backed guide', () => {
  assert.ok(SA_PUBLIC_SERVICE_DESTINATIONS.length > 0);
  for (const destination of SA_PUBLIC_SERVICE_DESTINATIONS) {
    assert.ok(getSaPublicServiceGuide(destination), destination);
  }
});
