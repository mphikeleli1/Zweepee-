import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTenderSupplierReadiness } from '../src/core/procurement/tenderReadiness.js';

test('supplier declaration is captured as unverified and never becomes eligibility', () => {
  const result = assessTenderSupplierReadiness({
    declarations: { supplier_csd_status: 'YES', supplier_tax_status: 'NOT_SURE', supplier_bbbee_status: 'YES', supplier_industry_certification_status: 'NO' }
  });
  assert.equal(result.state, 'SUPPLIER_DECLARATIONS_CAPTURED_UNVERIFIED');
  assert.equal(result.checks[0].status, 'USER_DECLARED_YES');
  assert.equal(result.checks[0].provenance, 'USER_DECLARED_UNVERIFIED');
  assert.equal(result.checks[0].verified, false);
  assert.equal(result.checks[1].status, 'USER_DECLARED_NOT_SURE');
  assert.equal(result.checks[2].status, 'USER_DECLARED_YES');
  assert.equal(result.checks[3].status, 'USER_DECLARED_NO');
  assert.equal(result.eligibility, 'NOT_ASSESSED');
  assert.equal(result.bidSubmission, 'NOT_AVAILABLE');
});

test('missing supplier declarations remain explicitly outstanding', () => {
  const result = assessTenderSupplierReadiness();
  assert.equal(result.state, 'SUPPLIER_DECLARATIONS_INCOMPLETE');
  assert.ok(result.checks.every((item) => item.status === 'NOT_DECLARED'));
});

test('source documents become review items, never invented mandatory requirements', () => {
  const result = assessTenderSupplierReadiness({
    declarations: { supplier_csd_status: 'YES', supplier_tax_status: 'YES', supplier_bbbee_status: 'NOT_SURE', supplier_industry_certification_status: 'NO' },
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
