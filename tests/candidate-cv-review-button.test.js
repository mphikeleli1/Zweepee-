import test from 'node:test';
import assert from 'node:assert/strict';
import { createCandidateCvReviewButtonAdapter } from '../src/core/transport/candidateCvReviewButtonAdapter.js';

function harness({ actorId='27820000000', approvalStatus='PENDING', taskHash='a'.repeat(64), approvalHash=taskHash, currentProfileUpdatedAt=1, currentProfilePhone=actorId } = {}) {
  const approvalId='cv-test-approval-1234567890';
  const task={
    schemaVersion:1,taskId:'task-cv-1',actorId,status:'PREPARED',version:4,
    preparedActionRef:{
      kind:'CANDIDATE_CV_DRAFT',candidateId:'candidate-1',candidateProfileUpdatedAt:1,cvObjectKey:'generated-cv/object-1',
      cvSha256:taskHash,approvalId,approvalStateVersion:1,
      approvalStatus:'PENDING_CANDIDATE_REVIEW'
    }
  };
  const approval={
    schemaVersion:1,approvalId,actorId,taskId:task.taskId,
    actionId:'candidate.cv.approve',targetRef:'generated-cv/object-1',
    payloadHash:approvalHash,previewHash:approvalHash,stateVersion:1,
    status:approvalStatus,version:approvalStatus==='PENDING'?1:2,
    expiresAt:Date.now()+60000,consumedAt:approvalStatus==='CONSUMED'?Date.now():null
  };
  const tasks=new Map([[task.taskId,structuredClone(task)]]);
  const approvals=new Map([[approvalId,structuredClone(approval)]]);
  const taskStore={
    async get(owner,id){const value=tasks.get(id);return value?.actorId===owner?structuredClone(value):null;},
    async compareAndSwap(owner,id,version,status,next){
      const current=tasks.get(id);
      if(!current||current.actorId!==owner||current.version!==version||current.status!==status)return false;
      tasks.set(id,structuredClone(next));return true;
    }
  };
  const approvalStore={
    async get(owner,id){const value=approvals.get(id);return value?.actorId===owner?structuredClone(value):null;},
    async compareAndSwap(owner,id,version,next){
      const current=approvals.get(id);
      if(!current||current.actorId!==owner||current.version!==version||current.status!=='PENDING')return false;
      approvals.set(id,structuredClone(next));return true;
    }
  };
  const db={prepare(){return {bind(){return this;},async first(){return {updated_at:currentProfileUpdatedAt,phone_number:currentProfilePhone};}};}};
  const adapter=createCandidateCvReviewButtonAdapter({db,approvalStore,taskStore,assertWriteOwnership:async()=>{}});
  const input={actorId,envelope:{
    provider:'GREEN_API',eventId:'wamid-cv-review-1',actorId,
    authenticatedRecipientPhone:actorId,
    content:{type:'BUTTON',buttonId:'core:v1:candidate-cv-approve:'+approvalId}
  }};
  return {adapter,input,tasks,approvals,task,approval};
}

test('candidate CV approval consumes the shared approval and binds approval to the exact draft hash',async()=>{
  const h=harness();
  const result=await h.adapter.handle(h.input);
  assert.equal(result.ok,true);
  assert.equal(result.outcome,'CANDIDATE_CV_APPROVED');
  const saved=h.tasks.get(h.task.taskId);
  assert.equal(saved.preparedActionRef.approvalStatus,'APPROVED');
  assert.equal(saved.preparedActionRef.candidateApprovedCvSha256,'a'.repeat(64));
  assert.equal(h.approvals.get(h.approval.approvalId).status,'CONSUMED');
});

test('standalone CV approval does not grant an application mandate or approve an application',async()=>{
  const h=harness();
  const statements=[];
  const adapter=createCandidateCvReviewButtonAdapter({
    db:{prepare(sql){statements.push(sql);return {bind(){return this;},async first(){return {updated_at:1,phone_number:'27820000000'};}};}},
    approvalStore:{
      get:async(owner,id)=>structuredClone(h.approvals.get(id)),
      compareAndSwap:async(owner,id,version,next)=>{h.approvals.set(id,structuredClone(next));return true;}
    },
    taskStore:{
      get:async(owner,id)=>structuredClone(h.tasks.get(id)),
      compareAndSwap:async(owner,id,version,status,next)=>{h.tasks.set(id,structuredClone(next));return true;}
    },
    assertWriteOwnership:async()=>{}
  });
  const result=await adapter.handle(h.input);
  assert.equal(result.ok,true);
  assert.equal(h.tasks.get(h.task.taskId).preparedActionRef.approvalStatus,'APPROVED');
  assert.equal(statements.length,1);
  assert.match(statements[0],/^SELECT /i);
  assert.doesNotMatch(statements.join(' '),/UPDATE employment_candidates|application_mandate|employment_applications/i);
});

