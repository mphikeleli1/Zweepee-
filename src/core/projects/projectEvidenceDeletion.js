/**
 * Authorized, retryable evidence deletion coordinator.
 * D1 remains the source of truth; object deletion is idempotent and scoped to
 * the original uploader identity recorded in the evidence ledger.
 */
const ID=/^[A-Za-z0-9:_-]{1,128}$/;
export function createProjectEvidenceDeletion({ledger,quarantineStorage,finalStorage,authorize,authorizeRecovery,finalizeDeletion,now=()=>Date.now()}={}) {
  if(!ledger||typeof ledger.get!=='function'||typeof ledger.transition!=='function'||typeof ledger.listPendingDeletes!=='function') throw new TypeError('A durable evidence ledger is required');
  for(const storage of [quarantineStorage,finalStorage]) if(!storage||typeof storage.delete!=='function') throw new TypeError('Identity-scoped storage deletion adapters are required');
  if(typeof authorize!=='function') throw new TypeError('A trusted evidence deletion authorization callback is required');
  if(typeof finalizeDeletion!=='function') throw new TypeError('A recoverable project aggregate unlink callback is required');
  if(typeof now!=='function') throw new TypeError('A trusted clock is required');

  async function permitted(actorId,record) {
    try {
      return await authorize({actorId,workspaceId:record.workspaceId,projectId:record.projectId,
        evidenceId:record.evidenceId,permission:'project.evidence.delete',classification:record.classification})===true;
    } catch(_) { return false; }
  }
  async function purge(actorId,record) {
    const identity={actorId:record.ownerActorId,workspaceId:record.workspaceId,projectId:record.projectId,
      evidenceId:record.evidenceId,classification:record.classification};
    const refs=[
      {storage:quarantineStorage,ref:record.quarantineRef},
      {storage:finalStorage,ref:record.storageRef}
    ].filter(item=>item.ref);
    for(const item of refs) {
      let result;
      try { result=await item.storage.delete({...identity,storageRef:item.ref}); } catch(_) { result=null; }
      if(result?.ok!==true) return {ok:false,code:result?.code||'PROJECT_EVIDENCE_DELETE_FAILED',pending:true,evidenceId:record.evidenceId,retrySafe:true};
    }
    let finalized;
    try { finalized=await finalizeDeletion({actorId,workspaceId:record.workspaceId,projectId:record.projectId,evidenceId:record.evidenceId}); } catch(_) { finalized=null; }
    if(finalized?.ok!==true) return {ok:false,code:finalized?.code||'PROJECT_EVIDENCE_AGGREGATE_UNLINK_PENDING',pending:true,evidenceId:record.evidenceId,retrySafe:true};
    const timestamp=now();
    if(!Number.isSafeInteger(timestamp)||timestamp<0) return {ok:false,code:'PROJECT_CLOCK_INVALID',pending:true,evidenceId:record.evidenceId};
    let deleted;
    try { deleted=await ledger.transition({
      evidenceId:record.evidenceId,projectId:record.projectId,workspaceId:record.workspaceId,
      expectedVersion:record.version,actorId,now:timestamp,
      next:{status:'DELETED',quarantineRef:null,storageRef:null,sha256:null,contentType:null,
        byteLength:null,scanProvider:null,scanResult:null}
    }); } catch(_) { deleted=null; }
    if(deleted?.ok!==true) return {ok:false,code:'PROJECT_EVIDENCE_DELETE_FINALIZE_UNCERTAIN',pending:true,evidenceId:record.evidenceId,retrySafe:true};
    return {ok:true,evidenceId:record.evidenceId,status:'DELETED',version:deleted.record.version};
  }
  const api = {
    async requestScoped({actorId,workspaceId,projectId,evidenceId,expectedVersion}={}) {
      if(![actorId,workspaceId,projectId,evidenceId].every(v=>ID.test(v||''))||!Number.isSafeInteger(expectedVersion)||expectedVersion<1)
        return {ok:false,code:'PROJECT_EVIDENCE_DELETE_INPUT_INVALID'};
      let record;
      try { record=await ledger.get({evidenceId,projectId,workspaceId}); } catch(_) { return {ok:false,code:'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE',retrySafe:true}; }
      if(!record) return {ok:false,code:'PROJECT_EVIDENCE_NOT_FOUND'};
      if(record.status==='DELETED') return {ok:true,duplicate:true,evidenceId,status:'DELETED'};
      if(record.version!==expectedVersion) return {ok:false,code:'PROJECT_EVIDENCE_VERSION_CONFLICT'};
      if(!await permitted(actorId,record)) return {ok:false,code:'PROJECT_EVIDENCE_DELETE_NOT_AUTHORIZED'};
      let pending=record;
      if(record.status!=='DELETE_PENDING') {
        const timestamp=now();
        if(!Number.isSafeInteger(timestamp)||timestamp<0) return {ok:false,code:'PROJECT_CLOCK_INVALID'};
        let transition;
        try { transition=await ledger.transition({evidenceId,projectId,workspaceId,expectedVersion:record.version,
          actorId,now:timestamp,next:{status:'DELETE_PENDING'}}); } catch(_) { transition=null; }
        if(transition?.ok!==true) return {ok:false,code:transition?.code||'PROJECT_EVIDENCE_DELETE_PENDING_UNCERTAIN',retrySafe:true};
        pending=transition.record;
      }
      return purge(actorId,pending);
    },
    async recoverPending({systemActorId,limit=50}={}) {
      if(!ID.test(systemActorId||'')||!Number.isSafeInteger(limit)||limit<1||limit>200)
        return {ok:false,code:'PROJECT_EVIDENCE_RECOVERY_INPUT_INVALID'};
      let pending;
      try { pending=await ledger.listPendingDeletes({limit}); } catch(_) { return {ok:false,code:'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE',retrySafe:true}; }
      if(!pending?.ok) return pending;
      const results=[];
      for(const record of pending.records) {
        let allowed = false;
        try { allowed = typeof authorizeRecovery === 'function' && await authorizeRecovery({ actorId:systemActorId, workspaceId:record.workspaceId, projectId:record.projectId, evidenceId:record.evidenceId }) === true; } catch (_) { allowed = false; }
        if (!allowed) { results.push({ ok:false, code:'PROJECT_EVIDENCE_RECOVERY_NOT_AUTHORIZED', evidenceId:record.evidenceId }); continue; }
        results.push(await purge(systemActorId,record));
      }
      return {ok:true,processed:results.length,results};
    },
    async retry({actorId,workspaceId,projectId,evidenceId}={}) {
      if(![actorId,workspaceId,projectId,evidenceId].every(v=>ID.test(v||'')))
        return {ok:false,code:'PROJECT_EVIDENCE_DELETE_INPUT_INVALID'};
      let record;
      try { record=await ledger.get({evidenceId,projectId,workspaceId}); } catch(_) { return {ok:false,code:'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE',retrySafe:true}; }
      if(!record) return {ok:false,code:'PROJECT_EVIDENCE_NOT_FOUND'};
      if(record.status==='DELETED') return {ok:true,duplicate:true,evidenceId,status:'DELETED'};
      if(record.status!=='DELETE_PENDING') return {ok:false,code:'PROJECT_EVIDENCE_DELETE_NOT_PENDING'};
      if(!await permitted(actorId,record)) return {ok:false,code:'PROJECT_EVIDENCE_DELETE_NOT_AUTHORIZED'};
      return purge(actorId,record);
    }
  };
  return Object.freeze(api);
}
