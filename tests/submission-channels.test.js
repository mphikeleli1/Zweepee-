import test from 'node:test';
import assert from 'node:assert/strict';
import { getSubmissionChannel } from '../src/commerce/saSubmissionChannels.js';

test('Home Affairs exposes only official portals and keeps biometrics caveat', () => {
  const channel = getSubmissionChannel('HOME_AFFAIRS');
  assert.equal(channel.status, 'USER_SESSION_REQUIRED');
  assert.ok(channel.portalUrls.includes('https://myhomeaffairsonline.dha.gov.za/'));
  assert.ok(channel.portalUrls.includes('https://ehome.dha.gov.za/eHomeAffairsV3'));
  assert.match(channel.note, /biometrics/i);
  assert.match(channel.apiStatus, /NO_PUBLIC_SUBMISSION_API_VERIFIED/);
});

test('CIPC filing API is not misrepresented as available', () => {
  const channel = getSubmissionChannel('CIPC');
  assert.equal(channel.apiStatus, 'COMPANIES_API_READ_ONLY_FILING_API_COMING_SOON');
  assert.ok(channel.portalUrls.includes('https://www.bizportal.gov.za/'));
  assert.ok(channel.developerUrl.includes('developer.cipc.co.za'));
  assert.match(channel.note, /Coming Soon/);
});

test('SARS channels are constrained to documented specialist third-party data routes', () => {
  const channel = getSubmissionChannel('SARS');
  assert.equal(channel.apiStatus, 'SPECIALISED_THIRD_PARTY_DATA_CHANNELS_ONLY');
  assert.match(channel.note, /not a general public API/i);
});

test('SASSA and tenders resolve to official portals without claiming live submission', () => {
  assert.equal(getSubmissionChannel('SASSA').status, 'USER_SESSION_REQUIRED');
  assert.equal(getSubmissionChannel('TENDERS').status, 'TENDER_NOTICE_ROUTE_REQUIRED');
  assert.equal(getSubmissionChannel('UNKNOWN'), null);
});
