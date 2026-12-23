/**
 * Conservative supplier readiness and bid-pack checklist assessment.
 * This is preparation metadata only: user declarations are never verification,
 * and source-listed documents are never silently promoted to mandatory criteria.
 */
const clean = (value, max = 300) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

export function assessTenderSupplierReadiness({ declaration = '', sourceDocuments = [] } = {}) {
  const declared = clean(declaration, 1800);
  const documents = Array.isArray(sourceDocuments) ? sourceDocuments.slice(0, 20) : [];
  const sourceDocumentChecklist = documents.map((item, index) => ({
    itemId: 'source-document-' + (index + 1),
    title: clean(item?.title, 180) || 'Untitled source document',
    url: clean(item?.url, 500) || null,
    status: 'SOURCE_LISTED_REVIEW_REQUIRED',
    mandatory: 'NOT_ASSESSED'
  }));
  return Object.freeze({
    state: declared ? 'USER_DECLARATION_CAPTURED_UNVERIFIED' : 'SUPPLIER_DECLARATION_REQUIRED',
    declaration: declared ? {
      value: declared,
      provenance: 'USER_DECLARED_UNVERIFIED',
      verified: false
    } : null,
    checks: Object.freeze([
      { key: 'csd_registration', status: 'NOT_VERIFIED' },
      { key: 'tax_compliance', status: 'NOT_VERIFIED' },
      { key: 'bbbee_evidence', status: 'NOT_VERIFIED' },
      { key: 'industry_certifications', status: 'NOT_VERIFIED' }
    ]),
    sourceDocumentChecklist: Object.freeze(sourceDocumentChecklist),
    tenderRequirements: 'FULL_NOTICE_AND_AMENDMENTS_REVIEW_REQUIRED',
    eligibility: 'NOT_ASSESSED',
    bidSubmission: 'NOT_AVAILABLE'
  });
}
