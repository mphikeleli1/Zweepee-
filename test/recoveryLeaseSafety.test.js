import test from "node:test";
import assert from "node:assert/strict";
import { D1ExecutionStore } from "../src/core/d1ExecutionStore.js";

test("failed recovery payload read releases the exact lease it claimed", async () => {
  const statements=[];
  const db={
    prepare(sql) {
      const statement={sql,values:[],
        bind(...values){this.values=values;return this;},
        async all(){return {results:[{
          attempt_id:"attempt-1",actor_id:"actor-1",task_id:"task-1",plan_id:"plan-1",
          idempotency_key:"idem-1",provider_key:"provider-1",provider_reference:null,
          recovery_attempt_count:0,action:"SUBMIT",target:"target-hash",
          payload_json:JSON.stringify({contextVaultObjectId:"vault-ref"}),
          payload_hash:"payload-hash",state_version:3,capability:"TEST",operation_class:"GENERAL"
        }]}},
        async run(){statements.push({sql:this.sql,values:this.values});return {meta:{changes:1}};}
      };
      return statement;
    },
    async batch(){return [];}
  };
  const store=new D1ExecutionStore(db,{
    clock:()=>1000,id:()=>"lease-owned-by-this-call",
    vault:{async read(){throw new Error("vault unavailable");}}
  });
  await assert.rejects(store.claimRecovery(),/RECOVERY_PAYLOAD_VAULT_READ_FAILED/);
  const release=statements.find(item=>item.sql.includes("SET recovery_lease_token=NULL"));
  assert.ok(release,"the claimed recovery lease must be released");
  assert.deepEqual(release.values.slice(1),["attempt-1","actor-1","lease-owned-by-this-call"]);
});
