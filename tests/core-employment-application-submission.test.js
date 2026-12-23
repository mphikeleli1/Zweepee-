import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createEmploymentApplicationSubmissionCoordinator } from '../src/core/adapters/employmentApplicationSubmissionCoordinator.js';

function approvedSnapshot() {
  return {
    candidateId:'candidate-1', applicationRef:'MR-APP-1',
    vacancySnapshot:{
      id:'vacancy-1',title:'Operations Manager',company:'Example Ltd',
      location:'Johannesburg',applicationUrl:'https://jobs.example/apply',
      source:'Verified feed',sourceReference:'feed:1'
    },
    vacancyRawJson:'{}',cvObjectKey:'candidate/cv.pdf',cvSha256:'a'.repeat(64),
    candidateProfile:{
      candidateId:'candidate-1',fullName:'Candidate One',email:'candidate@example.com',
      applicationCvDocuments:{
        'MR-APP-1':{objectKey:'candidate/cv.pdf',approved:true,sha256:'a'.repeat(64)}
      }
    }
  };
}

function makeDb({status='QUEUED',candidateMandate=1,consentRevokedAt=null,updatedAt=Date.now(),invalidHash=false,missingSnapshot=false,revokeOnClaim=false,closeVacancyOnClaim=false,closeVacancyBeforeClaim=false}={}) {
  const snapshot=approvedSnapshot();
  const snapshotJson=JSON.stringify(snapshot);
  const row={
    application_id:'application-1',application_ref:'MR-APP-1',candidate_id:'candidate-1',
    vacancy_id:'vacancy-1',status,approval_status:'APPROVED',
    approved_snapshot_json:missingSnapshot?null:snapshotJson,
    approved_snapshot_hash:missingSnapshot?null:(invalidHash?'0'.repeat(64):createHash('sha256').update(snapshotJson).digest('hex')),
    created_at:1,updated_at:updatedAt
  };
  const candidate={
    candidate_id:'candidate-1',full_name:'Candidate One',phone_number:'27820000000',
    profile_json:'{}',application_mandate:candidateMandate,consent_revoked_at:consentRevokedAt,
    updated_at:1
  };
  const vacancy={
    vacancy_id:'vacancy-1',title:'Operations Manager',company_name:'Example Ltd',
    location:'Johannesburg',application_url:'https://jobs.example/apply',
    source_name:'Verified feed',source_reference:'feed:1',source_verified:1,
    status:'ACTIVE',expires_at:null,updated_at:Date.now(),raw_json:'{}'
  };
  const events=[];
  const notifications=[];
  function statement(sql,values=[]) {
    return {
      sql,values,
      bind(...next){return statement(sql,next);},
      async first(){
        if(sql.includes('SELECT c.candidate_id,a.approved_snapshot_hash FROM employment_candidates')) {
          return candidate.application_mandate===1 && !candidate.consent_revoked_at && row.status==='SUBMITTING'
            ? {candidate_id:candidate.candidate_id,approved_snapshot_hash:row.approved_snapshot_hash}:null;
        }
        if(sql.includes('SELECT candidate_id FROM employment_candidates')) {
          return candidate.application_mandate===1 && !candidate.consent_revoked_at
            ? {candidate_id:candidate.candidate_id}:null;
        }
        if(sql.includes('FROM employment_vacancies WHERE vacancy_id')) return vacancy;
        if(sql.includes('SELECT candidate_id,profile_json FROM employment_candidates')) {
          return {candidate_id:candidate.candidate_id,profile_json:candidate.profile_json};
        }
        if(sql.includes('SELECT c.application_mandate,c.consent_revoked_at')) {
          if(row.status!=='QUEUED'||row.approval_status!=='APPROVED')return null;
          return {...candidate,status:vacancy.status,source_verified:vacancy.source_verified,
            expires_at:vacancy.expires_at,source_name:vacancy.source_name,updated_at:vacancy.updated_at};
        }
        return null;
      },
      async all(){
        if(sql.includes("a.status='SUBMITTING'")) {
          const cutoff=values[0];
          return {results:row.status==='SUBMITTING'&&row.updated_at<cutoff?[{...row,title:vacancy.title,company_name:vacancy.company_name}]:[]};
        }
        if(sql.includes("a.status='QUEUED'")) {
          return {results:row.status==='QUEUED'&&row.approval_status==='APPROVED'
            ?[{...row,...candidate,...vacancy}]:[]};
        }
        return {results:[]};
      },
      async run(){
        if(sql.includes("SET status='SUBMISSION_UNCERTAIN'")) {
          const [at,applicationId,oldUpdatedAt]=values;
          const ok=applicationId===row.application_id&&row.status==='SUBMITTING'&&row.updated_at===oldUpdatedAt;
          if(ok){row.status='SUBMISSION_UNCERTAIN';row.updated_at=at;}
          return {meta:{changes:ok?1:0}};
        }
        if(sql.includes("SET status='SUBMITTING'")) {
          const [at,applicationId,validAt,freshAt]=values;
          if(closeVacancyBeforeClaim)vacancy.status='CLOSED';
          const sourceFresh=!['Lever public job board — ','Greenhouse public job board — ']
            .some(prefix=>String(vacancy.source_name||'').startsWith(prefix)) ||
            Number(vacancy.updated_at)>freshAt;
          const ok=applicationId===row.application_id&&row.status==='QUEUED'&&row.approval_status==='APPROVED'&&
            candidate.application_mandate===1&&!candidate.consent_revoked_at&&vacancy.status==='ACTIVE'&&
            vacancy.source_verified===1&&(vacancy.expires_at==null||vacancy.expires_at>validAt)&&sourceFresh;
          if(ok){row.status='SUBMITTING';row.updated_at=at;
            if(revokeOnClaim){candidate.application_mandate=0;candidate.consent_revoked_at=at;}
            if(closeVacancyOnClaim)vacancy.status='CLOSED';
          }
          return {meta:{changes:ok?1:0}};
        }
        if(sql.startsWith('UPDATE employment_applications SET status=?')) {
          const nextStatus=values[0],at=values[1];
          let index=2,approvalStatus=null;
          if(sql.includes('approval_status=?'))approvalStatus=values[index++];
          const extra=[];
          if(sql.includes('submission_channel=?'))extra.push('submission_channel','provider_reference','submitted_at');
          const statusList=sql.match(/status IN \(([^)]*)\)/);
          const fromCount=statusList?statusList[1].split(',').length:1;
          const appIndex=values.length-fromCount-1;
          const applicationId=values[appIndex];
          const from=values.slice(appIndex+1);
          const ok=applicationId===row.application_id&&from.includes(row.status);
          if(ok){
            row.status=nextStatus;row.updated_at=at;
            if(approvalStatus)row.approval_status=approvalStatus;
            for(let i=0;i<extra.length;i++)row[extra[i]]=values[index+i];
          }
          return {meta:{changes:ok?1:0}};
        }
        if(sql.includes('INSERT INTO employment_application_events')) {
          if(sql.includes('SELECT') && values.length===5) {
            const [eventId,detail,at,applicationId,updatedAt]=values;
            const ok=applicationId===row.application_id&&row.status==='SUBMISSION_UNCERTAIN'&&row.updated_at===updatedAt;
            if(ok)events.push({event_id:eventId,event_type:'SUBMISSION_UNCERTAIN',event_detail:detail,occurred_at:at});
            return {meta:{changes:ok?1:0}};
          }
          if(sql.includes('SELECT')) {
            const [eventId,eventType,detail,evidence,at,applicationId,nextStatus,updatedAt]=values;
            const ok=applicationId===row.application_id&&row.status===nextStatus&&row.updated_at===updatedAt;
            if(ok)events.push({event_id:eventId,event_type:eventType,event_detail:detail,evidence_reference:evidence,occurred_at:at});
            return {meta:{changes:ok?1:0}};
          }
          const [eventId,applicationId,eventType,detail,evidence,at]=values;
          events.push({event_id:eventId,application_id:applicationId,event_type:eventType,event_detail:detail,evidence_reference:evidence,occurred_at:at});
          return {meta:{changes:1}};
        }
        if(sql.includes('INSERT INTO employment_candidate_notifications')) {
          if(values.length===6) {
            const [notificationId,message,createdAt,updatedAt,applicationId,statusUpdatedAt]=values;
            const ok=applicationId===row.application_id&&row.status==='SUBMISSION_UNCERTAIN'&&row.updated_at===statusUpdatedAt&&
              candidate.application_mandate===1&&!candidate.consent_revoked_at;
            if(ok)notifications.push({notificationId,type:'APPLICATION_SUBMISSION_UNCERTAIN',message,createdAt,updatedAt});
            return {meta:{changes:ok?1:0}};
          }
          const [notificationId,type,message,createdAt,updatedAt,applicationId,status]=values;
          const ok=applicationId===row.application_id&&row.status===status&&
            candidate.application_mandate===1&&!candidate.consent_revoked_at;
          if(ok)notifications.push({notificationId,type,message,createdAt,updatedAt});
          return {meta:{changes:ok?1:0}};
        }
        if(sql.startsWith('UPDATE employment_candidates SET profile_json')) {
          const [profileJson,at,candidateId]=values;
          if(candidateId!==candidate.candidate_id||candidate.application_mandate!==1||candidate.consent_revoked_at)return {meta:{changes:0}};
          candidate.profile_json=profileJson;candidate.updated_at=at;return {meta:{changes:1}};
        }
        return {meta:{changes:1}};
      }
    };
  }
  return {
    row,candidate,vacancy,events,notifications,
    prepare(sql){return statement(sql);},
    async batch(statements){const results=[];for(const item of statements)results.push(await item.run());return results;}
  };
}

