import test from 'node:test';
import assert from 'node:assert/strict';
import * as candidateAccess from '../src/employment/candidateAccess.js';
import {
  registerCandidateCvDraft, approveCandidateCvDraft, rejectCandidateCvDraft
} from '../src/employment/candidateAccess.js';

function fakeDb() {
  const documents = new Map();
  const events = [];
  return {
    documents, events,
    prepare(sql) {
      return { bind(...v) {
        return {
          first: async () => {
            if (sql.includes('FROM employment_candidate_identities')) {
              return v[0] === 'identity_test' ? { identity_id: v[0] } : null;
            }
            if (sql.includes('FROM employment_candidate_cv_documents')) {
              const row = documents.get(v[1]);
              return row && row.identity_id === v[0] &&
                (!sql.includes("status='APPROVED'") || row.status === 'APPROVED') ? { ...row } : null;
            }
            return null;
          },
          run: async () => {
            if (sql.includes('INSERT INTO employment_candidate_cv_documents')) {
              documents.set(v[0], {
                document_id: v[0], identity_id: v[1], document_object_key: v[2],
                document_version: v[3], status: 'PENDING_REVIEW', created_at: v[4]
              });
              return { meta: { changes: 1 } };
            }
            if (sql.includes('INSERT INTO employment_candidate_access_events')) {
              events.push({ identity_id: v[1], actor_type: v[2], event_type: v[3] });
              return { meta: { changes: 1 } };
            }
            if (sql.includes('UPDATE employment_candidate_cv_documents') && sql.includes('CASE WHEN document_id=?')) {
              const target = documents.get(v[0]);
              if (!target || target.identity_id !== v[3] || target.status !== 'PENDING_REVIEW') {
                return { meta: { changes: 0 } };
              }
              let changes = 0;
              for (const row of documents.values()) {
                if (row.identity_id === v[3] && row.status === 'APPROVED') {
                  row.status = 'SUPERSEDED';
                  changes++;
                }
              }
              target.status = 'APPROVED';
              target.approved_at = v[2];
              return { meta: { changes: changes + 1 } };
            }
            if (sql.includes("SET status='REJECTED'")) {
              const row = documents.get(v[2]);
              if (row && row.identity_id === v[1] && row.status === 'PENDING_REVIEW') {
                row.status = 'REJECTED';
                row.rejected_at = v[0];
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            }
            return { meta: { changes: 1 } };
          }
        };
      }};
    }
  };
}

test('Phase 1 exposes no assisted, helper, or recovery access operations', () => {
  for (const name of Object.keys(candidateAccess)) {
    assert.doesNotMatch(name, /assisted|helper|recovery|printgrant/i);
  }
});

test('CV draft registration is bound to an existing candidate identity', async () => {
  const db = fakeDb();
  const denied = await registerCandidateCvDraft({
    db, identityId: 'identity_missing',
    documentObjectKey: 'candidate-cv/identity_test/v1.pdf', documentVersion: 'v1'
  });
  assert.equal(denied.status, 'CANDIDATE_NOT_FOUND');

  const created = await registerCandidateCvDraft({
    db, identityId: 'identity_test',
    documentObjectKey: 'candidate-cv/identity_test/v1.pdf', documentVersion: 'v1'
  });
  assert.equal(created.success, true);
  assert.equal(db.documents.get(created.documentId).status, 'PENDING_REVIEW');
});

test('CV approval requires candidate confirmation and supersedes the previous approved CV', async () => {
  const db = fakeDb();
  const first = await registerCandidateCvDraft({
    db, identityId: 'identity_test',
    documentObjectKey: 'candidate-cv/identity_test/v1.pdf', documentVersion: 'v1'
  });
  assert.equal((await approveCandidateCvDraft({
    db, identityId: 'identity_test', documentId: first.documentId
  })).status, 'CANDIDATE_CONFIRMATION_REQUIRED');
  assert.equal((await approveCandidateCvDraft({
    db, identityId: 'identity_test', documentId: first.documentId, candidateConfirmed: true
  })).success, true);

  const second = await registerCandidateCvDraft({
    db, identityId: 'identity_test',
    documentObjectKey: 'candidate-cv/identity_test/v2.pdf', documentVersion: 'v2'
  });
  const approved = await approveCandidateCvDraft({
    db, identityId: 'identity_test', documentId: second.documentId, candidateConfirmed: true
  });
  assert.equal(approved.success, true);
  assert.equal(db.documents.get(first.documentId).status, 'SUPERSEDED');
  assert.equal(db.documents.get(second.documentId).status, 'APPROVED');
});

test('CV rejection requires candidate confirmation and only affects a pending draft', async () => {
  const db = fakeDb();
  const draft = await registerCandidateCvDraft({
    db, identityId: 'identity_test',
    documentObjectKey: 'candidate-cv/identity_test/draft.pdf', documentVersion: 'draft'
  });
  assert.equal((await rejectCandidateCvDraft({
    db, identityId: 'identity_test', documentId: draft.documentId
  })).status, 'CANDIDATE_CONFIRMATION_REQUIRED');
  assert.equal((await rejectCandidateCvDraft({
    db, identityId: 'identity_test', documentId: draft.documentId, candidateConfirmed: true
  })).success, true);
  assert.equal(db.documents.get(draft.documentId).status, 'REJECTED');
});
