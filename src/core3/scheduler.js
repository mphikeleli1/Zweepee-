/**
 * Advances only durable, dependency-ready Core 3 tasks.
 * Approval requests are task-hash-bound; execution is delegated to the
 * separate deterministic executor/outbox.
 */
export function createCore3Scheduler({ store, executor, now = () => Date.now() } = {}) {
  for (const [name,fn] of Object.entries({
    listRunnableTasks:store?.listRunnableTasks,
    createApproval:store?.createApproval,
    markTaskReady:store?.markTaskReady,
    createOperation:store?.createOperation
  })) {
    if (typeof fn!=="function") throw new TypeError("CORE3_SCHEDULER_PORT_REQUIRED:"+name);
  }
  if (typeof executor?.dispatchPending!=="function") {
    throw new TypeError("CORE3_SCHEDULER_EXECUTOR_REQUIRED");
  }

  return Object.freeze({
    async advance(input=25) {
      const options=typeof input==="number"?{limit:input}:input;
      const limit=options?.limit ?? 25;
      const scope={
        ...(options?.actorId!=null?{actorId:options.actorId}:{}),
        ...(options?.provider!=null?{provider:options.provider}:{}),
        ...(options?.eventId!=null?{eventId:options.eventId}:{})
      };
      const assertOwned=options?.assertOwned;
      if (typeof assertOwned !== "function") throw new Error("CORE3_SCHEDULER_SENDER_FENCE_REQUIRED");
      if (!Number.isSafeInteger(limit) || limit<1 || limit>100 || !scope.actorId ||
          (scope.eventId!=null && (!scope.provider || !scope.actorId)) ||
          (scope.provider!=null && scope.eventId==null)) {
        throw new Error("CORE3_SCHEDULER_LIMIT_OR_SCOPE_INVALID");
      }
      await assertOwned();
      const tasks=await store.listRunnableTasks(limit,scope);
      if (!Array.isArray(tasks)) throw new Error("CORE3_RUNNABLE_TASKS_INVALID");
      const staged=[];
      for (const item of tasks) {
        const event={provider:item.provider,eventId:item.eventId,actorId:item.actorId};
        try {
          await assertOwned();
          if (item.requiresApproval && item.approvalStatus!=="CONSUMED") {
            await assertOwned();
            const approval=await store.createApproval(event,item.taskId,now()+15*60*1000);
            if (!approval || !safeId(approval.approvalId) ||
                approval.taskHash!==item.taskHash ||
                !Number.isSafeInteger(approval.expiresAt) || approval.expiresAt<=now()) {
              throw new Error("CORE3_SCHEDULER_APPROVAL_BINDING_INVALID");
            }
            staged.push({
              taskId:item.taskId,status:"AWAITING_APPROVAL",
              approvalId:approval.approvalId,taskHash:approval.taskHash,
              expiresAt:approval.expiresAt,task:item.task
            });
            continue;
          }
          await assertOwned();
          const ready=await store.markTaskReady(event,item.taskId,item.requiresApproval?item.approvalId:null);
          if (ready.status!=="READY") {
            staged.push({taskId:item.taskId,status:ready.status,code:ready.code||null});
            continue;
          }
          await assertOwned();
          const operation=await store.createOperation(event,{
            taskId:item.taskId,capabilityId:item.capabilityId,
            approvalId:item.requiresApproval?item.approvalId:null
          });
          if (!operation || !/^[a-f0-9]{64}$/.test(String(operation.operationKey || ""))) {
            throw new Error("CORE3_SCHEDULER_OPERATION_KEY_INVALID");
          }
          staged.push({taskId:item.taskId,status:"PREPARED",operationKey:operation.operationKey});
        } catch (error) {
          const failureCode = typeof error?.code === "string" && /^CORE3_[A-Z0-9_]+$/.test(error.code)
            ? error.code
            : typeof error?.message === "string" && /^CORE3_[A-Z0-9_]+$/.test(error.message)
              ? error.message
              : "TASK_STAGING_FAILED";
          // Losing the actor's lease/fence is not a task-local failure. Stop the
          // whole pass immediately so no later task can run under stale ownership.
          if (/SENDER_LOCK|SENDER_FENCE|OWNERSHIP|FENCE_MISMATCH/.test(failureCode)) throw error;
          staged.push({taskId:item.taskId,status:"BLOCKED",code:failureCode});
        }
      }
      await assertOwned();
      const dispatched=await executor.dispatchPending(Math.min(limit,25),{...scope,assertOwned});
      return {scanned:tasks.length,staged,dispatched};
    }
  });
}
