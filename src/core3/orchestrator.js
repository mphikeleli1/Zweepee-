/**
 * Core 3.0 — single-authority inbound orchestration boundary.
 *
 * This module has no provider, Worker, database, or AI SDK dependencies.
 * Interpretation is untrusted input. Only validated plans reach deterministic
 * capability handlers. A complete multi-intent plan is validated before any
 * handler is called. Side effects require an approval bound to the exact task.
 */
const text = (value, max = 4000) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

const isRecord = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function isSafeJson(value, depth = 0) {
  if (depth > 8) return false;
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return value.length <= 4000;
  if (Array.isArray(value)) return value.length <= 100 && value.every(item => isSafeJson(item, depth + 1));
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  return keys.length <= 100 && keys.every(key =>
    !['__proto__', 'prototype', 'constructor'].includes(key) &&
    key.length <= 128 && isSafeJson(value[key], depth + 1));
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function validateIdentity(event) {
  if (!isRecord(event) ||
      !text(event.actorId, 256) ||
      !text(event.provider, 64) ||
      !text(event.eventId, 256) ||
      !Number.isFinite(event.receivedAt) ||
      event.receivedAt <= 0 ||
      !isRecord(event.message)) return false;
  const kind = event.message.kind;
  if (!['TEXT', 'VOICE_TRANSCRIPT', 'IMAGE', 'DOCUMENT', 'LOCATION', 'BUTTON', 'INTERACTIVE'].includes(kind)) return false;
  return true;
}

function validateInterpretation(result, messageText, registry, minimumConfidence) {
  if (!isRecord(result) || !Array.isArray(result.tasks) || result.tasks.length > 12) {
    return fail('INTERPRETATION_SCHEMA_INVALID');
  }
  const disposition = result.journey?.disposition ?? 'NONE';
  if (!['NONE', 'ANSWER', 'HELP', 'UNCLEAR'].includes(disposition)) {
    return fail('JOURNEY_DISPOSITION_INVALID');
  }
  if (disposition === 'ANSWER' && result.tasks.length !== 0) {
    return fail('JOURNEY_ANSWER_MUST_NOT_MIX_WITH_NEW_TASKS');
  }
  if (disposition === 'HELP' && result.tasks.length !== 0) {
    return fail('JOURNEY_HELP_MUST_NOT_ADVANCE_OR_DISPATCH_TASKS');
  }
  if (disposition === 'UNCLEAR') {
    return { ok: true, disposition, tasks: [], clarification: text(result.clarifyingQuestion, 500) };
  }

  const tasks = [];
  for (let index = 0; index < result.tasks.length; index += 1) {
    const proposed = result.tasks[index];
    if (!isRecord(proposed)) return fail('TASK_SCHEMA_INVALID', { index });
    const intent = text(proposed.intent, 100);
    const evidence = text(proposed.evidence, 1000);
    const confidence = Number(proposed.confidence);
    if (!intent || !evidence || !messageText.includes(evidence) ||
        !Number.isFinite(confidence) || confidence < minimumConfidence || confidence > 1 ||
        !isRecord(proposed.entities ?? {}) || !isSafeJson(proposed.entities ?? {})) {
      return fail('TASK_EVIDENCE_OR_CONFIDENCE_INVALID', { index, intent: intent || null });
    }
    const capability = registry.getByIntent(intent);
    if (!capability || capability.availability !== 'LIVE_VERIFIED' ||
        !Array.isArray(capability.supportedIntents) ||
        !capability.supportedIntents.includes(intent) ||
        typeof capability.validateTask !== 'function' ||
        typeof capability.schemaVersion !== 'string' || !capability.schemaVersion) {
      return fail('CAPABILITY_NOT_AVAILABLE', { index, intent });
    }
    const validatedEntities = capability.validateTask(proposed.entities ?? {});
    if (!validatedEntities?.ok || !isRecord(validatedEntities.value) || !isSafeJson(validatedEntities.value)) {
      return fail('CAPABILITY_INPUT_SCHEMA_REJECTED', { index, intent });
    }
    const handler = registry.getHandler(intent);
    if (!handler || typeof handler.prepare !== 'function' ||
        typeof handler.execute !== 'function') {
      return fail('DETERMINISTIC_HANDLER_MISSING', { index, intent });
    }
    tasks.push(Object.freeze({
      index, intent, evidence, confidence,
      entities: deepFreeze({ ...validatedEntities.value }),
      capabilityId: capability.capabilityId,
      capabilitySchemaVersion: capability.schemaVersion,
      requiresApproval: capability.requiresApproval === true,
      handler
    }));
  }
  return { ok: true, disposition, tasks,
    clarification: text(result.clarifyingQuestion, 500) };
}

/**
 * Required ports:
 * - interpreter.interpret(event, context): structured proposal only
 * - registry.getByIntent(intent), registry.getHandler(intent)
 * - ledger.claim(identity), ledger.savePlan(identity, plan), ledger.finish(identity, result)
 * - approvals.consumeExactBatch([{actorId, approvalId, taskHash, now}]) atomically
 *
 * Handler contract:
 * - prepare({actorId, task, context}) is side-effect free
 * - execute({actorId, task, prepared, context}) is deterministic and idempotent
 */
export function createCore3Runtime({
  interpreter,
  registry,
  ledger,
  approvals,
  clock = () => Date.now(),
  minimumConfidence = 0.78
} = {}) {
  if (!interpreter || typeof interpreter.interpret !== 'function' ||
      !registry || typeof registry.getByIntent !== 'function' ||
      typeof registry.getHandler !== 'function' ||
      !ledger || typeof ledger.claim !== 'function' ||
      typeof ledger.savePlan !== 'function' ||
      typeof ledger.finish !== 'function' ||
      !approvals || typeof approvals.consumeExactBatch !== 'function') {
    throw new TypeError('Core 3.0 requires interpreter, registry, durable ledger and exact-approval ports');
  }
  if (!Number.isFinite(minimumConfidence) || minimumConfidence < 0 || minimumConfidence > 1) {
    throw new TypeError('minimumConfidence must be between 0 and 1');
  }

  async function handle(event, context = {}) {
    if (!validateIdentity(event)) return fail('INBOUND_EVENT_INVALID');
    const messageHash = await sha256(JSON.stringify(event.message));
    const baseIdentity = {
      actorId: text(event.actorId, 256),
      provider: text(event.provider, 64),
      eventId: text(event.eventId, 256),
      messageHash
    };
    let claim;
    try { claim = await ledger.claim(baseIdentity); }
    catch (_) { return fail('INBOUND_CLAIM_UNAVAILABLE', { retrySafe: true }); }
    if (!claim?.ok) {
      if (claim?.duplicate && claim.result) return { ...claim.result, duplicate: true };
      return fail(claim?.code || 'INBOUND_CLAIM_UNAVAILABLE', { retrySafe: true });
    }
    const identity = Object.freeze({ ...baseIdentity, claimToken: claim.token });

    const messageText = text(event.message.text || event.message.transcriptText || event.message.extractedText, 12000);
    let interpretation;
    try {
      interpretation = await interpreter.interpret(event, {
        actorId: identity.actorId,
        activeJourney: context.activeJourney ?? null,
        messageIsUntrustedData: true,
        instruction: 'Classify and extract only. Never answer, execute, approve, or invent.'
      });
    } catch (_) {
      const result = fail('INTERPRETATION_FAILED_CLOSED', { retrySafe: true });
      await ledger.finish(identity, result);
      return result;
    }
    if (!interpretation?.ok) {
      const result = fail('INTERPRETATION_FAILED_CLOSED', { retrySafe: true });
      await ledger.finish(identity, result);
      return result;
    }

    if (!messageText && event.message.kind !== 'TEXT' && event.message.kind !== 'VOICE_TRANSCRIPT') {
      const result = { ok: true, outcome: 'CLARIFICATION_REQUIRED',
        question: 'I need the message content in readable form before I can safely act on it.' };
      await ledger.finish(identity, result);
      return result;
    }
    const validated = validateInterpretation(
      interpretation.value, messageText, registry, minimumConfidence
    );
    if (!validated.ok) {
      await ledger.finish(identity, validated);
      return validated;
    }
    if (validated.disposition === 'UNCLEAR') {
      const result = { ok: true, outcome: 'CLARIFICATION_REQUIRED',
        question: validated.clarification || 'Could you clarify what you would like me to do?' };
      await ledger.finish(identity, result);
      return result;
    }
    if (validated.disposition === 'HELP' || validated.disposition === 'ANSWER') {
      if (!context.journeyPort || typeof context.journeyPort[validated.disposition.toLowerCase()] !== 'function') {
        const result = fail('JOURNEY_PORT_UNAVAILABLE', { retrySafe: true });
        await ledger.finish(identity, result);
        return result;
      }
      const result = await context.journeyPort[validated.disposition.toLowerCase()]({
        actorId: identity.actorId, journey: context.activeJourney,
        answer: interpretation.value.journey?.answer ?? null, event
      });
      await ledger.finish(identity, result);
      return result;
    }

    // Prepare every task first. No execute() call is allowed until the entire
    // multi-intent plan has been validated, prepared and durably recorded.
    const preparedTasks = [];
    for (const task of validated.tasks) {
      let prepared;
      try {
        prepared = await task.handler.prepare({ actorId: identity.actorId, task, context });
      } catch (_) {
        const result = fail('TASK_PREPARATION_FAILED', { taskIndex: task.index, retrySafe: true });
        await ledger.finish(identity, result);
        return result;
      }
      if (!prepared?.ok) {
        const result = fail(prepared?.code || 'TASK_PREPARATION_FAILED', {
          taskIndex: task.index, retrySafe: prepared?.retrySafe === true
        });
        await ledger.finish(identity, result);
        return result;
      }
      const taskHash = await sha256(JSON.stringify({
        version: 1, actorId: identity.actorId, provider: identity.provider,
        eventId: identity.eventId, capabilityId: task.capabilityId,
        capabilitySchemaVersion: task.capabilitySchemaVersion,
        intent: task.intent, entities: task.entities, prepared: prepared.value ?? null
      }));
      preparedTasks.push({ task, prepared: prepared.value ?? null, taskHash });
    }

    const plan = {
      version: 1,
      actorId: identity.actorId,
      provider: identity.provider,
      eventId: identity.eventId,
      createdAt: clock(),
      tasks: preparedTasks.map(({ task, prepared, taskHash }) => ({
        index: task.index, intent: task.intent, capabilityId: task.capabilityId,
        capabilitySchemaVersion: task.capabilitySchemaVersion,
        evidence: task.evidence, entities: task.entities,
        prepared, taskHash, requiresApproval: task.requiresApproval
      }))
    };
    const saved = await ledger.savePlan(identity, plan);
    if (!saved?.ok) {
      const result = fail('DURABLE_PLAN_SAVE_FAILED', { retrySafe: true });
      await ledger.finish(identity, result);
      return result;
    }

    // Approval is a plan-wide precondition. Never execute task 1 while task 2
    // is still awaiting approval. Consumption must be one atomic DB operation.
    const protectedTasks = preparedTasks.filter(item => item.task.requiresApproval);
    const approvalRequests = [];
    const approvalNow = clock();
    for (const item of protectedTasks) {
      const approvalId = text(context.approvalIds?.[item.task.index], 256);
      if (!approvalId) {
        const result = { ok: true, outcome: 'AWAITING_APPROVAL',
          planId: saved.planId ?? null,
          tasks: preparedTasks.map(entry => ({
            index: entry.task.index, intent: entry.task.intent,
            status: entry.task.requiresApproval ? 'AWAITING_EXACT_APPROVAL' : 'BLOCKED_BY_PLAN_APPROVAL',
            taskHash: entry.task.requiresApproval ? entry.taskHash : undefined
          })) };
        await ledger.finish(identity, result);
        return result;
      }
      approvalRequests.push({ actorId: identity.actorId, approvalId,
        taskHash: item.taskHash, now: approvalNow });
    }
    if (approvalRequests.length) {
      let consumed;
      try { consumed = await approvals.consumeExactBatch(approvalRequests); }
      catch (_) { consumed = fail('APPROVAL_STORE_UNAVAILABLE'); }
      if (!consumed?.ok) {
        const result = fail(consumed?.code || 'APPROVAL_BATCH_REJECTED', { retrySafe: true });
        await ledger.finish(identity, result);
        return result;
      }
    }

    const outcomes = [];
    for (const item of preparedTasks) {
      let executed;
      try {
        executed = await item.task.handler.execute({
          actorId: identity.actorId, task: item.task,
          prepared: item.prepared, context, idempotencyKey: item.taskHash
        });
      } catch (_) {
        executed = { ok: false, code: 'EXECUTION_OUTCOME_UNCERTAIN', retrySafe: false };
      }
      outcomes.push({
        index: item.task.index, intent: item.task.intent,
        status: executed?.ok ? 'COMPLETED' : 'OUTCOME_UNCERTAIN',
        result: executed?.ok ? (executed.value ?? null) : null,
        code: executed?.ok ? null : (executed?.code || 'EXECUTION_OUTCOME_UNCERTAIN')
      });
      if (!executed?.ok) {
        for (const remaining of preparedTasks.slice(item.task.index + 1)) {
          outcomes.push({ index: remaining.task.index, intent: remaining.task.intent,
            status: 'NOT_EXECUTED_AFTER_UNCERTAIN_OUTCOME' });
        }
        break;
      }
    }
    const result = { ok: true, outcome: 'PLAN_PROCESSED',
      planId: saved.planId ?? null, tasks: outcomes };
    await ledger.finish(identity, result);
    return result;
  }

  return Object.freeze({ handle });
}
