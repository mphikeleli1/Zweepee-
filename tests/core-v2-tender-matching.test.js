import test from 'node:test';
import assert from 'node:assert/strict';
import { rankTenderMatches } from '../src/core/procurement/tenderMatching.js';

test('ranks notices by explicit business-scope and category word overlap', () => {
  const results = rankTenderMatches([
    { sourceId: 'a', title: 'Office furniture supply', category: 'goods' },
    { sourceId: 'b', title: 'Protective clothing and workwear supply', category: 'clothing' }
  ], { workScope: 'protective clothing', industryCategory: 'workwear' });
  assert.equal(results[0].sourceId, 'b');
  assert.equal(results[0].businessMatch.relevanceScore, 100);
  assert.equal(results[0].businessMatch.eligibility, 'NOT_ASSESSED');
});

test('never treats location text absence or relevance as eligibility verification', () => {
  const [result] = rankTenderMatches([{
    sourceId: 'a', title: 'Protective clothing supply',
    matchEvidence: { operatingLocation: 'NOT_STATED_BY_SOURCE' }
  }], { workScope: 'protective clothing', operatingLocation: 'Gauteng' });
  assert.equal(result.businessMatch.locationEvidence, 'NOT_CONFIRMED_BY_SOURCE');
  assert.equal(result.businessMatch.compliance, 'NOT_VERIFIED');
  assert.equal(result.businessMatch.decision, 'RELEVANCE_MATCH_REQUIRES_HUMAN_REVIEW');
});

test('empty profiles produce no fabricated relevance and input notices remain immutable', () => {
  const notice = Object.freeze({ sourceId: 'a', title: 'Road maintenance' });
  const [result] = rankTenderMatches([notice], {});
  assert.equal(result.businessMatch.relevanceScore, 0);
  assert.equal(result.businessMatch.decision, 'WEAK_OR_NO_TEXT_MATCH');
  assert.equal(notice.businessMatch, undefined);
});

test('invalid result collections fail closed to an empty list', () => {
  assert.deepEqual(rankTenderMatches(null, {}), []);
});

test('only an explicit notice-text signal is presented as a location text match', () => {
  const [result] = rankTenderMatches([{
    sourceId: 'gauteng',
    title: 'Protective clothing for Gauteng facilities',
    matchEvidence: { operatingLocation: 'TEXT_MATCH_IN_NOTICE' }
  }], { workScope: 'protective clothing', operatingLocation: 'Gauteng' });
  assert.equal(result.businessMatch.locationEvidence, 'EXPLICIT_NOTICE_TEXT_MATCH');
  assert.equal(result.businessMatch.eligibility, 'NOT_ASSESSED');
});
