import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectEvidenceLedger } from '../src/core/projects/d1ProjectEvidenceLedger.js';
import { createD1ProjectEvidenceAuditStore } from '../src/core/projects/d1ProjectEvidenceAudit.js';

function dbMock() {
  const rows = new Map();
  return { rows, prepare(sql) { let args = []; return { bind(...values) { args = values; return this; },
    async run() {
      if (sql.startsWith('UPDATE core_v2_project_evidence SET registration_status')) {
        const [id,project,workspace] = args; const row=rows.get(id);
        if (!row || row.project_id!==project || row.workspace_id!==workspace || row.status!=='AVAILABLE' || row.registration_status!=='PENDING') return {meta:{changes:0}};
        row.registration_status='REGISTERED'; return {meta:{changes:1}};
      }
      if (sql.startsWith('INSERT')) {
        const [id, project, workspace, owner, classification, registrationStatus, registrationTitle, registrationKind, registrationWorkItemId, created, updated] = args;
        if (rows.has(id)) throw new Error('duplicate');
        rows.set(id, { evidence_id:id, project_id:project, workspace_id:workspace, owner_actor_id:owner,
          classification, status:'INITIATED', version:1, registration_status:registrationStatus, registration_title:registrationTitle, registration_kind:registrationKind, registration_work_item_id:registrationWorkItemId, created_at:created, updated_at:updated });
        return { meta:{changes:1} };
      }
      const [status, version, quarantine, storage, hash, type, length, provider, result, rejection, updated,
        id, project, workspace, expectedVersion, oldStatus] = args;
      const row = rows.get(id);
      if (!row || row.project_id !== project || row.workspace_id !== workspace ||
          row.version !== expectedVersion || row.status !== oldStatus) return { meta:{changes:0} };
      Object.assign(row, { status, version, quarantine_ref:quarantine, storage_ref:storage, sha256:hash,
        content_type:type, byte_length:length, scan_provider:provider, scan_result:result,
        rejection_code:rejection, updated_at:updated });
      return { meta:{changes:1} };
    }, async all() { const [first,second,third]=args; if(sql.includes('WHERE project_id = ? AND workspace_id = ?')) return {results:[...rows.values()].filter(row=>row.project_id===first && row.workspace_id===second).slice(0,third).map(row=>structuredClone(row))}; const [limit]=args; return {results:[...rows.values()].filter(row=>row.status==='AVAILABLE' && row.registration_status==='PENDING').slice(0,limit).map(row=>structuredClone(row))}; }, async first() { const [id, project, workspace] = args; const row = rows.get(id);
      return row && row.project_id === project && row.workspace_id === workspace ? structuredClone(row) : null; } }; } };
}
const base = { evidenceId:'ev-1', projectId:'project-1', workspaceId:'workspace-1', ownerActorId:'actor-1',
  classification:'CONFIDENTIAL', status:'INITIATED', version:1, createdAt:100, updatedAt:100 };
const ref = 'ev:0123456789abcdef';
const hash = 'a'.repeat(64);

test('evidence lifecycle requires quarantine, clean scan and versioned availability', async () => {
  const ledger = createD1ProjectEvidenceLedger(dbMock());
  assert.equal((await ledger.create(base)).ok, true);
  assert.equal((await ledger.transition({ evidenceId:'ev-1', projectId:'project-1', workspaceId:'workspace-1', expectedVersion:1, now:101, next:{status:'AVAILABLE', storageRef:ref, sha256:hash, contentType:'application/pdf', byteLength:12, scanResult:'CLEAN', scanProvider:'scanner-1'} })).code, 'PROJECT_EVIDENCE_TRANSITION_NOT_ALLOWED');
  const q = await ledger.transition({ evidenceId:'ev-1', projectId:'project-1', workspaceId:'workspace-1', expectedVersion:1, now:102, next:{status:'QUARANTINED', quarantineRef:ref} });
  assert.equal(q.ok, true);
  const scan = await ledger.transition({ evidenceId:'ev-1', projectId:'project-1', workspaceId:'workspace-1', expectedVersion:2, now:103, next:{status:'SCANNING'} });
  assert.equal(scan.ok, true);
  const ready = await ledger.transition({ evidenceId:'ev-1', projectId:'project-1', workspaceId:'workspace-1', expectedVersion:3, now:104, next:{status:'AVAILABLE', storageRef:'ev:fedcba9876543210', sha256:hash, contentType:'application/pdf', byteLength:12, scanResult:'CLEAN', scanProvider:'scanner-1'} });
  assert.equal(ready.ok, true);
  assert.equal(ready.record.version, 4);
});

