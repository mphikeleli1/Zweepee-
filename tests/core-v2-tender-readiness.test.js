import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTenderSupplierReadiness } from '../src/core/procurement/tenderReadiness.js';

test('supplier declaration is captured as unverified and never becomes eligibility', () => {
  const result = assessTenderSupplierReadiness({
    declaration: 'CSD registered; tax pin available; B-BBEE affidavit on file.'
  });
  assert.equal(result.state, 'USER_DECLARATION_CAPTURED_UNVERIFIED');
  assert.equal(result.declaration.provenance, 'USER_DECLARED_UNVERIFIED');
  assert.equal(result.declaration.verified, false);
  assert.ok(result.checks.every((item) => item.status === 'NOT_VERIFIED'));
  assert.equal(result.eligibility, 'NOT_ASSESSED');
  assert.equal(result.bidSubmission, 'NOT_AVAILABLE');
});

test('missing declaration remains explicitly outstanding', () => {
  const result = assessTenderSupplierReadiness();
  assert.equal(result.state, 'SUPPLIER_DECLARATION_REQUIRED');
  assert.equal(result.declaration, null);
});

test('source documents become review items, never invented mandatory requirements', () => {
  const result = assessTenderSupplierReadiness({
    declaration: 'We have our company documents.',
    sourceDocuments: [{ title: 'Invitation to Bid', url: 'https://example.gov.za/itb.pdf' }]
  });
  assert.deepEqual(result.sourceDocumentChecklist, [{
    itemId: 'source-document-1',
    title: 'Invitation to Bid',
    url: 'https://example.gov.za/itb.pdf',
    status: 'SOURCE_LISTED_REVIEW_REQUIRED',
    mandatory: 'NOT_ASSESSED'
  }]);
  assert.equal(result.tenderRequirements, 'FULL_NOTICE_AND_AMENDMENTS_REVIEW_REQUIRED');
});
