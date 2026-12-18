import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectEvidenceDeletion } from '../src/core/projects/projectEvidenceDeletion.js';

function fixture({failFinal=false,authorized=true,recoveryAuthorized=true}={}) {
 const record={evidenceId:'evidence-1',projectId:'project-1',workspaceId:'workspace-1',
  ownerActorId:'owner-1',classification:'CONFIDENTIAL',status:'AVAILABLE',version:4,
  quarantineRef:'ev:quarantineobject01',storageRef:'ev:finalobject00001',sha256:'a'.repeat(64)};
 const calls={quarantine:0,final:0};
 const ledger={
  async get(){return {...record};},
  async listPendingDeletes(){return {ok:true,records:record.status==='DELETE_PENDING'?[{...record}]:[]};},
  async transition(input){
   if(input.expectedVersion!==record.version||input.next.status==='DELETED'&&record.status!=='DELETE_PENDING')
    return {ok:false,code:'PROJECT_EVIDENCE_VERSION_CONFLICT'};
   Object.assign(record,input.next,{status:input.next.status,version:record.version+1});
   return {ok:true,record:{...record}};
  }
 };
 const quarantineStorage={async delete(input){calls.quarantine++;assert.equal(input.actorId,'owner-1');return {ok:true};}};
 const finalStorage={async delete(input){calls.final++;assert.equal(input.actorId,'owner-1');return failFinal&&calls.final===1?{ok:false,code:'STORAGE_OFFLINE'}:{ok:true};}};
 const deletion=createProjectEvidenceDeletion({ledger,quarantineStorage,finalStorage,
  authorize:async()=>authorized,authorizeRecovery:async()=>recoveryAuthorized,finalizeDeletion:async()=>({ok:true}),now:()=>500});
 return {deletion,record,calls};
}
test('deletion requires authority and does not mutate denied evidence',async()=>{
 const f=fixture({authorized:false});
 const result=await f.deletion.requestScoped({actorId:'manager-1',workspaceId:'workspace-1',
  projectId:'project-1',evidenceId:'evidence-1',expectedVersion:4});
 assert.equal(result.code,'PROJECT_EVIDENCE_DELETE_NOT_AUTHORIZED');
 assert.equal(f.record.status,'AVAILABLE');
 assert.equal(f.calls.quarantine,0);
});
test('partial object deletion stays pending and retry safely completes',async()=>{
 const f=fixture({failFinal:true});
 const first=await f.deletion.requestScoped({actorId:'manager-1',workspaceId:'workspace-1',
  projectId:'project-1',evidenceId:'evidence-1',expectedVersion:4});
 assert.equal(first.pending,true);
 assert.equal(f.record.status,'DELETE_PENDING');
 assert.equal(f.record.version,5);
 const retry=await f.deletion.retry({actorId:'manager-1',workspaceId:'workspace-1',
  projectId:'project-1',evidenceId:'evidence-1'});
 assert.equal(retry.ok,true);
 assert.equal(retry.status,'DELETED');
 assert.equal(f.record.storageRef,null);
 assert.equal(f.record.quarantineRef,null);
 assert.equal(f.calls.quarantine,2);
 assert.equal(f.calls.final,2);
});
test('completed deletion is idempotent',async()=>{
 const f=fixture();
 const args={actorId:'manager-1',workspaceId:'workspace-1',projectId:'project-1',
  evidenceId:'evidence-1',expectedVersion:4};
 assert.equal((await f.deletion.requestScoped(args)).ok,true);
 assert.equal((await f.deletion.requestScoped(args)).duplicate,true);
 assert.equal(f.calls.final,1);
});

test('bounded recovery retries pending deletions under a trusted system actor',async()=>{
 const f=fixture({failFinal:true});
 await f.deletion.requestScoped({actorId:'manager-1',workspaceId:'workspace-1',
  projectId:'project-1',evidenceId:'evidence-1',expectedVersion:4});
 const recovered=await f.deletion.recoverPending({systemActorId:'system-worker-1',limit:10});
 assert.equal(recovered.ok,true);
 assert.equal(recovered.processed,1);
 assert.equal(recovered.results[0].status,'DELETED');
 assert.equal(f.record.status,'DELETED');
});


test('aggregate unlink failure leaves deletion pending and retry completes it',async()=>{
 const f=fixture({failFinal:false}); let attempts=0;
 const ledger={get:async()=>({...f.record}),listPendingDeletes:async()=>({ok:true,records:f.record.status==='DELETE_PENDING'?[{...f.record}]:[]}),transition:async input=>{if(input.expectedVersion!==f.record.version)return {ok:false,code:'VERSION_CONFLICT'};Object.assign(f.record,input.next,{version:f.record.version+1});return {ok:true,record:{...f.record}};}};
 const deletion=createProjectEvidenceDeletion({ledger,quarantineStorage:{delete:async()=>({ok:true})},finalStorage:{delete:async()=>({ok:true})},authorize:async()=>true,authorizeRecovery:async()=>true,finalizeDeletion:async()=>{attempts++;return attempts===1?{ok:false,code:'PROJECT_UNLINK_UNAVAILABLE'}:{ok:true};},now:()=>501});
 const first=await deletion.requestScoped({actorId:'manager-1',workspaceId:'workspace-1',projectId:'project-1',evidenceId:'evidence-1',expectedVersion:4});
 assert.equal(first.pending,true); assert.equal(f.record.status,'DELETE_PENDING');
 const second=await deletion.retry({actorId:'manager-1',workspaceId:'workspace-1',projectId:'project-1',evidenceId:'evidence-1'});
 assert.equal(second.ok,true); assert.equal(f.record.status,'DELETED'); assert.equal(attempts,2);
});

