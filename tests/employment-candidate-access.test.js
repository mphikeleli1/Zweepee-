import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedAssistedScopes, captureAssistedCandidateProfile, getCandidateIdentityProfile, updateCandidateIdentityProfile, createCandidateIdentity, createAssistedAccessSession, verifyAssistedAccessSession, endAssistedAccessSession, createAssistedAccessGrant, verifyAssistedAccessGrant,
  revokeAssistedAccessGrant, issueCandidateRecoveryCredential,
  registerCandidateCvDraft, approveCandidateCvDraft, rejectCandidateCvDraft, createCvPrintGrant, consumeCvPrintGrant
} from '../src/employment/candidateAccess.js';

function fakeDb() {
  const grants = new Map(), credentials = new Map(), printGrants = new Map(), identities = new Map(), sessions = new Map(), events = new Map(), documents = new Map();
  return {
    grants, credentials, printGrants, identities, sessions, events, documents,
    prepare(sql) {
      return { bind(...v) {
        return {
          first: async () => {
            if (sql.includes('FROM employment_candidate_identities')) { const x=identities.get(v[0]); return x ? {...x} : v[0] === 'identity_test' ? {identity_id:v[0],full_name:'Test Candidate',profile_json:'{}',status:'ACTIVE'} : null; }
            if (sql.includes('FROM employment_assisted_sessions')) return sessions.get(v[0]) || null;
            if (sql.includes('FROM employment_assisted_access_grants')) return grants.get(v[0]) || null;
            if (sql.includes('FROM employment_candidate_cv_documents')) { const x=documents.get(v[1]); return x && x.identity_id===v[0] && (!sql.includes("status='APPROVED'") || x.status==='APPROVED') ? {...x} : null; }
            if (sql.includes('FROM employment_candidate_recovery_credentials')) {
              return [...credentials.values()].find(x => x.identity_id === v[0] && x.secret_hash === v[1] && !x.revoked_at) || null;
            }
            if (sql.includes('FROM employment_cv_print_grants')) {
              const g = [...printGrants.values()].find(x => x.token_hash === v[0] && x.secret_hash === v[1] && !x.consumed_at && !x.revoked_at && x.expires_at > v[2] && documents.get(x.document_id)?.status === 'APPROVED');
              return g || null;
            }
            return null;
          },
          run: async () => {
            if (sql.includes('INSERT INTO employment_candidate_access_events')) {
              events.set(v[0], {event_id:v[0],identity_id:v[1],actor_type:v[2],event_type:v[3],grant_id:v[4],session_id:v[5],occurred_at:v[6],metadata_json:v[7]});
            } else if (sql.includes('INSERT INTO employment_candidate_identities')) {
              identities.set(v[0], {identity_id:v[0],full_name:v[1],profile_json:v[2],status:'ACTIVE',created_at:v[3],updated_at:v[4]});
            } else if (sql.includes('UPDATE employment_candidate_identities')) {
              const x=identities.get(v[3]); if(x){x.full_name=v[0];x.profile_json=v[1];x.updated_at=v[2];}
            } else if (sql.includes('INSERT INTO employment_assisted_sessions')) {
              sessions.set(v[0], {session_id:v[0],grant_id:v[1],identity_id:v[2],helper_contact_hash:v[3],started_at:v[4],expires_at:v[5],status:'ACTIVE'});
            } else if (sql.includes("SET status='ENDED'")) {
              if (sql.includes('WHERE helper_contact_hash=?')) {
                for (const x of sessions.values()) if(x.helper_contact_hash===v[1]&&x.status==='ACTIVE'){x.status='ENDED';x.ended_at=v[0];}
              } else {
                const x=sessions.get(v[1]); if(x&&x.status==='ACTIVE'){x.status='ENDED';x.ended_at=v[0];return {meta:{changes:1}};} return {meta:{changes:0}};
              }
            } else if (sql.includes('INSERT INTO employment_assisted_access_grants')) {
              grants.set(v[0], { grant_id:v[0], identity_id:v[1], helper_contact_hash:v[2], scopes_json:v[3], consent_text:v[4], granted_at:v[5], expires_at:v[6], status:'ACTIVE' });
            } else if (sql.includes('INSERT INTO employment_candidate_cv_documents')) {
              documents.set(v[0], {document_id:v[0],identity_id:v[1],document_object_key:v[2],document_version:v[3],status:'PENDING_REVIEW',created_at:v[4]});
            } else if (sql.includes('UPDATE employment_candidate_cv_documents') && sql.includes('CASE WHEN document_id=?')) {
              const target=documents.get(v[0]); if(!target || target.identity_id!==v[3] || target.status!=='PENDING_REVIEW') return {meta:{changes:0}};
              let changes=0; for(const x of documents.values()) if(x.identity_id===v[3] && x.status==='APPROVED'){x.status='SUPERSEDED';changes++;}
              target.status='APPROVED';target.approved_at=v[2];changes++;return {meta:{changes}};
            } else if (sql.includes("SET status='REJECTED'")) {
              const x=documents.get(v[2]); if(x&&x.identity_id===v[1]&&x.status==='PENDING_REVIEW'){x.status='REJECTED';x.rejected_at=v[0];return {meta:{changes:1}};} return {meta:{changes:0}};
            } else if (sql.includes('INSERT INTO employment_candidate_recovery_credentials')) {
              credentials.set(v[0], { credential_id:v[0], identity_id:v[1], secret_hash:v[2], issued_at:v[3], revoked_at:null });
            } else if (sql.includes('INSERT INTO employment_cv_print_grants')) {
              const credential=[...credentials.values()].find(x=>x.credential_id===v[6]&&!x.revoked_at);
              printGrants.set(v[0], { print_grant_id:v[0], identity_id:v[1], document_id:v[2], document_object_key:v[3], document_version:v[4], token_hash:v[5], recovery_credential_id:v[6], created_at:v[7], expires_at:v[8], secret_hash:credential.secret_hash });
            } else if (sql.includes("SET status='REVOKED'")) {
              const g=grants.get(v[1]); if(g&&g.identity_id===v[2]&&g.status==='ACTIVE'){g.status='REVOKED';g.revoked_at=v[0];return {meta:{changes:1}};}
              return {meta:{changes:0}};
            } else if (sql.includes("SET consumed_at=?")) {
              const g=printGrants.get(v[1]); if(g&&!g.consumed_at&&g.expires_at>v[2]){g.consumed_at=v[0];return {meta:{changes:1}};}
              return {meta:{changes:0}};
            }
            return {meta:{changes:1}};
          }
        };
      }};
    }
  };
}

