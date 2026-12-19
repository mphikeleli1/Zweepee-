const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
function isSenderFenceFailure(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  const message = typeof error?.message === "string" ? error.message : "";
  return /SENDER_LOCK|SENDER_FENCE|OWNERSHIP|FENCE_MISMATCH/.test(code + " " + message);
}
function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

/**
 * Executes only a previously persisted, task-bound operation.
 * No interpreter or model is reachable from this module.
 */
export function createCore3Executor({ registry, store, now = () => Date.now() }) {
  for (const [name, fn] of Object.entries({
    loadOperation: store?.loadOperation,
    claimOperation: store?.claimOperation,
    completeOperation: store?.completeOperation,
    markOperationUncertain: store?.markOperationUncertain,
    listPreparedOperations: store?.listPreparedOperations,
    listRecoveryRequiredOperations: store?.listRecoveryRequiredOperations,
    promoteExpiredExecutionLeases: store?.promoteExpiredExecutionLeases,
    reconcileCompletedOperation: store?.reconcileCompletedOperation,
    requeueOperationAfterConfirmedNoEffect: store?.requeueOperationAfterConfirmedNoEffect
  })) {
    if (typeof fn !== "function") throw new TypeError("CORE3_EXECUTOR_PORT_REQUIRED:" + name);
  }
  if (!registry || typeof registry.getById !== "function") throw new TypeError("CORE3_EXECUTOR_REGISTRY_REQUIRED");

  return Object.freeze({
    async reconcilePending(limit = 20, scope = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 25 || !isRecord(scope) ||
          typeof scope.actorId !== "string" || !scope.actorId.trim() || scope.actorId.length > 256 ||
          ((scope.provider == null) !== (scope.eventId == null)) ||
          (scope.provider != null && (!["GREEN_API", "META_WEBHOOK"].includes(scope.provider) ||
            typeof scope.eventId !== "string" || !scope.eventId.trim() || scope.eventId.length > 256)) ||
          typeof scope.assertOwned !== "function") {
        throw new Error("CORE3_OPERATION_RECOVERY_LIMIT_OR_ACTOR_SCOPE_INVALID");
      }
      await scope.assertOwned();
      const leaseRecovery = await store.promoteExpiredExecutionLeases(scope);
      const pending = await store.listRecoveryRequiredOperations(limit,scope);
      if (!Array.isArray(pending)) throw new Error("CORE3_OPERATION_RECOVERY_LIST_INVALID");
      const results = [];
      for (const identity of pending) {
        try {
          await scope.assertOwned();
          const operation = await store.loadOperation(identity);
          if (!operation || operation.status !== "RECOVERY_REQUIRED") {
            results.push({ status: "SKIPPED", code: "RECOVERY_OPERATION_NOT_LOADABLE" });
            continue;
          }
          const capability = registry.getById(operation.capabilityId);
          if (!capability || capability.version !== operation.capabilityVersion ||
              typeof capability.reconcile !== "function") {
            results.push({ status: "RECOVERY_REQUIRED", code: "RECONCILER_UNAVAILABLE" });
            continue;
          }
          const context = deepFreeze({
            actorId: identity.actorId,
            task: operation.task,
            request: operation.request,
            operationId: operation.operationId,
            operationKey: identity.operationKey,
            taskHash: operation.taskHash,
            providerReference: operation.providerReference
          });
          const health = await capability.health();
          if (!isRecord(health) || health.ready !== true ||
              await capability.authorize(context) !== true) {
            results.push({ status: "RECOVERY_REQUIRED", code: "RECONCILIATION_GATES_NOT_MET" });
            continue;
          }
          const policy = await capability.policy(context);
          if (!isRecord(policy) || policy.allowed !== true) {
            results.push({ status: "RECOVERY_REQUIRED", code: "RECONCILIATION_POLICY_BLOCKED" });
            continue;
          }
          await scope.assertOwned();
          const outcome = await capability.reconcile(context);
          await scope.assertOwned();
          if (isRecord(outcome) && outcome.status === "COMPLETED" && isRecord(outcome.result)) {
            const saved = await store.reconcileCompletedOperation({
              ...identity, result: outcome.result,
              providerReference: typeof outcome.providerReference === "string"
                ? outcome.providerReference : null
            });
            results.push(saved);
          } else if (isRecord(outcome) && outcome.status === "NOT_EXECUTED" &&
              outcome.noSideEffectConfirmed === true) {
            await scope.assertOwned();
            results.push(await store.requeueOperationAfterConfirmedNoEffect(identity));
          } else {
            results.push({ status: "RECOVERY_REQUIRED", code: "PROVIDER_OUTCOME_STILL_UNKNOWN" });
          }
        } catch (error) {
          // A lost sender lease invalidates the entire actor-scoped recovery pass.
          // Do not disguise it as an operation-local reconciliation failure.
          if (isSenderFenceFailure(error)) throw error;
          results.push({ status: "RECOVERY_REQUIRED", code: "RECONCILIATION_FAILED_CLOSED" });
        }
      }
      return { scanned: pending.length, promotedExpiredLeases:leaseRecovery.promoted, results };
    },

    async dispatchPending(limit = 20, scope = {}) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 25 || !isRecord(scope) ||
          typeof scope.actorId !== "string" || !scope.actorId.trim() || scope.actorId.length > 256 ||
          ((scope.provider == null) !== (scope.eventId == null)) ||
          (scope.provider != null && (!["GREEN_API", "META_WEBHOOK"].includes(scope.provider) ||
            typeof scope.eventId !== "string" || !scope.eventId.trim() || scope.eventId.length > 256)) ||
          typeof scope.assertOwned !== "function") {
        throw new Error("CORE3_OPERATION_DISPATCH_LIMIT_OR_ACTOR_SCOPE_INVALID");
      }
      const storeScope = {
        actorId: scope.actorId,
        ...(scope.provider != null ? { provider: scope.provider, eventId: scope.eventId } : {})
      };
      await scope.assertOwned();
      const pending = await store.listPreparedOperations(limit, storeScope);
      if (!Array.isArray(pending)) throw new Error("CORE3_PREPARED_OPERATION_LIST_INVALID");
      const results = [];
      for (const identity of pending) {
        await scope.assertOwned();
        const result = await this.execute(identity, { assertOwned: scope.assertOwned });
        await scope.assertOwned();
        results.push({ ...identity, ...result });
      }
      return { scanned: pending.length, results };
    },

    async execute({ provider, eventId, actorId, operationKey }, { assertOwned } = {}) {
      if (typeof assertOwned !== "function") throw new Error("CORE3_EXECUTION_SENDER_FENCE_REQUIRED");
      await assertOwned();
      const identity = { provider, eventId, actorId, operationKey };
      const operation = await store.loadOperation(identity);
      if (!operation) throw new Error("CORE3_OPERATION_NOT_FOUND");
      if (operation.status === "COMPLETED") {
        return { status: "COMPLETED", duplicate: true, result: operation.result };
      }
      if (operation.status !== "PREPARED") {
        return { status: operation.status, duplicate: true };
      }

      const capability = registry.getById(operation.capabilityId);
      if (!capability || capability.enabled !== true ||
          capability.version !== operation.capabilityVersion) {
        return { status: "BLOCKED", code: "CAPABILITY_VERSION_UNAVAILABLE" };
      }

      const context = Object.freeze({
        actorId,
        task: deepFreeze(operation.task),
        request: deepFreeze(operation.request),
        operationId: operation.operationId,
        operationKey,
        idempotencyKey: operationKey,
        taskHash: operation.taskHash
      });

      const health = await capability.health();
      if (!isRecord(health) || health.ready !== true) {
        return { status: "BLOCKED", code: health?.code || "CAPABILITY_UNAVAILABLE" };
      }
      if (await capability.authorize(context) !== true) {
        return { status: "BLOCKED", code: "ACTOR_NOT_AUTHORIZED" };
      }
      const policy = await capability.policy(context);
      if (!isRecord(policy) || policy.allowed !== true) {
        return { status: "BLOCKED", code: policy?.code || "POLICY_BLOCKED" };
      }

      await assertOwned();
      const claim = await store.claimOperation(identity, operationKey);
      if (!claim?.claimed) {
        return { status: claim?.status || "NOT_CLAIMED", duplicate: true };
      }

      try {
        await assertOwned();
        const result = await capability.execute(Object.freeze({
          ...context,
          request: deepFreeze(claim.request),
          leaseToken: claim.leaseToken,
          attemptCount: claim.attemptCount,
          startedAt: now()
        }));
        if (!isRecord(result) || result.ok !== true) {
          const reason = isRecord(result) && /^[A-Z0-9_]{1,80}$/.test(String(result.code || ""))
            ? result.code : "CAPABILITY_OUTCOME_NOT_CONFIRMED";
          const recovery = await store.markOperationUncertain({
            ...identity, leaseToken: claim.leaseToken, reason
          });
          return { status: recovery.status, code: reason };
        }
        await assertOwned();
        const completed = await store.completeOperation({
          ...identity,
          leaseToken: claim.leaseToken,
          result,
          providerReference: typeof result.providerReference === "string" ? result.providerReference : null
        });
        return { status: completed.status, taskState: completed.taskState || null };
      } catch (error) {
        try {
          const recovery = await store.markOperationUncertain({
            ...identity,
            leaseToken: claim.leaseToken,
            reason: "CAPABILITY_EXECUTION_OUTCOME_UNKNOWN"
          });
          // Persist uncertainty first, then propagate a lost sender fence so the
          // caller aborts the complete actor pass without retrying the side effect.
          if (isSenderFenceFailure(error)) throw error;
          return { status: recovery.status, code: "CAPABILITY_EXECUTION_OUTCOME_UNKNOWN" };
        } catch (recoveryError) {
          if (isSenderFenceFailure(error)) throw error;
          // If the lease expired, another reconciler must inspect the provider
          // before any retry. Never repeat an operation whose outcome is unknown.
          return { status: "RECOVERY_REQUIRED", code: "EXECUTION_RESULT_NOT_DURABLY_CONFIRMED" };
        }
      }
    }
  });
}
