import { assessTenderDeadline } from './tenderDeadline.js';

const text = (value, max = 300) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

function tenderLines(tenders) {
  return tenders.slice(0, 5).map((tender, index) => {
    const parts = [
      (index + 1) + '. *' + text(tender.title, 180) + '*',
      tender.tenderReference ? 'Reference: ' + text(tender.tenderReference, 100) : null,
      tender.procuringEntity ? 'Issued by: ' + text(tender.procuringEntity, 140) : null,
      tender.closingAt ? 'Closing: ' + text(tender.closingAt, 80) +
        ' (' + assessTenderDeadline(tender.closingAt).state.replaceAll('_', ' ').toLowerCase() + ')' :
        'Closing date: not stated in this source record',
      tender.status ? 'Published status: ' + text(tender.status, 60) : null,
      tender.officialUrl ? 'Official notice: ' + text(tender.officialUrl, 500) : null,
      tender.businessMatch
        ? 'Text relevance: ' + String(tender.businessMatch.relevanceScore) + '% (not an eligibility score).'
        : null,
      tender.businessMatch?.scopeMatches?.length
        ? 'Matching work terms: ' + tender.businessMatch.scopeMatches.map((item) => text(item, 50)).join(', ')
        : null,
      tender.businessMatch?.categoryMatches?.length
        ? 'Matching category terms: ' + tender.businessMatch.categoryMatches.map((item) => text(item, 50)).join(', ')
        : null,
      tender.businessMatch?.locationEvidence === 'EXPLICIT_NOTICE_TEXT_MATCH'
        ? 'Your operating area appears in the notice text; confirm the delivery area in the full notice.'
        : tender.businessMatch?.locationEvidence === 'NOT_CONFIRMED_BY_SOURCE'
          ? 'Your operating area could not be confirmed from the source.'
          : null
    ].filter(Boolean);
    return parts.join('\n');
  }).join('\n\n');
}