test('helper grants require candidate confirmation and only permit bounded scopes', async () => {
  const db=fakeDb();
  const denied=await createAssistedAccessGrant({db,identityId:'identity_test',helperPhone:'27820000000',scopes:['CAPTURE_DICTATED_INFORMATION'],consentText:'Candidate explicitly grants this limited access.'});
  assert.equal(denied.status,'CANDIDATE_CONSENT_REQUIRED');
  const grant=await createAssistedAccessGrant({db,identityId:'identity_test',helperPhone:'27820000000',scopes:['CAPTURE_DICTATED_INFORMATION'],candidateConfirmed:true,consentText:'Candidate explicitly grants this limited access.'});
  assert.equal(grant.success,true);
  assert.equal((await verifyAssistedAccessGrant({db,grantId:grant.grantId,helperPhone:'27820000000',requiredScope:'CAPTURE_DICTATED_INFORMATION'})).success,true);
  assert.equal((await verifyAssistedAccessGrant({db,grantId:grant.grantId,helperPhone:'27820000000',requiredScope:'APPROVE_CV'})).status,'INVALID_ASSISTED_SCOPE');
  assert.equal((await verifyAssistedAccessGrant({db,grantId:grant.grantId,helperPhone:'27820000001',requiredScope:'CAPTURE_DICTATED_INFORMATION'})).status,'ACCESS_DENIED');
  assert.ok(allowedAssistedScopes().length);
});

test('candidate can revoke a helper grant and helper loses access', async () => {
  const db=fakeDb();
  const grant=await createAssistedAccessGrant({db,identityId:'identity_test',helperPhone:'27820000000',scopes:['ASSIST_PRINTING'],candidateConfirmed:true,consentText:'Candidate grants printing assistance only.'});
  assert.equal((await revokeAssistedAccessGrant({db,grantId:grant.grantId,identityId:'identity_test'})).status,'CANDIDATE_CONFIRMATION_REQUIRED');
  assert.equal((await revokeAssistedAccessGrant({db,grantId:grant.grantId,identityId:'identity_test',candidateConfirmed:true})).success,true);
  assert.equal((await verifyAssistedAccessGrant({db,grantId:grant.grantId,helperPhone:'27820000000',requiredScope:'ASSIST_PRINTING'})).status,'ACCESS_DENIED');
});