test('rejects stale writes, cross-project lookups and unscanned availability', async () => {
  const ledger = createD1ProjectEvidenceLedger(dbMock());
  await ledger.create(base);
  assert.equal(await ledger.get({ evidenceId:'ev-1', projectId:'other-project', workspaceId:'workspace-1' }), null);
  assert.equal((await ledger.transition({ evidenceId:'ev-1', projectId:'project-1', workspaceId:'workspace-1', expectedVersion:2, now:101, next:{status:'QUARANTINED', quarantineRef:ref} })).code, 'PROJECT_EVIDENCE_VERSION_CONFLICT');
  assert.equal((await ledger.transition({ evidenceId:'ev-1', projectId:'project-1', workspaceId:'workspace-1', expectedVersion:1, now:101, next:{status:'QUARANTINED', quarantineRef:ref} })).ok, true);
  assert.equal((await ledger.transition({ evidenceId:'ev-1', projectId:'project-1', workspaceId:'workspace-1', expectedVersion:2, now:102, next:{status:'SCANNING'} })).ok, true);
  assert.equal((await ledger.transition({ evidenceId:'ev-1', projectId:'project-1', workspaceId:'workspace-1', expectedVersion:3, now:103, next:{status:'AVAILABLE', storageRef:ref, sha256:hash, contentType:'application/pdf', byteLength:12, scanResult:'MALICIOUS', scanProvider:'scanner-1'} })).code, 'PROJECT_EVIDENCE_TRANSITION_INVALID');
});

test('refuses non-atomic append-only audit adapters before changing evidence state', async () => {
  const db=dbMock();
  const ledger=createD1ProjectEvidenceLedger(db,{auditStore:{async append(){return {ok:true};}}});
  const result=await ledger.create(base);
  assert.equal(result.code,'PROJECT_EVIDENCE_ATOMIC_AUDIT_UNAVAILABLE');
  assert.equal(db.rows.size,0);
  const ordinary=createD1ProjectEvidenceLedger(db);
  assert.equal((await ordinary.create(base)).ok,true);
  const unsafeTransition=createD1ProjectEvidenceLedger(db,{auditStore:{async append(){return {ok:true};}}});
  const transition=await unsafeTransition.transition({evidenceId:'ev-1',projectId:'project-1',workspaceId:'workspace-1',expectedVersion:1,now:101,next:{status:'QUARANTINED',quarantineRef:ref}});
  assert.equal(transition.code,'PROJECT_EVIDENCE_ATOMIC_AUDIT_UNAVAILABLE');
  assert.equal((await ordinary.get({evidenceId:'ev-1',projectId:'project-1',workspaceId:'workspace-1'})).status,'INITIATED');
});

