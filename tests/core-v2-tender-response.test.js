import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTenderCoreResponse } from '../src/core/procurement/tenderResponse.js';

test('renders a Core-owned tender intake question without exposing credentials', () => {
  const result = renderTenderCoreResponse({
    outcome: 'TENDER_INFORMATION_REQUIRED',
    task: { pendingQuestion: { text: 'Which province can your business serve?' } }
  });
  assert.match(result, /Which province/);
  assert.match(result, /do not send passwords, OTPs or CSD login details/i);
});

test('renders only source-backed discovery matches and clearly labels coverage', () => {
  const result = renderTenderCoreResponse({
    outcome: 'TENDER_INTAKE_CAPTURED',
    preparedActionRef: {
      kind: 'PUBLIC_TENDER_INTAKE',
      intent: 'PUBLIC_TENDER_DISCOVERY',
      sourceSearch: {
        ok: true,
        checkedAt: '2026-12-23T10:00:00Z',
        results: [{
          title: 'Supply of protective clothing',
          tenderReference: 'TND-123',
          procuringEntity: 'Example Department',
          status: 'active',
          closingAt: '2027-01-20T10:00:00Z',
          officialUrl: 'https://www.etenders.gov.za/notice/123',
          businessMatch: { relevanceScore: 75, scopeMatches: ['protective', 'clothing'], categoryMatches: [], locationEvidence: 'NOT_CONFIRMED_BY_SOURCE' }
        }],
        coverageWarning: 'This feed is not a complete list.'
      }
    }
  });
  assert.match(result, /Supply of protective clothing/);
  assert.match(result, /TND-123/);
  assert.match(result, /Text relevance: 75% \(not an eligibility score\)/);
  assert.match(result, /operating area could not be confirmed/i);
  assert.match(result, /not a complete list/i);
  assert.match(result, /Nothing has been submitted/i);
});