test('print retrieval requires recovery credential and token and is single-use', async () => {
  const db=fakeDb();
  const recovery=await issueCandidateRecoveryCredential({db,identityId:'identity_test',candidateConfirmed:true});
  assert.equal(recovery.success,true);
  const draft=await registerCandidateCvDraft({db,identityId:'identity_test',documentObjectKey:'candidate-cv/identity_test/v3.pdf',documentVersion:'v3'});
  assert.equal((await createCvPrintGrant({db,identityId:'identity_test',documentId:draft.documentId,recoverySecret:recovery.recoverySecret,candidateConfirmed:true})).status,'CV_NOT_APPROVED');
  const approved=await approveCandidateCvDraft({db,identityId:'identity_test',documentId:draft.documentId,candidateConfirmed:true});
  assert.equal(approved.success,true);
  const grant=await createCvPrintGrant({db,identityId:'identity_test',documentId:draft.documentId,recoverySecret:recovery.recoverySecret,candidateConfirmed:true});
  assert.equal(grant.success,true);
  assert.equal((await consumeCvPrintGrant({db,retrievalToken:grant.retrievalToken,recoverySecret:'wrong'})).status,'PRINT_ACCESS_DENIED');
  const used=await consumeCvPrintGrant({db,retrievalToken:grant.retrievalToken,recoverySecret:recovery.recoverySecret});
  assert.equal(used.success,true);
  assert.equal(used.documentObjectKey,'candidate-cv/identity_test/v3.pdf');
  assert.equal((await consumeCvPrintGrant({db,retrievalToken:grant.retrievalToken,recoverySecret:recovery.recoverySecret})).success,false);
});

test('expired print grants are rejected', async () => {
  const db=fakeDb();
  const recovery=await issueCandidateRecoveryCredential({db,identityId:'identity_test',candidateConfirmed:true,now:1000});
  const draft=await registerCandidateCvDraft({db,identityId:'identity_test',documentObjectKey:'candidate-cv/identity_test/v1.pdf',documentVersion:'v1',now:1000});
  await approveCandidateCvDraft({db,identityId:'identity_test',documentId:draft.documentId,candidateConfirmed:true,now:1000});
  const grant=await createCvPrintGrant({db,identityId:'identity_test',documentId:draft.documentId,recoverySecret:recovery.recoverySecret,candidateConfirmed:true,now:1000,ttlMs:30000});
  assert.equal((await consumeCvPrintGrant({db,retrievalToken:grant.retrievalToken,recoverySecret:recovery.recoverySecret,now:40000})).status,'PRINT_ACCESS_DENIED');
});

test('candidate identity can be created without a phone or email', async () => {
  const db=fakeDb();
  const result=await createCandidateIdentity({db,fullName:'Candidate Without a Phone',profile:{targetRole:'General worker'}});
  assert.equal(result.success,true);
  assert.match(result.identityId,/^identity_/);
  assert.equal(db.identities.get(result.identityId).full_name,'Candidate Without a Phone');
});

test('assisted sessions are bound to helper and candidate and expire or end', async () => {
  const db=fakeDb();
  const grant=await createAssistedAccessGrant({db,identityId:'identity_test',helperPhone:'27820000000',scopes:['CAPTURE_DICTATED_INFORMATION'],candidateConfirmed:true,consentText:'Candidate grants limited capture assistance.'});
  const session=await createAssistedAccessSession({db,grantId:grant.grantId,helperPhone:'27820000000'});
  assert.equal(session.success,true);
  assert.equal((await verifyAssistedAccessSession({db,sessionId:session.sessionId,helperPhone:'27820000000'})).success,true);
  assert.equal((await verifyAssistedAccessSession({db,sessionId:session.sessionId,helperPhone:'27820000001'})).status,'SESSION_NOT_ACTIVE');
  assert.equal((await endAssistedAccessSession({db,sessionId:session.sessionId,helperPhone:'27820000000'})).status,'CANDIDATE_CONFIRMATION_REQUIRED');
  assert.equal((await endAssistedAccessSession({db,sessionId:session.sessionId,helperPhone:'27820000000',candidateConfirmed:true})).success,true);
  assert.equal((await verifyAssistedAccessSession({db,sessionId:session.sessionId,helperPhone:'27820000000'})).status,'SESSION_NOT_ACTIVE');
});

test('candidate profile can be saved and retrieved without any phone contact', async () => {
  const db=fakeDb();
  const created=await createCandidateIdentity({db,fullName:'Nomsa Candidate'});
  const saved=await updateCandidateIdentityProfile({db,identityId:created.identityId,profilePatch:{
    targetRole:'Community Health Worker',locationAndTransport:'Soweto',experienceAndSkills:'Community outreach and record keeping'
  }});
  assert.equal(saved.success,true);
  const loaded=await getCandidateIdentityProfile({db,identityId:created.identityId});
  assert.equal(loaded.profile.targetRole,'Community Health Worker');
  assert.equal(loaded.profile.locationAndTransport,'Soweto');
  assert.equal(loaded.fullName,'Nomsa Candidate');
});

