/**
 * Trusted project application service.
 *
 * This is the only supported bridge between the pure project domain kernel,
 * encrypted D1 storage and organisation authority. Workspace-to-organisation
 * resolution is supplied by trusted server configuration, never by a message.
 */
import { applyProjectCommand } from './projectDomain.js';
import { createD1ProjectStore } from './d1ProjectStore.js';
import { createD1OrganizationAuthorityStore } from '../organizations/d1OrganizationAuthorityStore.js';

const ID = /^[A-Za-z0-9:_-]{1,128}$/;

export function createD1ProjectApplicationService({
  db,
  encryptionSecret,
  resolveWorkspaceAuthorityContext,
  now = () => Date.now()
} = {}) {
  if (typeof resolveWorkspaceAuthorityContext !== 'function') {
    throw new TypeError('A trusted workspace authority resolver is required');
  }
  if (typeof now !== 'function') throw new TypeError('A clock function is required');

  const projects = createD1ProjectStore(db, { encryptionSecret });
  const authority = createD1OrganizationAuthorityStore(db);

  async function resolveAuthority(actorId, workspaceId) {
    if (!ID.test(actorId || '') || !ID.test(workspaceId || '')) return null;
    let resolved;
    try {
      resolved = await resolveWorkspaceAuthorityContext({ actorId, workspaceId });
    } catch (_) {
      return null;
    }
    if (!resolved || resolved.actorId !== actorId || resolved.workspaceId !== workspaceId ||
        !ID.test(resolved.organizationId || '') ||
        (resolved.businessId != null && !ID.test(resolved.businessId))) return null;
    return resolved;
  }

  return Object.freeze({
    async applyCommand({ actorId, projectId, command } = {}) {
      if (!ID.test(actorId || '') || !ID.test(projectId || '') ||
          !command || typeof command !== 'object' || Array.isArray(command)) {
        return { ok: false, code: 'PROJECT_APPLICATION_INPUT_INVALID' };
      }

      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };

      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };

      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }

      // Idempotent retries can return the saved aggregate without applying a
      // new command. Recheck read authority first so revoked members cannot
      // retrieve project data through a previously used command identifier.
      const readAccess = await authority.authorize({
        actorId,
        organizationId: resolved.organizationId,
        businessId: resolved.businessId ?? null,
        permissionKey: 'project.read',
        now: timestamp
      });
      if (readAccess.ok !== true || readAccess.allowed !== true) {
        return { ok: false, code: 'PROJECT_ACCESS_NOT_AUTHORIZED' };
      }

      const applied = await applyProjectCommand({
        project,
        command,
        now: timestamp,
        context: {
          actorId,
          authorize: async ({ permission }) => {
            const result = await authority.authorize({
              actorId,
              organizationId: resolved.organizationId,
              businessId: resolved.businessId ?? null,
              permissionKey: permission,
              now: timestamp
            });
            return result.ok === true && result.allowed === true;
          }
        }
      });
      if (!applied.ok || applied.duplicate) return applied;

      const saved = await projects.compareAndSwapInWorkspace(
        project.workspaceId,
        project.projectId,
        project.version,
        applied.project
      );
      if (!saved) return { ok: false, code: 'PROJECT_VERSION_CONFLICT', retrySafe: true };
      return { ok: true, duplicate: false, project: applied.project, event: applied.event };
    }
  });
}
