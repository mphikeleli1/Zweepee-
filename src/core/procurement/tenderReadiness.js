/**
 * Conservative supplier readiness and bid-pack checklist assessment.
 * Supplier states are structured user declarations, never verification.
 * Source-listed documents are not silently promoted to mandatory criteria.
 */
const STATES = new Set(['YES', 'NO', 'NOT_SURE']);
const KEYS = Object.freeze([
  ['csd_registration', 'supplier_csd_status'],
  ['tax_compliance', 'supplier_tax_status'],
  ['bbbee_evidence', 'supplier_bbbee_status'],
  ['industry_certifications', 'supplier_industry_certification_status']
]);

export function assessTenderSupplierReadiness({ declarations = {}, sourceDocuments = [] } = {}) {
  const checks = KEYS.map(([key, inputKey]) => {
    const value = STATES.has(declarations?.[inputKey]) ? declarations[inputKey] : null;
    return {
      key,
      status: value ? 'USER_DECLARED_' + value : 'NOT_DECLARED',
      provenance: value ? 'USER_DECLARED_UNVERIFIED' : 'NO_USER_DECLARATION',
      verified: false
    };
  });
  const documents = Array.isArray(sourceDocuments) ? sourceDocuments.slice(0, 20) : [];
  const sourceDocumentChecklist = documents.map((item, index) => ({
    itemId: 'source-document-' + (index + 1),
    title: typeof item?.title === 'string' ? item.title.trim().slice(0, 180) || 'Untitled source document' : 'Untitled source document',
    url: typeof item?.url === 'string' ? item.url.trim().slice(0, 500) || null : null,
    status: 'SOURCE_LISTED_REVIEW_REQUIRED',
    mandatory: 'NOT_ASSESSED'
  }));
  const declaredCount = checks.filter((item) => item.status !== 'NOT_DECLARED').length;
  return Object.freeze({
    state: declaredCount === KEYS.length ? 'SUPPLIER_DECLARATIONS_CAPTURED_UNVERIFIED' : 'SUPPLIER_DECLARATIONS_INCOMPLETE',
    checks: Object.freeze(checks),
    sourceDocumentChecklist: Object.freeze(sourceDocumentChecklist),
    tenderRequirements: 'FULL_NOTICE_AND_AMENDMENTS_REVIEW_REQUIRED',
    eligibility: 'NOT_ASSESSED',
    bidSubmission: 'NOT_AVAILABLE'
  });
}