test('does not treat a missing tender reference as proof that no tender exists', () => {
  const result = renderTenderCoreResponse({
    outcome: 'TENDER_REFERENCE_NOT_FOUND_IN_FEED',
    preparedActionRef: {
      kind: 'PUBLIC_TENDER_INTAKE',
      intent: 'PUBLIC_TENDER_STATUS',
      sourceLookup: {
        ok: true,
        found: false,
        coverageWarning: 'The feed is incomplete.'
      }
    }
  });
  assert.match(result, /does not prove the tender does not exist/i);
  assert.match(result, /https:\/\/www\.etenders\.gov\.za\//);
  assert.match(result, /No bid has been prepared or submitted/i);
});

test('renders a source snapshot without presenting it as verified final status', () => {
  const result = renderTenderCoreResponse({
    outcome: 'TENDER_INTAKE_CAPTURED',
    preparedActionRef: {
      kind: 'PUBLIC_TENDER_INTAKE',
      intent: 'PUBLIC_TENDER_STATUS',
      sourceLookup: {
        ok: true,
        found: true,
        tender: {
          title: 'Road maintenance tender',
          tenderReference: 'TND-456',
          status: 'active',
          officialUrl: 'https://www.etenders.gov.za/notice/456'
        },
        coverageWarning: 'Verify with issuer.'
      }
    }
  });
  assert.match(result, /latest record returned by the National Treasury feed/i);
  assert.match(result, /not a verified eligibility decision or official status confirmation/i);
});

test('bid preparation shows only source-published eligibility text and document links', () => {
  const result = renderTenderCoreResponse({
    outcome: 'TENDER_INTAKE_CAPTURED',
    preparedActionRef: {
      kind: 'PUBLIC_TENDER_INTAKE',
      intent: 'PUBLIC_TENDER_BID_PREPARATION',
      sourceLookup: {
        ok: true,
        found: true,
        tender: {
          title: 'Protective clothing supply',
          tenderReference: 'TND-789',
          eligibilityCriteria: 'Supplier must provide relevant certification.',
          submissionMethodDetails: 'Submit through the official portal.',
          documents: [{ title: 'Bid specification', url: 'https://www.etenders.gov.za/specification.pdf' }]
        },
        coverageWarning: 'Verify the official notice.'
      }
    }
  });
  assert.match(result, /Supplier must provide relevant certification/);
  assert.match(result, /Bid specification/);
  assert.match(result, /https:\/\/www\.etenders\.gov\.za\/specification\.pdf/);
  assert.match(result, /Nothing has been submitted/);
  assert.match(result, /official CSD process/i);
  assert.match(result, /never send credentials or OTPs to mrAI/i);
});

test('repeats the persisted question when a tender journey resumes', () => {
  const result = renderTenderCoreResponse({
    outcome: 'TENDER_INTAKE_RESUMED',
    journey: { currentQuestion: { text: 'Which industry category describes your business?' } },
    task: { pendingQuestion: { text: 'Which industry category describes your business?' } }
  });
  assert.match(result, /Which industry category/);
});

test('explains when the official tender source is not configured', () => {
  const result = renderTenderCoreResponse({ outcome: 'TENDER_SOURCE_NOT_CONFIGURED' });
  assert.match(result, /not configured here yet/i);
  assert.match(result, /https:\/\/www\.etenders\.gov\.za\//);
  assert.match(result, /Nothing has been submitted/i);
});

test('explains a temporary source outage without inventing tender results', () => {
  const result = renderTenderCoreResponse({ outcome: 'TENDER_SOURCE_UNAVAILABLE' });
  assert.match(result, /could not reach the official National Treasury tender-data feed/i);
  assert.match(result, /no current tender result or status has been confirmed/i);
});


test('bid readiness response labels every supplier answer unverified', () => {
  const result = renderTenderCoreResponse({
    outcome: 'TENDER_INTAKE_CAPTURED',
    preparedActionRef: {
      kind: 'PUBLIC_TENDER_INTAKE',
      intent: 'PUBLIC_TENDER_BID_PREPARATION',
      supplierReadiness: {
        checks: [
          { key: 'csd_registration', status: 'USER_DECLARED_YES' },
          { key: 'tax_compliance', status: 'USER_DECLARED_NOT_SURE' },
          { key: 'bbbee_evidence', status: 'USER_DECLARED_NO' },
          { key: 'industry_certifications', status: 'NOT_DECLARED' }
        ]
      },
      sourceLookup: {
        ok: true,
        found: true,
        tender: { title: 'Tender', documents: [] },
        coverageWarning: 'Verify the full notice.'
      }
    }
  });
  assert.match(result, /your answers, not independent verification/i);
  assert.match(result, /csd registration: user declared yes/i);
  assert.match(result, /eligibility: not assessed/i);
});


test('bid-pack response exposes review tasks without implying files were uploaded or bid completed', () => {
  const result = renderTenderCoreResponse({
    outcome: 'TENDER_INTAKE_CAPTURED',
    preparedActionRef: {
      kind: 'PUBLIC_TENDER_INTAKE',
      intent: 'PUBLIC_TENDER_BID_PREPARATION',
      bidPack: {
        tasks: [
          { detail: 'Review the complete current notice and every amendment.' },
          { detail: 'Confirm all mandatory documents from the full notice.' }
        ],
        listedDocuments: [{ title: 'Bid specification' }]
      },
      supplierReadiness: { checks: [] },
      sourceLookup: {
        ok: true, found: true,
        tender: { title: 'Protective clothing supply', documents: [] },
        coverageWarning: 'Check the full notice.'
      }
    }
  });
  assert.match(result, /Bid-pack preparation checklist/i);
  assert.match(result, /Review the complete current notice/i);
  assert.match(result, /mandatory status has not been assessed/i);
  assert.match(result, /files have not been uploaded to the mrAI Vault/i);
  assert.match(result, /Nothing has been submitted/i);
});