test('requires a recoverable aggregate unlink callback',()=>{
 assert.throws(()=>createProjectEvidenceDeletion({ledger:{get(){},transition(){},listPendingDeletes(){}},quarantineStorage:{delete(){}},finalStorage:{delete(){}},authorize:()=>true}),/aggregate unlink callback/);
});


test('storage deletion exceptions remain pending and are retryable',async()=>{
 const f=fixture(); let calls=0;
 const deletion=createProjectEvidenceDeletion({ledger:{get:async()=>({...f.record}),listPendingDeletes:async()=>({ok:true,records:[]}),transition:async input=>{Object.assign(f.record,input.next,{version:f.record.version+1});return {ok:true,record:{...f.record}};}},quarantineStorage:{delete:async()=>{calls++;throw Error('R2 offline');}},finalStorage:{delete:async()=>({ok:true})},authorize:async()=>true,authorizeRecovery:async()=>true,finalizeDeletion:async()=>({ok:true}),now:()=>600});
 const result=await deletion.requestScoped({actorId:'manager-1',workspaceId:'workspace-1',projectId:'project-1',evidenceId:'evidence-1',expectedVersion:4});
 assert.equal(result.pending,true); assert.equal(result.retrySafe,true); assert.equal(f.record.status,'DELETE_PENDING'); assert.equal(calls,1);
});

test('ledger read exceptions return a retryable failure without mutation',async()=>{
 const f=fixture();
 const deletion=createProjectEvidenceDeletion({ledger:{get:async()=>{throw Error('D1 unavailable');},transition:async()=>{throw Error('must not mutate');},listPendingDeletes:async()=>({ok:true,records:[]})},quarantineStorage:{delete:async()=>({ok:true})},finalStorage:{delete:async()=>({ok:true})},authorize:async()=>true,authorizeRecovery:async()=>true,finalizeDeletion:async()=>({ok:true})});
 const result=await deletion.requestScoped({actorId:'manager-1',workspaceId:'workspace-1',projectId:'project-1',evidenceId:'evidence-1',expectedVersion:4});
 assert.equal(result.code,'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE'); assert.equal(result.retrySafe,true); assert.equal(f.record.status,'AVAILABLE');
});


test('D1 finalization exception after unlink remains pending for safe retry',async()=>{
 const f=fixture(); let fail=true; let unlinks=0;
 const ledger={get:async()=>({...f.record}),listPendingDeletes:async()=>({ok:true,records:f.record.status==='DELETE_PENDING'?[{...f.record}]:[]}),transition:async input=>{if(input.next.status==='DELETED'&&fail){fail=false;throw Error('D1 timeout');}Object.assign(f.record,input.next,{version:f.record.version+1});return {ok:true,record:{...f.record}};}};
 const deletion=createProjectEvidenceDeletion({ledger,quarantineStorage:{delete:async()=>({ok:true})},finalStorage:{delete:async()=>({ok:true})},authorize:async()=>true,authorizeRecovery:async()=>true,finalizeDeletion:async()=>{unlinks++;return {ok:true};},now:()=>700});
 const first=await deletion.requestScoped({actorId:'manager-1',workspaceId:'workspace-1',projectId:'project-1',evidenceId:'evidence-1',expectedVersion:4});
 assert.equal(first.pending,true); assert.equal(first.retrySafe,true); assert.equal(f.record.status,'DELETE_PENDING');
 const second=await deletion.retry({actorId:'manager-1',workspaceId:'workspace-1',projectId:'project-1',evidenceId:'evidence-1'});
 assert.equal(second.ok,true); assert.equal(f.record.status,'DELETED'); assert.equal(unlinks,2);
});

test('bounded recovery refuses to run without trusted recovery authorisation',async()=>{
 const f=fixture({failFinal:true,recoveryAuthorized:false});
 await f.deletion.requestScoped({actorId:'manager-1',workspaceId:'workspace-1',projectId:'project-1',evidenceId:'evidence-1',expectedVersion:4});
 const result=await f.deletion.recoverPending({systemActorId:'system-worker-1',limit:10});
 assert.equal(result.ok,true);
 assert.equal(result.results[0].code,'PROJECT_EVIDENCE_RECOVERY_NOT_AUTHORIZED');
 assert.equal(f.record.status,'DELETE_PENDING');
});