test('Core submits only the exact approved snapshot and records a provider-confirmed receipt',async()=>{
  const db=makeDb();
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(input){
      providerCalls++;
      assert.equal(input.candidate.profile.candidateId,'candidate-1');
      assert.equal(input.vacancy.vacancy_id,'vacancy-1');
      return {success:true,submitted:true,reference:'LEVER-RECEIPT-1',channel:'LEVER',disclosure:{documents:[{name:'candidate-cv.pdf',transferStatus:'CONFIRMED'}]}};
    }}
  });
  const result=await coordinator.dispatch({notifyCandidate:true});
  assert.equal(result.ok,true);
  assert.equal(result.applicationsSubmitted,1);
  assert.equal(providerCalls,1);
  assert.equal(db.row.status,'SUBMITTED');
  assert.equal(db.row.provider_reference,'LEVER-RECEIPT-1');
  assert.equal(db.events.some(item=>item.event_type==='SUBMITTED'),true);
  assert.equal(db.events.some(item=>item.event_type==='CANDIDATE_DATA_SHARED'),true);
  assert.equal(db.notifications.some(item=>item.type==='APPLICATION_SUBMITTED'),true);
});

test('an ambiguous provider outcome is quarantined and is never automatically retried',async()=>{
  const db=makeDb();
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;throw new Error('network timeout after request');}}
  });
  const first=await coordinator.dispatch({notifyCandidate:true});
  const second=await coordinator.dispatch({notifyCandidate:true});
  assert.equal(first.submissionUncertain,1);
  assert.equal(second.applicationsSubmitted,0);
  assert.equal(providerCalls,1);
  assert.equal(db.row.status,'SUBMISSION_UNCERTAIN');
  assert.equal(db.events.filter(item=>item.event_type==='SUBMISSION_UNCERTAIN').length,1);
});

