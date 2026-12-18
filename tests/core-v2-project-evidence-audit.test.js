import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectEvidenceAuditStore } from '../src/core/projects/d1ProjectEvidenceAudit.js';

function mockDb() {
  const events = new Map();
  return { events, prepare(sql) {
    let args=[];
    return { bind(...values){args=values;return this;},
      async run(){
        if (!sql.startsWith('INSERT OR IGNORE')) throw Error('unexpected query');
        const [eventId,evidenceId,projectId,workspaceId,actorId,fromStatus,toStatus,version,reasonCode,occurredAt]=args;
        if(events.has(eventId)) return {meta:{changes:0}};
        events.set(eventId,{event_id:eventId,evidence_id:evidenceId,project_id:projectId,
          workspace_id:workspaceId,actor_id:actorId,from_status:fromStatus,to_status:toStatus,
          evidence_version:version,reason_code:reasonCode,occurred_at:occurredAt});
        return {meta:{changes:1}};
      },
      async first(){return events.get(args[0])||null;},
      async all(){return {results:[...events.values()].filter(e=>e.evidence_id===args[0]&&e.project_id===args[1]&&e.workspace_id===args[2]).sort((a,b)=>a.evidence_version-b.evidence_version).slice(0,args[3])};}
    };
  }};
}
const event={evidenceId:'evidence-1',projectId:'project-1',workspaceId:'workspace-1',
  actorId:'actor-1',fromStatus:null,toStatus:'INITIATED',version:1,reasonCode:null,occurredAt:100};

test('appends a scoped immutable evidence lifecycle event',async()=>{
 const db=mockDb(),audit=createD1ProjectEvidenceAuditStore(db);
 const first=await audit.append(event);
 assert.equal(first.ok,true);
 assert.equal(first.eventId,'evidence-1:1');
 assert.equal((await audit.list({evidenceId:'evidence-1',projectId:'project-1',workspaceId:'workspace-1'})).events.length,1);
 assert.equal((await audit.list({evidenceId:'evidence-1',projectId:'other-project',workspaceId:'workspace-1'})).events.length,0);
});
test('accepts exact retries but rejects event identity conflicts',async()=>{
 const audit=createD1ProjectEvidenceAuditStore(mockDb());
 assert.equal((await audit.append(event)).duplicate,false);
 assert.equal((await audit.append(event)).duplicate,true);
 assert.equal((await audit.append({...event,toStatus:'REJECTED'})).code,'PROJECT_EVIDENCE_AUDIT_CONFLICT');
});
test('rejects malformed audit records and oversized queries',async()=>{
 const audit=createD1ProjectEvidenceAuditStore(mockDb());
 assert.equal((await audit.append({...event,version:0})).code,'PROJECT_EVIDENCE_AUDIT_INVALID');
 assert.equal((await audit.list({...{evidenceId:'evidence-1',projectId:'project-1',workspaceId:'workspace-1'},limit:501})).code,'PROJECT_EVIDENCE_AUDIT_QUERY_INVALID');
});
