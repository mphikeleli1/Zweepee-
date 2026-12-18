import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectEvidenceRuntime } from '../src/core/projects/projectEvidenceRuntime.js';

function dependencies(overrides={}) {
  const bucket={put:async()=>({}),get:async()=>null,delete:async()=>{}};
  const db={prepare(){return {bind(){return {run:async()=>({meta:{changes:1}}),first:async()=>null,all:async()=>({results:[]})};}};}};
  const applicationService={authorizeEvidenceAction:async()=>true,authorizeEvidenceRecovery:async()=>true,finalizePendingEvidenceDeletion:async()=>({ok:true}),readEvidenceAudit:async()=>({ok:true,events:[]}),registerAvailableEvidence:async()=>({ok:true})};
  return {db,encryptionSecret:'a-dedicated-test-evidence-secret-long-enough',quarantineBucket:{...bucket},evidenceBucket:{...bucket},scanner:{scan:async()=>({clean:true,provider:'test-scanner'})},applicationService,systemActorId:'mrai-system-evidence',now:()=>100,...overrides};
}

test('evidence runtime requires a real trusted scanner dependency',()=>{
  assert.throws(()=>createProjectEvidenceRuntime(dependencies({scanner:null})),/trusted malware scanner/);
});

test('evidence runtime requires private storage deletion support',()=>{
  assert.throws(()=>createProjectEvidenceRuntime(dependencies({quarantineBucket:{put(){},get(){}}})),/quarantine R2 bucket/);
});

test('evidence runtime composes intake, deletion recovery and audit read operations',()=>{
  const runtime=createProjectEvidenceRuntime(dependencies());
  for(const name of ['ingest','requestDeletion','retryDeletion','recoverPendingDeletions','readAudit','registerAvailable','recoverPendingRegistrations']) assert.equal(typeof runtime[name],'function');
  assert.equal(Object.isFrozen(runtime),true);
});

test('evidence runtime requires a configured system actor for recovery and aggregate unlink',()=>{
  assert.throws(()=>createProjectEvidenceRuntime(dependencies({systemActorId:null})),/system actor identity/);
});
