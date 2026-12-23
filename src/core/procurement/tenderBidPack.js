/**
 * Core-native tender bid-pack preparation plan.
 *
 * This creates a review manifest only. It never copies raw files into task
 * records, treats a source document as mandatory without explicit source
 * wording, or claims that a bid is complete/eligible/submitted.
 */
const clean = (value, max = 1200) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

export function buildTenderBidPack({ tender = {}, answers = {}, supplierReadiness = null } = {}) {
  const sourceDocuments = Array.isArray(tender.documents) ? tender.documents.slice(0, 20) : [];
  const listedDocuments = sourceDocuments.map((item, index) => ({
    documentRef: 'source-doc-' + (index + 1),
    title: clean(item?.title, 180) || 'Untitled source document',
    url: clean(item?.url, 500) || null,
    source: 'OFFICIAL_SOURCE_LISTING',
    mandatory: 'NOT_ASSESSED',
    reviewStatus: 'USER_REVIEW_REQUIRED'
  }));
  const criteria = clean(tender.eligibilityCriteria, 3000);
  const submissionInstructions = clean(tender.submissionMethodDetails, 2000);
  const tasks = [
    {
      key: 'review_full_notice_and_amendments',
      status: 'REQUIRED',
      detail: 'Obtain and review the complete current notice, specifications and every amendment directly with the issuing authority.'
    },
    {
      key: 'confirm_mandatory_documents',
      status: 'REQUIRED',
      detail: criteria
        ? 'Have the source-published eligibility text and full notice checked to identify every mandatory document.'
        : 'The source did not provide eligibility text. Mandatory documents remain unknown until the full notice is reviewed.'
    },
    {
      key: 'verify_supplier_declarations',
      status: 'REQUIRED',
      detail: 'Independently verify supplier registrations, tax status, B-BBEE evidence and relevant certifications where the notice requires them.'
    },
    {
      key: 'human_review_bid_pack',
      status: 'REQUIRED',
      detail: 'Review every selected document for correctness, validity, completeness and consistency before any submission.'
    }
  ];
  return Object.freeze({
    schemaVersion: 1,
    state: 'PREPARATION_CHECKLIST_ONLY',
    tenderReference: clean(tender.tenderReference, 180) || clean(answers.tender_reference, 180) || null,
    tenderTitle: clean(tender.title, 300) || null,
    businessName: clean(answers.business_name, 180) || null,
    intendedBidScope: clean(answers.bid_scope, 500) || null,
    source: 'NATIONAL_TREASURY_ETENDERS_OCDS',
    sourceNoticeUrl: clean(tender.officialUrl, 500) || null,
    sourceEligibilityText: criteria || null,
    sourceSubmissionInstructions: submissionInstructions || null,
    listedDocuments: Object.freeze(listedDocuments),
    tasks: Object.freeze(tasks),
    supplierReadinessState: supplierReadiness?.state || 'NOT_CAPTURED',
    documentStorage: 'USER_VAULT_UPLOAD_NOT_CONNECTED_TO_TENDER_JOURNEY',
    rawDocumentsStoredInTask: false,
    eligibility: 'NOT_ASSESSED',
    completeness: 'NOT_ASSESSED',
    submission: 'NOT_SUBMITTED'
  });
}
