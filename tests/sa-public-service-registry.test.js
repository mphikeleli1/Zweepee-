import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSaPublicServiceGuide,
  getSaPublicServiceExecutionPolicy,
  isSupportedSaPublicServiceAction,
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

test('official portal hosts and filing actions come from the same canonical policy', () => {
  const dha = getSaPublicServiceExecutionPolicy('DHA');
  assert.equal(dha.portal.host, 'myhomeaffairsonline.dha.gov.za');
  assert.equal(dha.submissionAction, 'SUBMIT_APPLICATION');
  assert.equal(dha.directProvider, 'sa-government-direct-home-affairs');

  const nsfas = getSaPublicServiceExecutionPolicy('NSFAS');
  assert.equal(nsfas.portal, undefined);
  assert.equal(nsfas.submissionAction, 'SUBMIT_APPLICATION');

  const municipal = getSaPublicServiceExecutionPolicy('municipal services');
  assert.equal(municipal.portal, undefined);
  assert.equal(municipal.submissionAction, 'SUBMIT_MUNICIPAL_REQUEST');

  assert.equal(getSaPublicServiceExecutionPolicy('unknown department'), null);
});

test('configured applicant portal policy matches its guide official origin', () => {
  for (const destination of SA_PUBLIC_SERVICE_DESTINATIONS) {
    const policy = getSaPublicServiceExecutionPolicy(destination);
    if (!policy?.portal) continue;
    const guide = getSaPublicServiceGuide(destination);
    assert.equal(new URL(guide.officialUrl).origin, new URL(policy.portal.url).origin, destination);
    assert.equal(new URL(guide.officialUrl).hostname, policy.portal.host, destination);
  }
});


test('filing action validation is shared and exact for each canonical destination', () => {
  assert.equal(isSupportedSaPublicServiceAction('SARS', 'SUBMIT_TAX_FILING'), true);
  assert.equal(isSupportedSaPublicServiceAction('tax', 'SUBMIT_TAX_FILING'), true);
  assert.equal(isSupportedSaPublicServiceAction('CIPC', 'SUBMIT_CIPC_FILING'), true);
  assert.equal(isSupportedSaPublicServiceAction('SARS', 'SUBMIT_APPLICATION'), false);
  assert.equal(isSupportedSaPublicServiceAction('unknown department', 'SUBMIT_APPLICATION'), false);
});
