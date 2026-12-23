import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTenderBidPack } from '../src/core/procurement/tenderBidPack.js';

test('bid pack contains a source-backed review manifest and no eligibility or submission claims', () => {
  const pack = buildTenderBidPack({
    tender: {
      title: 'Supply of protective clothing',
      tenderReference: 'TND-123',
      officialUrl: 'https://www.etenders.gov.za/notice/123',
      eligibilityCriteria: 'Provide valid industry certification.',
      submissionMethodDetails: 'Submit through the official portal.',
      documents: [{ title: 'Bid specification', url: 'https://www.etenders.gov.za/spec.pdf' }]
    },
    answers: { business_name: 'Example Supplies', bid_scope: 'Protective clothing' },
    supplierReadiness: { state: 'SUPPLIER_DECLARATIONS_CAPTURED_UNVERIFIED' }
  });
  assert.equal(pack.state, 'PREPARATION_CHECKLIST_ONLY');
  assert.equal(pack.tenderReference, 'TND-123');
  assert.equal(pack.listedDocuments[0].title, 'Bid specification');
  assert.equal(pack.listedDocuments[0].mandatory, 'NOT_ASSESSED');
  assert.equal(pack.sourceEligibilityText, 'Provide valid industry certification.');
  assert.equal(pack.supplierReadinessState, 'SUPPLIER_DECLARATIONS_CAPTURED_UNVERIFIED');
  assert.equal(pack.rawDocumentsStoredInTask, false);
  assert.equal(pack.eligibility, 'NOT_ASSESSED');
  assert.equal(pack.completeness, 'NOT_ASSESSED');
  assert.equal(pack.submission, 'NOT_SUBMITTED');
});

test('missing notice details stay unknown rather than inventing mandatory documents', () => {
  const pack = buildTenderBidPack({ tender: {}, answers: {} });
  assert.equal(pack.listedDocuments.length, 0);
  assert.equal(pack.sourceEligibilityText, null);
  assert.match(pack.tasks[1].detail, /mandatory documents remain unknown/i);
});
