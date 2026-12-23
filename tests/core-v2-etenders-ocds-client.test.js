import test from 'node:test';
import assert from 'node:assert/strict';
import { createEtendersOcdsClient } from '../src/core/procurement/etendersOcdsClient.js';

const NOW = Date.parse('2026-12-23T10:00:00.000Z');
const release = (overrides = {}) => ({
  ocid: 'ocds-9t57fa-12345',
  id: 'release-1',
  date: '2026-12-20T09:00:00Z',
  buyer: { name: 'Example Provincial Department' },
  tender: {
    id: 'TND-12345',
    title: 'Supply and delivery of protective work clothing',
    description: 'Supply of protective clothing to Gauteng provincial facilities',
    status: 'active',
    mainProcurementCategory: 'goods',
    tenderPeriod: { endDate: '2027-01-20T10:00:00Z' },
    documents: [{ title: 'Tender notice', url: 'https://www.etenders.gov.za/notice/12345' }],
    ...overrides
  }
});

test('queries the official read-only OCDS endpoint and maps source-backed tender fields', async () => {
  let requested;
  const client = createEtendersOcdsClient({
    now: () => NOW,
    fetchImpl: async (url, options) => {
      requested = { url: new URL(url), options };
      return { ok: true, status: 200, json: async () => ({
        publishedDate: '2026-12-23T08:00:00Z',
        releases: [release()],
        links: { next: null }
      }) };
    }
  });
  const result = await client.search({
    workScope: 'protective clothing',
    industryCategory: 'workwear',
    operatingLocation: 'Gauteng',
    limit: 10
  });
  assert.equal(requested.url.origin, 'https://ocds-api.etenders.gov.za');
  assert.equal(requested.url.pathname, '/api/OCDSReleases');
  assert.equal(requested.options.method, 'GET');
  assert.equal(result.ok, true);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].tenderReference, 'TND-12345');
  assert.equal(result.results[0].procuringEntity, 'Example Provincial Department');
  assert.equal(result.results[0].matchEvidence.operatingLocation, 'TEXT_MATCH_IN_NOTICE');
  assert.equal(result.results[0].businessMatch.locationEvidence, 'EXPLICIT_NOTICE_TEXT_MATCH');
  assert.equal(result.results[0].businessMatch.relevanceScore, 100);
  assert.equal(result.results[0].officialUrl, 'https://www.etenders.gov.za/notice/12345');
  assert.equal(result.sideEffects, false);
  assert.match(result.coverageWarning, /not a complete list/i);
});

test('does not return expired or unrelated tender notices', async () => {
  const client = createEtendersOcdsClient({
    now: () => NOW,
    fetchImpl: async () => ({ ok: true, json: async () => ({
      releases: [
        release(),
        release({ id: 'old', title: 'Protective clothing supply', tenderPeriod: { endDate: '2026-01-01T00:00:00Z' } }),
        release({ id: 'other', title: 'Road construction services', description: 'Bridge repairs', tenderPeriod: { endDate: '2027-01-01T00:00:00Z' } })
      ],
      links: { next: null }
    }) })
  });
  const result = await client.search({ workScope: 'protective clothing' });
  assert.equal(result.ok, true);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].releaseId, 'release-1');
});

test('fails closed on malformed source payload and empty search terms', async () => {
  const malformed = createEtendersOcdsClient({
    now: () => NOW,
    fetchImpl: async () => ({ ok: true, json: async () => ({ results: [] }) })
  });
  assert.equal((await malformed.search({ workScope: 'construction' })).code, 'ETENDERS_INVALID_RELEASE_PACKAGE');
  assert.equal((await malformed.search({ workScope: '' })).code, 'TENDER_SEARCH_TERMS_REQUIRED');
});

test('does not discard a notice when the official OCDS schema does not state its delivery area', async () => {
  const client = createEtendersOcdsClient({
    now: () => NOW,
    fetchImpl: async () => ({ ok: true, json: async () => ({
      releases: [release({ description: 'Supply of protective clothing to provincial facilities' })],
      links: { next: null }
    }) })
  });
  const result = await client.search({ workScope: 'protective clothing', operatingLocation: 'Johannesburg' });
  assert.equal(result.ok, true);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].matchEvidence.operatingLocation, 'NOT_STATED_BY_SOURCE');
  assert.equal(result.results[0].businessMatch.locationEvidence, 'NOT_CONFIRMED_BY_SOURCE');
});

test('ranks notices matching more of the requested scope terms ahead of weaker matches', async () => {
  const strong = release();
  strong.ocid = 'ocds-9t57fa-strong';
  strong.tender.id = 'TND-STRONG';
  const weak = release({ title: 'Protective equipment', description: 'Protective equipment supply' });
  weak.ocid = 'ocds-9t57fa-weak';
  weak.tender.id = 'TND-WEAK';
  const client = createEtendersOcdsClient({
    now: () => NOW,
    fetchImpl: async () => ({ ok: true, json: async () => ({
      releases: [weak, strong], links: { next: null }
    }) })
  });
  const result = await client.search({ workScope: 'protective clothing' });
  assert.equal(result.ok, true);
  assert.equal(result.results[0].tenderReference, 'TND-STRONG');
  assert.equal(result.results[0].matchEvidence.termMatches.length, 2);
});
