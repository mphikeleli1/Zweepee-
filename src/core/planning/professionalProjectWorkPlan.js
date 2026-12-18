/**
 * Explicit bridge from profession-adaptive operating profiles into the
 * persistent universal project aggregate.
 *
 * Planning is side-effect free. Persistence is a separate operation requiring
 * explicit owner confirmation and the trusted D1 project application service.
 * This module does not interpret natural language, grant permissions, or
 * execute external integrations.
 */
import { buildProfessionalOperatingBlueprint } from './professionalOperatingProfiles.js';

const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const validVersion = (value) => Number.isSafeInteger(value) && value >= 1;

export function buildProfessionalProjectWorkPlan({
  profileId, practiceModel, practiceName = null, projectId,
  actorId, commandIdPrefix
} = {}) {
  if (![projectId, actorId, commandIdPrefix].every((value) => ID.test(value || ''))) {
    return { ok: false, code: 'PROFESSIONAL_PROJECT_PLAN_INPUT_INVALID' };
  }
  const blueprint = buildProfessionalOperatingBlueprint({
    profileId, practiceModel, practiceName
  });
  if (!blueprint.ok) return blueprint;

  const workItemIdByStream = new Map(blueprint.workstreams.map((stream) => [
    stream.id, `${commandIdPrefix}-wi-${stream.id.replace(/[^A-Za-z0-9:_-]/g, '-')}`
  ]));
  const workItems = blueprint.workstreams.map((stream) => {
    const suffix = stream.id.replace(/[^A-Za-z0-9:_-]/g, '-');
    return {
      workstreamId: stream.id,
      requiresReview: stream.requiresReview === true,
      commandId: `${commandIdPrefix}-${suffix}`,
      workItemId: `${commandIdPrefix}-wi-${suffix}`,
      type: 'WORK_PACKAGE',
      title: stream.name,
      description: `Professional workstream: ${stream.name}. Records: ${stream.records.join(', ')}. Actions: ${stream.actions.join(', ')}.`,
      ownerActorId: actorId,
      dependsOn: (stream.dependsOn || []).map((dependencyId) => workItemIdByStream.get(dependencyId) || null),
      acceptanceCriteria: [
        `Required records are identified and maintained: ${stream.records.join(', ')}.`,
        `Workflow actions are tracked: ${stream.actions.join(', ')}.`,
        'Outstanding decisions, blockers and accountable owners are recorded.'
      ]
    };
  });

  if (workItems.some((item) => !ID.test(item.commandId) || !ID.test(item.workItemId) ||
      item.dependsOn.some((dependencyId) => !ID.test(dependencyId)))) {
    return { ok: false, code: 'PROFESSIONAL_PROJECT_PLAN_IDENTIFIER_TOO_LONG' };
  }

  return {
    ok: true,
    mode: 'PERSISTENCE_PROPOSAL',
    projectId,
    actorId,
    profileId: blueprint.profileId,
    profession: blueprint.profession,
    practiceModel: blueprint.practiceModel,
    practiceName: blueprint.practiceName,
    setupAreas: blueprint.setupAreas,
    dataClasses: blueprint.dataClasses,
    optionalIntegrations: blueprint.optionalIntegrations,
    professionalBoundaries: blueprint.professionalBoundaries,
    workItems,
    requiresOwnerConfirmation: true,
    externalActionsPerformed: false
  };
}

/**
 * Persist a previously reviewed work plan as typed project commands.
 *
 * The project service re-reads the project and independently authorises every
 * command. Commands are version-bound and idempotent; a partial failure is
 * returned with the exact completed count so the same plan can be safely
 * retried using the same commandIdPrefix.
 */
export async function applyProfessionalProjectWorkPlan({
  projectService, plan, expectedProjectVersion, ownerConfirmed = false
} = {}) {
  if (ownerConfirmed !== true) {
    return { ok: false, code: 'PROFESSIONAL_PROJECT_OWNER_CONFIRMATION_REQUIRED' };
  }
  if (!projectService || typeof projectService.applyCommand !== 'function' ||
      !plan || plan.ok !== true || plan.mode !== 'PERSISTENCE_PROPOSAL' ||
      !ID.test(plan.projectId || '') || !ID.test(plan.actorId || '') ||
      !ID.test(plan.profileId || '') || !Array.isArray(plan.workItems) ||
      plan.workItems.length === 0 || !validVersion(expectedProjectVersion)) {
    return { ok: false, code: 'PROFESSIONAL_PROJECT_APPLY_INPUT_INVALID' };
  }

  let version = expectedProjectVersion;
  let completed = 0;
  const results = [];
  const persistedWorkItemIds = new Set();
  for (const item of plan.workItems) {
    if (!ID.test(item.commandId || '') || !ID.test(item.workItemId || '') ||
        !ID.test(item.ownerActorId || '') || typeof item.title !== 'string' ||
        !item.title.trim() || item.type !== 'WORK_PACKAGE' ||
        !Array.isArray(item.dependsOn) || !Array.isArray(item.acceptanceCriteria) ||
        item.dependsOn.some((dependencyId) => !persistedWorkItemIds.has(dependencyId))) {
      return { ok: false, code: 'PROFESSIONAL_PROJECT_PLAN_ITEM_INVALID', completed, results };
    }
    let result;
    try {
      result = await projectService.applyCommand({
        actorId: plan.actorId,
        projectId: plan.projectId,
        command: {
          commandId: item.commandId,
          type: 'WORK_ITEM_CREATE',
          expectedVersion: version,
          workItem: {
            workItemId: item.workItemId,
            type: item.type,
            title: item.title,
            description: item.description,
            workstreamId: item.workstreamId,
            ownerActorId: item.ownerActorId,
            dueAt: null,
            dependsOn: item.dependsOn,
            requiresReview: item.requiresReview === true,
            acceptanceCriteria: item.acceptanceCriteria
          }
        }
      });
    } catch (_) {
      return { ok: false, code: 'PROFESSIONAL_PROJECT_PERSISTENCE_UNAVAILABLE',
        completed, results, retrySafe: true };
    }
    if (result?.ok !== true || !validVersion(result.project?.version)) {
      return {
        ok: false,
        code: result?.code || 'PROFESSIONAL_PROJECT_WORK_ITEM_NOT_PERSISTED',
        completed,
        results,
        retrySafe: result?.retrySafe === true
      };
    }
    version = result.project.version;
    completed += 1;
    persistedWorkItemIds.add(item.workItemId);
    results.push({
      workstreamId: item.workstreamId,
      workItemId: item.workItemId,
      projectVersion: version,
      duplicate: result.duplicate === true
    });
  }

  return {
    ok: true,
    projectId: plan.projectId,
    profileId: plan.profileId,
    completed,
    projectVersion: version,
    results,
    externalActionsPerformed: false
  };
}