test('stale SUBMITTING rows become uncertain without a second provider handoff',async()=>{
  const db=makeDb({status:'SUBMITTING',updatedAt:Date.now()-10*60*1000});
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;return {success:true,submitted:true,reference:'unexpected'};}}
  });
  const result=await coordinator.dispatch();
  assert.equal(result.staleSubmissionsReconciled,1);
  assert.equal(db.row.status,'SUBMISSION_UNCERTAIN');
  assert.equal(providerCalls,0);
});

test('revoked application consent cancels the queued approval before provider handoff',async()=>{
  const db=makeDb({candidateMandate:0,consentRevokedAt:Date.now()});
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;return {success:true,submitted:true,reference:'unexpected'};}}
  });
  const result=await coordinator.dispatch();
  assert.equal(result.applicationsCancelledAfterClaim,1);
  assert.equal(db.row.status,'CANCELLED');
  assert.equal(db.row.approval_status,'REVOKED');
  assert.equal(providerCalls,0);
});

test('a corrupted approved snapshot is quarantined before provider handoff',async()=>{
  const db=makeDb({invalidHash:true});
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;return {success:true,submitted:true,reference:'unexpected'};}}
  });
  const result=await coordinator.dispatch();
  assert.equal(result.invalidApprovalsQuarantined,1);
  assert.equal(db.row.status,'CANCELLED');
  assert.equal(db.row.approval_status,'INVALID');
  assert.equal(providerCalls,0);
});

test('Core checks the durable ownership fence before any application claim',async()=>{
  const db=makeDb();
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;return {success:true,submitted:true,reference:'unexpected'};}},
    assertWriteOwnership:async()=>{throw new Error('lease lost');}
  });
  await assert.rejects(()=>coordinator.dispatch(),/lease lost/);
  assert.equal(db.row.status,'QUEUED');
  assert.equal(providerCalls,0);
});

test('Core pauses an approved application when the provider requires new candidate answers',async()=>{
  const db=makeDb();
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){return {
      success:false,status:'LEVER_REQUIRED_ANSWERS_MISSING',
      missing:['Why this role?'],
      missingFields:[{kind:'custom',fieldId:'q1',label:'Why this role?',required:true}]
    };}}
  });
  const result=await coordinator.dispatch({notifyCandidate:true});
  assert.equal(result.applicationsAwaitingCandidateAnswers,1);
  assert.equal(db.row.status,'AWAITING_CANDIDATE_ANSWERS');
  const profile=JSON.parse(db.candidate.profile_json);
  assert.equal(profile.leverPendingApplications['application-1'].questions[0].label,'Why this role?');
  assert.equal(db.notifications.some(item=>item.type==='APPLICATION_ANSWERS_REQUIRED'),true);
});

