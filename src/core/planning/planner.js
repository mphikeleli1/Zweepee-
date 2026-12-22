/**
 * Pure planner. Accepts only an envelope branded by the interpretation validator.
 * Planning does not mutate journeys, ask for approval, or execute capabilities.
 */
import { isValidatedInterpretation } from '../interpretation/validator.js';

const VALIDATED_PLANS = new WeakSet();

export function isValidatedPlan(value) {
  return value !== null && typeof value === 'object' && VALIDATED_PLANS.has(value);
}

export function planValidatedTasks(validatedInterpretation, registry, options = {}) {
  if (!isValidatedInterpretation(validatedInterpretation)) {
    return { ok: false, code: 'UNVALIDATED_INTERPRETATION' };
  }
  if (!registry || typeof registry.getByIntent !== 'function') {
    return { ok: false, code: 'CAPABILITY_REGISTRY_UNAVAILABLE' };
  }

  const planned = [];
  for (let index = 0; index < validatedInterpretation.tasks.length; index += 1) {
    const task = validatedInterpretation.tasks[index];
    const capability = registry.getByIntent(task.intent);
    if (!capability || capability.availability === 'DISABLED') {
      return {
        ok: false,
        code: 'CAPABILITY_UNAVAILABLE',
        taskId: task.taskId,
        intent: task.intent
      };
    }
    if (!Array.isArray(capability.supportedIntents) ||
        !capability.supportedIntents.includes(task.intent)) {
      return {
        ok: false,
        code: 'CAPABILITY_INTENT_UNSUPPORTED',
        taskId: task.taskId,
        capabilityId: capability.capabilityId,
        intent: task.intent
      };
    }
    const taskId = typeof options.taskIdFactory === 'function'
      ? options.taskIdFactory(index, task)
      : task.taskId;
    if (typeof taskId !== 'string' || !taskId.trim() || taskId.length > 128) {
      return { ok: false, code: 'INVALID_DETERMINISTIC_TASK_ID', taskIndex: index };
    }
    planned.push(Object.freeze({
      taskId,
      order: index,
      intent: task.intent,
      ...(task.workAction ? { workAction: task.workAction } : {}),
      ...(task.workTargetTaskId ? { workTargetTaskId: task.workTargetTaskId } : {}),
      ...(task.workProductDraft ? { workProductDraft: task.workProductDraft } : {}),
      capabilityId: capability.capabilityId,
      availability: capability.availability,
      requiresApproval: capability.requiresApproval,
      featureIds: capability.featureIds,
      evidence: task.evidence,
      entities: task.entities,
      missing: task.missing,
      status: 'PLANNED'
    }));
  }

  const result = Object.freeze({
    ok: true,
    interpretationId: validatedInterpretation.interpretationId,
    journeyDisposition: validatedInterpretation.journey.disposition,
    tasks: Object.freeze(planned)
  });
  VALIDATED_PLANS.add(result);
  return result;
}