export function renderTenderCoreResponse(result) {
  if (!result || typeof result !== 'object') return null;
  const outcome = text(result.outcome, 100);
  if (['TENDER_SOURCE_NOT_CONFIGURED', 'TENDER_REFERENCE_SOURCE_NOT_CONFIGURED'].includes(outcome)) {
    return 'The official National Treasury tender-data connection is not configured here yet. No tender search or reference check was completed. You can check the official portal at https://www.etenders.gov.za/. Nothing has been submitted.';
  }
  if (['TENDER_SOURCE_UNAVAILABLE', 'TENDER_REFERENCE_SOURCE_UNAVAILABLE'].includes(outcome)) {
    return 'I could not reach the official National Treasury tender-data feed just now. Your request remains saved in mrAI, but no current tender result or status has been confirmed. Please try again later or check https://www.etenders.gov.za/. Nothing has been submitted.';
  }
  const task = result.task || null;
  const prepared = result.preparedActionRef || task?.preparedActionRef || null;
  const question = result.journey?.currentQuestion?.text || task?.pendingQuestion?.text;
  if (['TENDER_INFORMATION_REQUIRED', 'TENDER_INTAKE_RESUMED'].includes(outcome) && question) {
    return 'I can help with this tender request.\n\n' + text(question, 1000) +
      '\n\nPlease do not send passwords, OTPs or CSD login details here.';
  }
  if (!prepared || prepared.kind !== 'PUBLIC_TENDER_INTAKE') return null;

  if (prepared.intent === 'PUBLIC_TENDER_DISCOVERY') {
    const search = prepared.sourceSearch;
    if (!search || search.ok !== true) return null;
    const results = Array.isArray(search.results) ? search.results : [];
    const heading = results.length
      ? 'I found these notices in the National Treasury eTenders data:'
      : 'I found no matching notices in the portion of the National Treasury feed checked.';
    return [
      heading,
      results.length ? tenderLines(results) : null,
      'Source checked: ' + text(search.checkedAt, 80),
      text(search.coverageWarning, 900),
      'These are discovery matches, not a decision that your business is eligible. Check the full notice and amendments before preparing a bid.',
      'Nothing has been submitted.'
    ].filter(Boolean).join('\n\n').slice(0, 3800);
  }

  const lookup = prepared.sourceLookup;
  if (!lookup || lookup.ok !== true) return null;
  if (lookup.found !== true) {
    return [
      'I could not confirm that tender reference in the National Treasury feed.',
      'That does not prove the tender does not exist. The feed does not contain every procurement process.',
      'Check the reference and current notice on https://www.etenders.gov.za/ or the issuing authority’s official portal.',
      text(lookup.coverageWarning, 900),
      'No bid has been prepared or submitted.'
    ].filter(Boolean).join('\n\n').slice(0, 3000);
  }

  const tender = lookup.tender || {};
  const isStatus = prepared.intent === 'PUBLIC_TENDER_STATUS';
  return [
    isStatus ? 'Here is the tender record returned by the National Treasury feed:' :
      'I found the tender reference in the National Treasury feed. We can use this as the starting point for bid preparation.',
    '*' + text(tender.title, 220) + '*',
    tender.tenderReference ? 'Reference: ' + text(tender.tenderReference, 100) : null,
    tender.procuringEntity ? 'Issued by: ' + text(tender.procuringEntity, 160) : null,
    tender.status ? 'Status shown in this source snapshot: ' + text(tender.status, 80) : 'The source did not state a status.',
    tender.closingAt ? 'Closing date shown: ' + text(tender.closingAt, 80) +
      ' (' + assessTenderDeadline(tender.closingAt).state.replaceAll('_', ' ').toLowerCase() + ')' :
      'The source did not state a closing date.',
    tender.officialUrl ? 'Official notice: ' + text(tender.officialUrl, 500) : 'Official portal: https://www.etenders.gov.za/',
    tender.eligibilityCriteria ? 'Eligibility text published in the source (check the full notice): ' + text(tender.eligibilityCriteria, 700) : null,
    tender.submissionMethodDetails ? 'Submission instructions published in the source: ' + text(tender.submissionMethodDetails, 500) : null,
    prepared.intent === 'PUBLIC_TENDER_BID_PREPARATION'
      ? 'Supplier registration: Check the tender’s current CSD requirements. If your business is not registered, use the official CSD process at https://secure.csd.gov.za/Home/RegistrationProcess. Complete email activation and any OTP directly on CSD; never send credentials or OTPs to mrAI. mrAI has not verified your registration.'
      : null,
    prepared.intent === 'PUBLIC_TENDER_BID_PREPARATION' && prepared.supplierReadiness
      ? 'Supplier readiness (your answers, not independent verification):\n' +
        prepared.supplierReadiness.checks.map((item) => item.key.replaceAll('_', ' ') + ': ' +
          item.status.replaceAll('_', ' ').toLowerCase()).join('\n') +
        '\nEligibility: not assessed. The full tender notice and amendments still need review.'
      : null,
    prepared.intent === 'PUBLIC_TENDER_BID_PREPARATION' && prepared.bidPack
      ? 'Bid-pack preparation checklist (not a completed bid):\\n' +
        prepared.bidPack.tasks.map((item, index) => (index + 1) + '. ' + item.detail).join('\n') +
        (prepared.bidPack.listedDocuments.length
          ? '\nSource-listed documents for review: ' + prepared.bidPack.listedDocuments.length +
            '. Their mandatory status has not been assessed.'
          : '\nNo source-listed documents were returned in this record; obtain the full official notice.') +
        '\nYour files have not been uploaded to the mrAI Vault through this tender journey.'
      : null,
    Array.isArray(tender.documents) && tender.documents.length
      ? 'Documents listed by the source:\n' + tender.documents.slice(0, 5).map((item) =>
          '• ' + text(item.title, 140) + (item.url ? ' — ' + text(item.url, 350) : '')).join('\n')
      : null,
    text(lookup.coverageWarning, 900),
    'Verify the current notice, amendments, requirements and deadline with the issuing authority. This is not a verified eligibility decision or official status confirmation.',
    'Nothing has been submitted.'
  ].filter(Boolean).join('\n\n').slice(0, 3800);
}