test('D1 evidence state and its audit event commit atomically',async()=>{
  const db=dbMock();
  const events=new Map();
  let failAudit=false;
  const originalPrepare=db.prepare.bind(db);
  db.prepare=(sql)=>{
    if(sql.includes('INSERT INTO core_v2_project_evidence_events')){
      let args=[];
      return {bind(...values){args=values;return this;},async run(){
        if(failAudit)throw Error('simulated audit insert failure');
        const [eventId,evidenceId,projectId,workspaceId,actorId,fromStatus,toStatus,version,reasonCode,occurredAt]=args;
        if(events.has(eventId))throw Error('duplicate event');
        events.set(eventId,{event_id:eventId,evidence_id:evidenceId,project_id:projectId,workspace_id:workspaceId,actor_id:actorId,from_status:fromStatus,to_status:toStatus,evidence_version:version,reason_code:reasonCode,occurred_at:occurredAt});
        return {meta:{changes:1}};
      }};
    }
    return originalPrepare(sql);
  };
  db.batch=async(statements)=>{
    const rowSnapshot=new Map([...db.rows].map(([key,value])=>[key,structuredClone(value)]));
    const eventSnapshot=new Map([...events].map(([key,value])=>[key,structuredClone(value)]));
    try{const results=[];for(const statement of statements)results.push(await statement.run());return results;}
    catch(error){db.rows.clear();for(const [key,value] of rowSnapshot)db.rows.set(key,value);events.clear();for(const [key,value] of eventSnapshot)events.set(key,value);throw error;}
  };
  const ledger=createD1ProjectEvidenceLedger(db,{auditStore:createD1ProjectEvidenceAuditStore(db)});
  failAudit=true;
  assert.equal((await ledger.create(base)).code,'PROJECT_EVIDENCE_CREATE_FAILED');
  assert.equal(db.rows.size,0);
  assert.equal(events.size,0);
  failAudit=false;
  assert.equal((await ledger.create(base)).ok,true);
  assert.equal(events.size,1);
  failAudit=true;
  const failedTransition=await ledger.transition({evidenceId:'ev-1',projectId:'project-1',workspaceId:'workspace-1',expectedVersion:1,now:101,actorId:'actor-1',next:{status:'QUARANTINED',quarantineRef:ref}});
  assert.equal(failedTransition.code,'PROJECT_EVIDENCE_AUDIT_TRANSACTION_UNCERTAIN');
  assert.equal(db.rows.get('ev-1').status,'INITIATED');
  assert.equal(db.rows.get('ev-1').version,1);
  assert.equal(events.size,1);
});
test('durable registration retry queue only returns available pending evidence and marks it registered idempotently',async()=>{
 const db=dbMock(); const ledger=createD1ProjectEvidenceLedger(db);
 const pending={...base,registrationStatus:'PENDING',registrationTitle:'Site inspection',registrationKind:'INSPECTION',registrationWorkItemId:null};
 assert.equal((await ledger.create(pending)).ok,true);
 await ledger.transition({evidenceId:'ev-1',projectId:'project-1',workspaceId:'workspace-1',expectedVersion:1,now:101,next:{status:'QUARANTINED',quarantineRef:ref}});
 await ledger.transition({evidenceId:'ev-1',projectId:'project-1',workspaceId:'workspace-1',expectedVersion:2,now:102,next:{status:'SCANNING'}});
 await ledger.transition({evidenceId:'ev-1',projectId:'project-1',workspaceId:'workspace-1',expectedVersion:3,now:103,next:{status:'AVAILABLE',storageRef:'ev:fedcba9876543210',sha256:hash,contentType:'application/pdf',byteLength:12,scanResult:'CLEAN',scanProvider:'scanner-1'}});
 const queue=await ledger.listPendingRegistrations({limit:10});
 assert.equal(queue.ok,true); assert.equal(queue.records.length,1);
 assert.equal(queue.records[0].registrationTitle,'Site inspection');
 assert.equal((await ledger.markRegistered({evidenceId:'ev-1',projectId:'project-1',workspaceId:'workspace-1'})).ok,true);
 assert.equal((await ledger.markRegistered({evidenceId:'ev-1',projectId:'project-1',workspaceId:'workspace-1'})).duplicate,true);
 assert.equal((await ledger.listPendingRegistrations({limit:10})).records.length,0);
});


test('project-scoped evidence listing is bounded and reports truncation',async()=>{
 const db=dbMock(); const ledger=createD1ProjectEvidenceLedger(db);
 await ledger.create(base);
 await ledger.create({...base,evidenceId:'ev-2',createdAt:101,updatedAt:101});
 const page=await ledger.listByProject({projectId:'project-1',workspaceId:'workspace-1',limit:1});
 assert.equal(page.ok,true); assert.equal(page.records.length,1); assert.equal(page.hasMore,true);
 const other=await ledger.listByProject({projectId:'other-project',workspaceId:'workspace-1',limit:10});
 assert.equal(other.ok,true); assert.equal(other.records.length,0);
 assert.equal((await ledger.listByProject({projectId:'project-1',workspaceId:'workspace-1',limit:201})).code,'PROJECT_EVIDENCE_QUERY_INVALID');
});
