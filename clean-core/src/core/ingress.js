import { validateInterpretation } from './interpretation.js';
import { createTask } from './taskLifecycle.js';

const isText = (value) => typeof value === 'string' && value.trim().length > 0;

export function createCoreIngress({ interpret, taskRepository, idFactory, clock = () => Date.now() }) {
  if (typeof interpret !== 'function' ||
      !taskRepository || typeof taskRepository.create !== 'function' ||
      typeof idFactory !== 'function' || typeof clock !== 'function') {
    throw new TypeError('CORE_INGRESS_DEPENDENCIES_INVALID');
  }

  return Object.freeze({
    async handleFreeformMessage({ actorId, message, inboundEventId }) {
      if (!isText(actorId) || !isText(message) || !isText(inboundEventId)) {
        return { ok: false, code: 'INBOUND_MESSAGE_INVALID' };
      }

      let raw;
      try {
        raw = await interpret({ actorId, message: message.trim(), inboundEventId });
      } catch {
        return { ok: false, code: 'INTERPRETATION_UNAVAILABLE', safeToRetry: true };
      }

      const checked = validateInterpretation(raw);
      if (!checked.ok || checked.interpretation.confidence === 'LOW') {
        return {
          ok: true,
          disposition: 'CLARIFY',
          code: checked.ok ? 'INTERPRETATION_CONFIDENCE_TOO_LOW' : checked.code,
          response: 'I could not identify the request reliably. Please describe what you want to do.'
        };
      }

      const task = createTask({
        taskId: idFactory(),
        actorId,
        intent: checked.interpretation.intent,
        interpretation: checked.interpretation,
        now: clock()
      });
      if (!task.ok) return task;

      try {
        const saved = await taskRepository.create(task.task);
        if (!saved) return { ok: false, code: 'TASK_PERSISTENCE_FAILED', safeToRetry: true };
      } catch {
        return { ok: false, code: 'TASK_PERSISTENCE_FAILED', safeToRetry: true };
      }

      return {
        ok: true,
        disposition: task.task.status === 'NEEDS_CLARIFICATION' ? 'CLARIFY' : 'TASK_READY',
        task: task.task,
        response: task.task.pendingQuestion
          || (task.task.status === 'NEEDS_CLARIFICATION'
            ? 'I need a little more information before proceeding.'
            : 'I have understood your request and prepared the next step for review.')
      };
    }
  });
}
