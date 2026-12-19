/**
 * Core 2.0 read-only adapter for the existing project operating system.
 *
 * This adapter deliberately exposes only project work queues, delivery
 * calendars and reminder delivery status. It never creates a project, changes
 * a work item, assigns a person, changes a baseline, issues an approval or
 * sends a reminder. The trusted project application service remains
 * responsible for owner/workspace authority checks.
 */
import { getTask, transitionTask } from '../tasks/taskManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const READ_OPERATIONS = Object.freeze({
  workqueue: 'WORK_QUEUE',
  projectworkqueue: 'WORK_QUEUE',
  schedule: 'SCHEDULE_CALENDAR',
  schedulecalendar: 'SCHEDULE_CALENDAR',
  deliverycalendar: 'SCHEDULE_CALENDAR',
  reminderstatus: 'REMINDER_STATUS',
  projectreminderstatus: 'REMINDER_STATUS'
});

function entity(task, type) {
  return Array.isArray(task?.entities)
    ? task.entities.find((item) => item?.type === type)?.value ?? null
    : null;
}

function resolveOperation(task) {
  if (task.intent === 'PROJECT_REMINDER_STATUS') return 'REMINDER_STATUS';
  return READ_OPERATIONS[normalize(entity(task, 'operation'))] || null;
}

export function createProjectManagementReadAdapter({ taskStore, projectService } = {}) {
  if (!taskStore || !projectService ||
      typeof projectService.readWorkQueue !== 'function' ||
      typeof projectService.readScheduleCalendar !== 'function' ||
      typeof projectService.readProjectReminderDeliveryStatus !== 'function') {
    throw new TypeError('Task store and trusted project read service are required');
  }

  async function prepare({ actorId, task, now = Date.now() } = {}) {
    if (!ID.test(actorId || '') || task?.actorId !== actorId ||
        !['PROJECT_MANAGEMENT', 'PROJECT_REMINDER_STATUS'].includes(task?.intent) ||
        task?.capabilityId !== 'work.project-management' || !ID.test(task?.taskId || '')) {
      return fail('INVALID_PROJECT_MANAGEMENT_TASK');
    }
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    const durable = found.task;
    if (durable.actorId !== actorId || durable.taskId !== task.taskId ||
        durable.capabilityId !== 'work.project-management' || durable.intent !== task.intent) {
      return fail('INVALID_PROJECT_MANAGEMENT_TASK');
    }
    if (durable.status === 'PREPARED') {
      const prepared = durable.preparedActionRef;
      if (prepared?.kind !== 'PROJECT_READ_VIEW' || prepared?.readOnly !== true) {
        return fail('PROJECT_READ_VIEW_RECONCILIATION_CONFLICT');
      }
      return { ok: true, outcome: 'PROJECT_READ_VIEW_PREPARED', task: durable, view: prepared, replay: true };
    }
    if (durable.status !== 'PLANNED') return fail('PROJECT_READ_TASK_NOT_STARTABLE');

    const projectId = entity(durable, 'project_id');
    if (!ID.test(projectId || '')) return fail('PROJECT_ID_REQUIRED');
    const operation = resolveOperation(durable);
    if (!operation) return fail('PROJECT_READ_OPERATION_UNSUPPORTED', {
      supportedOperations: ['work_queue', 'schedule_calendar', 'reminder_status']
    });
    if (!Number.isSafeInteger(now) || now < 0) return fail('PROJECT_READ_CLOCK_INVALID');

    let result;
    try {
      if (operation === 'WORK_QUEUE') {
        result = await projectService.readWorkQueue({ actorId, projectId });
      } else if (operation === 'SCHEDULE_CALENDAR') {
        result = await projectService.readScheduleCalendar({
          actorId, projectId, timeZone: 'Africa/Johannesburg',
          windowStartAt: Math.max(0, now - 30 * 24 * 60 * 60 * 1000),
          windowEndAt: now + 90 * 24 * 60 * 60 * 1000
        });
      } else {
        result = await projectService.readProjectReminderDeliveryStatus({ actorId, projectId });
      }
    } catch (_) {
      return fail('PROJECT_READ_SERVICE_UNAVAILABLE', { retrySafe: true });
    }
    if (result?.ok !== true) return fail(result?.code || 'PROJECT_READ_FAILED', {
      retrySafe: result?.retrySafe === true
    });

    const view = {
      kind: 'PROJECT_READ_VIEW',
      operation,
      project: result.project || null,
      data: operation === 'WORK_QUEUE' ? result.queue
        : operation === 'SCHEDULE_CALENDAR' ? result.calendar : result.status || result,
      readOnly: true,
      externalActionsPerformed: false,
      preparedAt: now
    };
    const saved = await transitionTask(taskStore, {
      actorId, taskId: durable.taskId, expectedVersion: durable.version,
      nextStatus: 'PREPARED', patch: { preparedActionRef: view }
    }, now);
    if (!saved.ok) return fail('PROJECT_READ_VIEW_STATE_SYNC_PENDING', {
      reason: saved.code, retrySafe: true
    });
    return { ok: true, outcome: 'PROJECT_READ_VIEW_PREPARED', task: saved.task, view: saved.task.preparedActionRef };
  }

  return Object.freeze({
    capabilityId: 'work.project-management',
    supportedIntents: Object.freeze(['PROJECT_MANAGEMENT', 'PROJECT_REMINDER_STATUS']),
    start: prepare,
    async advance() { return fail('PROJECT_READ_VIEW_HAS_NO_ANSWER_STEP'); },
    async reconcile({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.capabilityId !== 'work.project-management' ||
          !['PROJECT_MANAGEMENT', 'PROJECT_REMINDER_STATUS'].includes(found.task.intent) ||
          found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'PROJECT_READ_VIEW' ||
          found.task.preparedActionRef?.readOnly !== true) {
        return fail('PROJECT_READ_VIEW_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'PROJECT_READ_VIEW_PREPARED', task: found.task,
        view: found.task.preparedActionRef, replay: true };
    }
  });
}