test('Core records an honest external-portal handoff without claiming submission',async()=>{
  const db=makeDb();
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){return {
      success:false,status:'EXTERNAL_APPLICATION_REQUIRED',
      externalUrl:'https://jobs.example/official-apply'
    };}}
  });
  const result=await coordinator.dispatch({notifyCandidate:true});
  assert.equal(result.applicationsAwaitingExternalAction,1);
  assert.equal(db.row.status,'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION');
  assert.equal(db.row.provider_reference,undefined);
  assert.equal(db.events.some(item=>item.event_type==='EXTERNAL_APPLICATION_ACTION_REQUIRED'),true);
  assert.equal(db.notifications.some(item=>item.type==='EXTERNAL_APPLICATION_ACTION_REQUIRED'),true);
});

test('concurrent Core dispatchers cannot claim the same application twice',async()=>{
  const db=makeDb();
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){
      providerCalls++;
      await new Promise(resolve=>setTimeout(resolve,5));
      return {success:true,submitted:true,reference:'ONE-RECEIPT'};
    }}
  });
  const results=await Promise.all([
    coordinator.dispatch({notifyCandidate:true}),
    coordinator.dispatch({notifyCandidate:true})
  ]);
  assert.equal(providerCalls,1);
  assert.equal(db.row.status,'SUBMITTED');
  assert.equal(results.reduce((sum,item)=>sum+(item.applicationsSubmitted||0),0),1);
});

test('a late provider confirmation resolves the same application after stale recovery quarantines it',async()=>{
  const db=makeDb();
  let providerCalls=0;
  let coordinator;
  coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){
      providerCalls++;
      const recovered=await coordinator.reconcileStaleSubmissions({
        staleAfterMs:60*1000,now:Date.now()+10*60*1000
      });
      assert.equal(recovered.reconciled,1);
      return {success:true,submitted:true,reference:'LATE-CONFIRMED-1',channel:'LEVER'};
    }}
  });
  const result=await coordinator.dispatch();
  assert.equal(result.applicationsSubmitted,1);
  assert.equal(providerCalls,1);
  assert.equal(db.row.status,'SUBMITTED');
  assert.equal(db.row.provider_reference,'LATE-CONFIRMED-1');
  assert.equal(db.events.some(item=>item.event_type==='SUBMISSION_UNCERTAIN'),true);
  assert.equal(db.events.some(item=>item.event_type==='SUBMITTED'),true);
});

test('Core rechecks vacancy validity after claim and before provider handoff',async()=>{
  const db=makeDb({closeVacancyOnClaim:true});
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;return {success:true,submitted:true,reference:'must-not-send'};}}
  });
  const result=await coordinator.dispatch();
  assert.equal(result.applicationsExpired,1);
  assert.equal(db.row.status,'EXPIRED');
  assert.equal(providerCalls,0);
});

test('Core rechecks candidate mandate after claim and before provider handoff',async()=>{
  const db=makeDb({revokeOnClaim:true});
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;return {success:true,submitted:true,reference:'must-not-send'};}}
  });
  const result=await coordinator.dispatch();
  assert.equal(result.applicationsCancelledAfterClaim,1);
  assert.equal(db.row.status,'CANCELLED');
  assert.equal(db.row.approval_status,'REVOKED');
  assert.equal(providerCalls,0);
});

test('Core quarantines an approved application with a missing frozen snapshot',async()=>{
  const db=makeDb({missingSnapshot:true});
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;return {success:true,submitted:true,reference:'must-not-send'};}}
  });
  const result=await coordinator.dispatch();
  assert.equal(result.invalidApprovalsQuarantined,1);
  assert.equal(db.row.status,'CANCELLED');
  assert.equal(db.row.approval_status,'INVALID');
  assert.equal(providerCalls,0);
});

test('Core expires a vacancy that becomes invalid before the atomic claim',async()=>{
  const db=makeDb({closeVacancyBeforeClaim:true});
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;return {success:true,submitted:true,reference:'must-not-send'};}}
  });
  const result=await coordinator.dispatch();
  assert.equal(result.applicationsExpired,1);
  assert.equal(db.row.status,'EXPIRED');
  assert.equal(providerCalls,0);
});

test('provider success without a verifiable receipt is uncertain, never confirmed or retried',async()=>{
  const db=makeDb();
  let providerCalls=0;
  const coordinator=createEmploymentApplicationSubmissionCoordinator({
    db,provider:{async submitApplication(){providerCalls++;return {success:true,submitted:true,channel:'LEVER'};}}
  });
  const first=await coordinator.dispatch();
  const second=await coordinator.dispatch();
  assert.equal(first.submissionUncertain,1);
  assert.equal(second.applicationsSubmitted,0);
  assert.equal(db.row.status,'SUBMISSION_UNCERTAIN');
  assert.equal(db.row.provider_reference,undefined);
  assert.equal(providerCalls,1);
});
