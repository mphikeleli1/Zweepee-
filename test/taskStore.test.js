import test from "node:test";
import assert from "node:assert/strict";
import { D1TaskStore } from "../src/core/d1TaskStore.js";

function makeDb() {
  const row={task_id:"task-1",actor_id:"actor-1",capability:"PERSONAL_ASSISTANCE",
    status:"NEEDS_INPUT",state_version:1,pending_question:null,interpretation_json:null,
    created_at:1,updated_at:1,last_event_id:null};
  const db={
    prepare(sql) {
      let args=[];
      return {
        bind(...values){args=values;return this;},
        async first(){return sql.includes("SELECT * FROM mrai_tasks")?{...row}:null;},
        async run(){return {meta:{changes:1}};},
        sql, getArgs(){return args;}
      };
    },
    async batch(statements) {
      const update=statements[0],a=update.getArgs();
      row.capability=a[0]??row.capability;row.status=a[1];row.state_version++;
      row.pending_question=null;row.interpretation_json=a[2];row.updated_at=a[3];row.last_event_id=a[4];
      return [{meta:{changes:1}},{meta:{changes:1}}];
    },
    row
  };
  return db;
}

test("task interpretation stores all user-derived context in Vault, not plaintext D1",async()=>{
  const db=makeDb();let vaultBytes;
  const vault={
    async store({data}){vaultBytes=new Uint8Array(data);return {objectId:"vault-context-1"};},
    async read(){return {data:vaultBytes};},
    async delete(){return {deleted:true};}
  };
  const store=new D1TaskStore(db,{vault,clock:()=>10,id:()=>"event-1"});
  const proposal={intent:"Find a job",taskDisposition:"CONTINUE",requestedCapability:"EMPLOYMENT",
    requestedAction:"SEARCH",entities:{name:"Alice Example",city:"Johannesburg"},
    missingInformation:["preferred role"],clarificationQuestion:"What role are you looking for?"};
  const updated=await store.applyInterpretation({taskId:"task-1",actorId:"actor-1",expectedVersion:1,proposal});
  assert.equal(db.row.pending_question,null);
  assert.deepEqual(JSON.parse(db.row.interpretation_json),{contextVaultObjectId:"vault-context-1"});
  assert.equal(JSON.stringify(db.row).includes("Alice Example"),false);
  assert.equal(JSON.stringify(db.row).includes("Johannesburg"),false);
  assert.equal(updated.pendingQuestion,"What role are you looking for?");
  assert.deepEqual(updated.lastInterpretation.entities,proposal.entities);
  assert.equal(new TextDecoder().decode(vaultBytes).includes("Alice Example"),true);
});

test("task interpretation fails closed when Vault is unavailable",async()=>{
  const db=makeDb();const store=new D1TaskStore(db);
  await assert.rejects(store.applyInterpretation({taskId:"task-1",actorId:"actor-1",expectedVersion:1,
    proposal:{intent:"Help",entities:{name:"Alice"},missingInformation:[]}}),
    error=>error.code==="TASK_CONTEXT_VAULT_UNAVAILABLE");
  assert.equal(db.row.state_version,1);
  assert.equal(db.row.interpretation_json,null);
});