test('candidate profile updates cannot change consent, CV approval or recovery secrets', async () => {
  const db=fakeDb();
  const created=await createCandidateIdentity({db,fullName:'Protected Candidate'});
  const saved=await updateCandidateIdentityProfile({db,identityId:created.identityId,profilePatch:{
    targetRole:'Driver',applicationMandate:true,cvApproval:'APPROVED',recoverySecret:'do-not-save',experienceAndSkills:'Code 10 driving'
  }});
  assert.equal(saved.success,true);
  assert.equal(saved.profile.applicationMandate,undefined);
  assert.equal(saved.profile.cvApproval,undefined);
  assert.equal(saved.profile.recoverySecret,undefined);
  assert.equal(saved.profile.targetRole,'Driver');
});

test('assisted helper can capture candidate-dictated profile facts but cannot set approval or consent', async () => {
  const db=fakeDb();
  const created=await createCandidateIdentity({db,fullName:'Shared Phone Candidate'});
  const grant=await createAssistedAccessGrant({db,identityId:created.identityId,helperPhone:'27820000000',
    scopes:['CAPTURE_DICTATED_INFORMATION'],candidateConfirmed:true,
    consentText:'Candidate explicitly permits this helper to capture dictated CV information.'});
  const session=await createAssistedAccessSession({db,grantId:grant.grantId,helperPhone:'27820000000'});
  const captured=await captureAssistedCandidateProfile({db,sessionId:session.sessionId,helperPhone:'27820000000',
    profilePatch:{targetRole:'Warehouse Supervisor',experience:{summary:'Stock control',cvApproval:'APPROVED'},applicationMandate:true}});
  assert.equal(captured.success,true);
  assert.equal(captured.profile.targetRole,'Warehouse Supervisor');
  assert.equal(captured.profile.experience.cvApproval,undefined);
  assert.equal(captured.profile.applicationMandate,undefined);
  assert.ok([...db.events.values()].some(x=>x.event_type==='ASSISTED_PROFILE_CAPTURED'));
});

test('assisted profile capture fails after the helper session is ended or expired', async () => {
  const db=fakeDb();
  const created=await createCandidateIdentity({db,fullName:'Session Candidate'});
  const grant=await createAssistedAccessGrant({db,identityId:created.identityId,helperPhone:'27820000000',
    scopes:['CAPTURE_DICTATED_INFORMATION'],candidateConfirmed:true,
    consentText:'Candidate explicitly permits this helper to capture dictated CV information.'});
  const session=await createAssistedAccessSession({db,grantId:grant.grantId,helperPhone:'27820000000'});
  await endAssistedAccessSession({db,sessionId:session.sessionId,helperPhone:'27820000000',candidateConfirmed:true});
  const result=await captureAssistedCandidateProfile({db,sessionId:session.sessionId,helperPhone:'27820000000',
    profilePatch:{targetRole:'Driver'}});
  assert.equal(result.status,'ACCESS_DENIED');
});

test('approving a replacement CV supersedes the old version and invalidates its print grant', async () => {
  const db=fakeDb();
  const recovery=await issueCandidateRecoveryCredential({db,identityId:'identity_test',candidateConfirmed:true});
  const first=await registerCandidateCvDraft({db,identityId:'identity_test',documentObjectKey:'candidate-cv/identity_test/v1.pdf',documentVersion:'v1'});
  await approveCandidateCvDraft({db,identityId:'identity_test',documentId:first.documentId,candidateConfirmed:true});
  const oldGrant=await createCvPrintGrant({db,identityId:'identity_test',documentId:first.documentId,recoverySecret:recovery.recoverySecret,candidateConfirmed:true});
  const second=await registerCandidateCvDraft({db,identityId:'identity_test',documentObjectKey:'candidate-cv/identity_test/v2.pdf',documentVersion:'v2'});
  await approveCandidateCvDraft({db,identityId:'identity_test',documentId:second.documentId,candidateConfirmed:true});
  assert.equal(db.documents.get(first.documentId).status,'SUPERSEDED');
  assert.equal((await consumeCvPrintGrant({db,retrievalToken:oldGrant.retrievalToken,recoverySecret:recovery.recoverySecret})).status,'PRINT_ACCESS_DENIED');
});

test('CV draft approval and rejection require explicit candidate confirmation', async () => {
  const db=fakeDb();
  const draft=await registerCandidateCvDraft({db,identityId:'identity_test',documentObjectKey:'candidate-cv/identity_test/draft.pdf',documentVersion:'draft-1'});
  assert.equal((await approveCandidateCvDraft({db,identityId:'identity_test',documentId:draft.documentId})).status,'CANDIDATE_CONFIRMATION_REQUIRED');
  assert.equal((await rejectCandidateCvDraft({db,identityId:'identity_test',documentId:draft.documentId})).status,'CANDIDATE_CONFIRMATION_REQUIRED');
});