test('candidate CV approval rejects a task whose draft hash differs from the approval',async()=>{
  const h=harness({taskHash:'b'.repeat(64),approvalHash:'a'.repeat(64)});
  const result=await h.adapter.handle(h.input);
  assert.equal(result.ok,false);
  assert.equal(result.code,'CANDIDATE_CV_APPROVAL_BINDING_MISMATCH');
  assert.equal(h.approvals.get(h.approval.approvalId).status,'PENDING');
});

test('candidate CV approval is actor-scoped',async()=>{
  const h=harness();
  const result=await h.adapter.handle({...h.input,actorId:'27821111111',envelope:{
    ...h.input.envelope,actorId:'27821111111',authenticatedRecipientPhone:'27821111111'
  }});
  assert.equal(result.ok,false);
  assert.equal(result.code,'CANDIDATE_CV_APPROVAL_NOT_FOUND');
});

test('candidate CV approval replay is idempotent after the exact version is approved',async()=>{
  const h=harness();
  const first=await h.adapter.handle(h.input);
  const replay=await h.adapter.handle({...h.input,envelope:{...h.input.envelope,eventId:'wamid-cv-review-2'}});
  assert.equal(first.outcome,'CANDIDATE_CV_APPROVED');
  assert.equal(replay.ok,true);
  assert.equal(replay.outcome,'CANDIDATE_CV_ALREADY_APPROVED');
});

test('candidate CV approval rejects a profile revision that superseded the delivered draft',async()=>{
  const h=harness({currentProfileUpdatedAt:2});
  const result=await h.adapter.handle(h.input);
  assert.equal(result.ok,false);
  assert.equal(result.code,'CANDIDATE_CV_VERSION_SUPERSEDED');
  assert.equal(h.approvals.get(h.approval.approvalId).status,'PENDING');
});

test('candidate CV approval rejects a candidate profile not linked to the authenticated WhatsApp phone',async()=>{
  const h=harness({currentProfilePhone:'27821111111'});
  const result=await h.adapter.handle(h.input);
  assert.equal(result.ok,false);
  assert.equal(result.code,'CANDIDATE_CV_CANDIDATE_BINDING_MISMATCH');
  assert.equal(h.approvals.get(h.approval.approvalId).status,'PENDING');
});


test('candidate CV approval refuses to consume approval without a live sender fence',async()=>{
  const h=harness();
  const adapter=createCandidateCvReviewButtonAdapter({
    db:{prepare(){return {bind(){return this;},async first(){return {updated_at:1,phone_number:'27820000000'};}};}},
    approvalStore:{get:async()=>structuredClone(h.approval),compareAndSwap:async()=>{throw new Error('must not write');}},
    taskStore:{get:async()=>structuredClone(h.task),compareAndSwap:async()=>{throw new Error('must not write');}}
  });
  const result=await adapter.handle(h.input);
  assert.equal(result.ok,false);
  assert.equal(result.code,'WHATSAPP_SENDER_OWNERSHIP_LOST');
});

test('candidate CV approval rechecks sender fence after lookups before consuming approval',async()=>{
  const h=harness();
  let checks=0;
  const adapter=createCandidateCvReviewButtonAdapter({
    db:{prepare(){return {bind(){return this;},async first(){return {updated_at:1,phone_number:'27820000000'};}};}},
    approvalStore:{
      get:async(owner,id)=>structuredClone(h.approvals.get(id)),
      compareAndSwap:async(owner,id,version,next)=>{h.approvals.set(id,structuredClone(next));return true;}
    },
    taskStore:{
      get:async(owner,id)=>structuredClone(h.tasks.get(id)),
      compareAndSwap:async()=>true
    },
    assertWriteOwnership:async()=>{checks++;if(checks>=2)throw new Error('sender lease lost');}
  });
  const result=await adapter.handle(h.input);
  assert.equal(result.ok,false);
  assert.equal(result.code,'WHATSAPP_SENDER_OWNERSHIP_LOST');
  assert.equal(h.approvals.get(h.approval.approvalId).status,'PENDING');
});
