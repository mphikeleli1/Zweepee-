/**
 * Core 2.0 owner-scoped personal-profile read adapter.
 * Only exposes a deliberately small set of the user's own non-secret profile
 * fields. Profile writes and sensitive identifiers remain disabled.
 */
import { getTask, transitionTask } from '../tasks/taskManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const READ_OPERATIONS = new Set([
  'showprofile', 'viewprofile', 'myprofile', 'profiledetails',
  'showmyprofile', 'viewmyprofile', 'showpersonaldetails'
]);

function operationOf(task) {
  const entity = Array.isArray(task?.entities)
    ? task.entities.find((item) => item?.type === 'operation')
    : null;
  const value = normalize(entity?.value);
  return READ_OPERATIONS.has(value) ? 'SHOW_PERSONAL_PROFILE' : null;
}

function renderProfile(profile) {
  if (!profile) return 'You do not have a saved personal profile yet. Nothing has been changed.';
  const lines = ['Your saved personal profile (details you supplied):'];
  if (typeof profile.name === 'string' && profile.name.trim()) lines.push('Name: ' + profile.name.trim());
  if (typeof profile.address === 'string' && profile.address.trim()) lines.push('Location: ' + profile.address.trim());
  if (typeof profile.preferredLanguage === 'string' && profile.preferredLanguage.trim()) {
    lines.push('Preferred language: ' + profile.preferredLanguage.trim());
  }
  if (typeof profile.preferences === 'string' && profile.preferences.trim()) {
    lines.push('Preferences: ' + profile.preferences.trim().slice(0, 500));
  }
  if (lines.length === 1) lines.push('No basic profile details have been supplied yet.');
  lines.push('', 'Sensitive identifiers and private career records are not displayed here.');
  return lines.join('\n');
}

export function createPersonalProfileReadAdapter({ taskStore, env } = {}) {
  if (!taskStore || !env) throw new TypeError('Task store and environment are required');

  async function prepare({ actorId, task, now = Date.now() } = {}) {
    if (!actorId || task?.actorId !== actorId || task?.capabilityId !== 'profile.personal_details' ||
        task?.intent !== 'PROFILE_MANAGEMENT' || !task?.taskId) {
      return fail('INVALID_PERSONAL_PROFILE_TASK');
    }
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.actorId !== actorId || found.task.taskId !== task.taskId ||
        found.task.capabilityId !== 'profile.personal_details' ||
        found.task.intent !== 'PROFILE_MANAGEMENT') {
      return fail('INVALID_PERSONAL_PROFILE_TASK');
    }
    if (found.task.status === 'PREPARED') {
      if (found.task.preparedActionRef?.kind !== 'PERSONAL_PROFILE_READ_VIEW' ||
          found.task.preparedActionRef?.readOnly !== true) {
        return fail('PERSONAL_PROFILE_VIEW_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'PERSONAL_PROFILE_READ_VIEW_PREPARED',
        task: found.task, view: found.task.preparedActionRef, readOnly: true, replay: true };
    }
    if (found.task.status !== 'PLANNED') return fail('PERSONAL_PROFILE_TASK_NOT_STARTABLE');
    if (!env.USERS_KV || typeof env.USERS_KV.get !== 'function') {
      return fail('PERSONAL_PROFILE_STORAGE_UNAVAILABLE', { retrySafe: true });
    }
    const operation = operationOf(found.task);
    if (!operation) return fail('PERSONAL_PROFILE_OPERATION_NOT_YET_SUPPORTED', {
      supportedReadOperations: [...READ_OPERATIONS]
    });
    let profile;
    try {
      const raw = await env.USERS_KV.get('users:' + actorId);
      profile = raw ? JSON.parse(raw) : null;
      if (profile !== null && (!profile || typeof profile !== 'object' || Array.isArray(profile))) {
        return fail('PERSONAL_PROFILE_RECORD_INVALID');
      }
    } catch (_) {
      return fail('PERSONAL_PROFILE_READ_FAILED', { retrySafe: true });
    }
    const text = renderProfile(profile);
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: { preparedActionRef: {
        kind: 'PERSONAL_PROFILE_READ_VIEW', operation, text, readOnly: true,
        source: 'USERS_KV:users:' + actorId, preparedAt: now
      } }
    }, now);
    if (!saved.ok) return fail('PERSONAL_PROFILE_VIEW_STATE_SYNC_PENDING', {
      reason: saved.code, retrySafe: true
    });
    return { ok: true, outcome: 'PERSONAL_PROFILE_READ_VIEW_PREPARED',
      task: saved.task, view: saved.task.preparedActionRef, readOnly: true };
  }

  return Object.freeze({
    capabilityId: 'profile.personal_details',
    supportedIntents: Object.freeze(['PROFILE_MANAGEMENT']),
    start: prepare,
    async advance() { return fail('PERSONAL_PROFILE_READ_VIEW_HAS_NO_ANSWER_STEP'); },
    async reconcile({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'PERSONAL_PROFILE_READ_VIEW') {
        return fail('PERSONAL_PROFILE_VIEW_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'PERSONAL_PROFILE_READ_VIEW_PREPARED',
        task: found.task, view: found.task.preparedActionRef, readOnly: true, replay: true };
    }
  });
}
