import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCandidateCvCorrection } from '../src/core/adapters/employmentTaskAdapter.js';

function makeDb() {
  const state = {
    candidate: {
      candidate_id:'candidate-1',phone_number:'27820000000',full_name:'Candidate',
      target_role:'Pilot',location:'Johannesburg',
      profile_json:JSON.stringify({fullName:'Candidate',experienceAndSkills:'Earlier work'}),
      updated_at:100
    },
    identity: {
      identity_id:'identity-1',legacy_candidate_id:'candidate-1',full_name:'Candidate',
      profile_json:JSON.stringify({fullName:'Candidate',experienceAndSkills:'Earlier work'}),
      updated_at:90
    },
    batches:0
  };
  const db = {
    prepare(sql) {
      const statement = {sql,args:[]};
      statement.bind = (...args) => { statement.args=args; return statement; };
      statement.first = async () => sql.includes('FROM employment_candidates')
        ? structuredClone(state.candidate) : structuredClone(state.identity);
      return statement;
    },
    async batch(statements) {
      state.batches++;
      const results=[];
      for (const statement of statements) {
        if (statement.sql.startsWith('UPDATE employment_candidates')) {
          const [json,name,role,location,updatedAt] = statement.args;
          state.candidate={...state.candidate,profile_json:json,full_name:name,target_role:role,location,updated_at:updatedAt};
          results.push({meta:{changes:1}});
        } else if (statement.sql.startsWith('UPDATE employment_candidate_identities')) {
          const [json,name,updatedAt] = statement.args;
          state.identity={...state.identity,profile_json:json,full_name:name,updated_at:updatedAt};
          results.push({meta:{changes:1}});
        } else {
          results.push({meta:{changes:1}});
        }
      }
      return results;
    }
  };
  return {db,state};
}

test('work-history correction appends candidate facts without discarding existing history',async()=>{
  const {db,state}=makeDb();
  const result=await applyCandidateCvCorrection({
    db,actorId:'27820000000',taskId:'task-correction-1',
    profile:{candidateId:'candidate-1',identityId:'identity-1',profileUpdatedAt:100},
    section:'WORK_EXPERIENCE',change:'Drone pilot at Example Ltd, 2024 to 2026',now:200
  });
  assert.equal(result.ok,true);
  assert.equal(result.profile.experience.length,2);
  assert.equal(result.profile.experience[0].description,'Earlier work');
  assert.equal(result.profile.experience[1].description,'Drone pilot at Example Ltd, 2024 to 2026');
  assert.equal(state.candidate.profile_json,state.identity.profile_json);
});

test('replayed correction task does not append the same history twice',async()=>{
  const {db,state}=makeDb();
  const input={db,actorId:'27820000000',taskId:'task-correction-1',
    profile:{candidateId:'candidate-1',identityId:'identity-1',profileUpdatedAt:100},
    section:'WORK_EXPERIENCE',change:'Drone pilot at Example Ltd',now:200};
  const first=await applyCandidateCvCorrection(input);
  const second=await applyCandidateCvCorrection({...input,profile:first.profile,now:300});
  assert.equal(first.ok,true);
  assert.equal(second.ok,true);
  assert.equal(second.replay,true);
  assert.equal(state.batches,1);
});

test('same correction task cannot be replayed with different content',async()=>{
  const {db}=makeDb();
  const input={db,actorId:'27820000000',taskId:'task-correction-1',
    profile:{candidateId:'candidate-1',identityId:'identity-1',profileUpdatedAt:100},
    section:'WORK_EXPERIENCE',change:'Drone pilot at Example Ltd',now:200};
  const first=await applyCandidateCvCorrection(input);
  const second=await applyCandidateCvCorrection({...input,profile:first.profile,change:'Different employer',now:300});
  assert.equal(first.ok,true);
  assert.equal(second.ok,false);
  assert.equal(second.code,'CANDIDATE_CV_CORRECTION_TASK_CONFLICT');
});

test('contact correction requires a supported exact contact field',async()=>{
  const {db,state}=makeDb();
  const result=await applyCandidateCvCorrection({
    db,actorId:'27820000000',taskId:'task-contact-1',
    profile:{candidateId:'candidate-1',identityId:'identity-1',profileUpdatedAt:100},
    section:'CONTACT_DETAILS',fieldName:'EMAIL',change:'candidate@example.com',now:200
  });
  assert.equal(result.ok,true);
  assert.equal(result.profile.email,'candidate@example.com');
  assert.equal(state.candidate.updated_at,200);
});

test('candidate contact-phone correction is retained in the regenerated profile',async()=>{
  const {db}=makeDb();
  const result=await applyCandidateCvCorrection({
    db,actorId:'27820000000',taskId:'task-contact-phone-1',
    profile:{candidateId:'candidate-1',identityId:'identity-1',profileUpdatedAt:100},
    section:'CONTACT_DETAILS',fieldName:'PHONE',change:'+27 82 555 0101',now:200
  });
  assert.equal(result.ok,true);
  assert.equal(result.profile.phone,'+27 82 555 0101');
});
