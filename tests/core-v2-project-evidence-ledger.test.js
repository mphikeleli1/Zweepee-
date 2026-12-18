import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectEvidenceLedger } from '../src/core/projects/d1ProjectEvidenceLedger.js';

function dbMock() {
  const rows = new Map();
  return { rows, prepare(sql) { let args = []; return { bind(...values) { args = values; return this; },
    async run() {
      if (sql.startsWith('INSERT')) {
        const [id, project, workspace, owner, classification, created, updated] = args;
        if (rows.has(id)) throw new Error('duplicate');
        rows.set(id, { evidence_id:id, project_id:project, workspace_id:workspace, owner_actor_id:owner,
          classification, status:'INITIATED', version:1, created_at:created, updated_at:updated });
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
    }, async first() { const [id, project, workspace] = args; const row = rows.get(id);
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

test('writes audit events for creation and every accepted lifecycle transition', async () => {
  const events=[];
  const auditStore={async append(event){events.push(event);return {ok:true};}};
  const ledger=createD1ProjectEvidenceLedger(dbMock(),{auditStore});
  assert.equal((await ledger.create(base)).ok,true);
  const q=await ledger.transition({evidenceId:'ev-1',projectId:'project-1',workspaceId:'workspace-1',
    expectedVersion:1,now:101,actorId:'actor-1',next:{status:'QUARANTINED',quarantineRef:ref}});
  assert.equal(q.ok,true);
  assert.equal(events.length,2);
  assert.equal(events[0].toStatus,'INITIATED');
  assert.equal(events[1].fromStatus,'INITIATED');
  assert.equal(events[1].toStatus,'QUARANTINED');
  assert.equal(events[1].actorId,'actor-1');
});
test('does not report a successful ledger write when its audit append is uncertain', async () => {
  const ledger=createD1ProjectEvidenceLedger(dbMock(),{auditStore:{async append(){return {ok:false};}}});
  const result=await ledger.create(base);
  assert.equal(result.code,'PROJECT_EVIDENCE_AUDIT_UNCERTAIN');
});
