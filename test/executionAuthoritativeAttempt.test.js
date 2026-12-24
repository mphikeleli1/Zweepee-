import test from "node:test";
import assert from "node:assert/strict";
import { executeApprovedAction } from "../src/core/execution.js";

test("execution and receipt verification use task identity returned by Core", async () => {
  const authoritative = {
    attemptId: "attempt-1", planId: "plan-1", actorId: "actor-1",
    taskId: "task-authoritative", providerKey: "provider-1",
    action: "SUBMIT", target: "official-target",
    payload: { value: "approved" }, payloadHash: "hash-1",
    stateVersion: 4, idempotencyKey: "idem-1"
  };
  let verifiedPlan;
  let completedActor;
  const store = {
    async beginExecution() { return authoritative; },
    async completeVerified(args) { completedActor = args.actorId; return { status: "COMPLETED" }; }
  };
  const adapter = {
    providerKey: "provider-1",
    async execute(args) {
      assert.equal(args.target, "official-target");
      assert.deepEqual(args.payload, { value: "approved" });
      return { status: "succeeded", receipt: { receiptId: "receipt-1" } };
    },
    async verifyReceipt(_receipt, { plan }) {
      verifiedPlan = plan;
      return { verified: true, providerReference: "provider-ref-1" };
    }
  };
  const result = await executeApprovedAction({
    store,
    plan: { planId: "plan-1", actorId: "actor-1", taskId: "caller-forged-task", providerKey: "provider-1" },
    approvalId: "approval-1", idempotencyKey: "idem-1", adapter
  });
  assert.equal(verifiedPlan.taskId, "task-authoritative");
  assert.equal(verifiedPlan.actorId, "actor-1");
  assert.notEqual(verifiedPlan.taskId, "caller-forged-task");
  assert.equal(completedActor, "actor-1");
  assert.equal(result.status, "COMPLETED");
});


test("execution requires the approved task to remain the active conversation task",async()=>{
  const {store,db,plan,approval}=harness();
  db.activeTaskId="different-task";
  await assert.rejects(store.beginExecution({planId:plan.planId,actorId:plan.actorId,
    approvalId:approval.approvalId,idempotencyKey:"inactive-task"}),error=>
      error.code==="EXECUTION_POLICY_OR_STATE_REJECTED");
  assert.equal(db.attempts.length,0);
});
