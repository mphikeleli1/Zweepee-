/**
 * Trusted workspace-to-organisation binding for project authority.
 *
 * Bindings are provisioned only by a trusted server workflow after an
 * organisation administrator is authorised. Runtime resolution additionally
 * requires the requesting actor to have an active organisation membership.
 * Workspace IDs supplied in messages are lookup keys only, never authority.
 */
import { createD1OrganizationAuthorityStore } from '../organizations/d1OrganizationAuthorityStore.js';

const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const validTime = (value) => Number.isSafeInteger(value) && value >= 0;

export function createD1ProjectWorkspaceAuthority(db) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('A D1 database with prepare() and batch() is required');
  }
  const authority = createD1OrganizationAuthorityStore(db);

  return Object.freeze({
    async bindWorkspace({
      actorId, workspaceId, organizationId, businessId = null, now
    } = {}) {
      if (![actorId, workspaceId, organizationId].every((value) => ID.test(value || '')) ||
          (businessId !== null && !ID.test(businessId || '')) || !validTime(now)) {
        return { ok: false, code: 'PROJECT_WORKSPACE_BINDING_INPUT_INVALID' };
      }

      const permission = await authority.authorize({
        actorId, organizationId, businessId: null,
        permissionKey: 'organization.manage', now
      });
      if (permission.ok !== true || permission.allowed !== true) {
        return { ok: false, code: 'PROJECT_WORKSPACE_BINDING_NOT_AUTHORIZED' };
      }

      // A workspace ID alone is not proof of ownership. Bind only a workspace
      // whose existing project records all belong to the authorising actor.
      const ownership = await db.prepare(`
        SELECT COUNT(*) AS project_count,
               COUNT(DISTINCT owner_actor_id) AS owner_count,
               MIN(owner_actor_id) AS owner_actor_id
        FROM core_v2_projects WHERE workspace_id = ?
      `).bind(workspaceId).first();
      if (Number(ownership?.project_count || 0) < 1 ||
          Number(ownership?.owner_count || 0) !== 1 ||
          ownership?.owner_actor_id !== actorId) {
        return { ok: false, code: 'PROJECT_WORKSPACE_OWNER_MISMATCH' };
      }

      if (businessId !== null) {
        const business = await db.prepare(`
          SELECT business_id FROM core_v2_businesses
          WHERE business_id = ? AND organization_id = ? AND status = 'ACTIVE'
          LIMIT 1
        `).bind(businessId, organizationId).first();
        if (!business) return { ok: false, code: 'PROJECT_WORKSPACE_BUSINESS_INVALID' };
      }

      try {
        const result = await db.prepare(`
          INSERT INTO core_v2_project_workspace_authority
            (workspace_id, organization_id, business_id, status,
             created_by_actor_id, created_at, updated_at)
          VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?)
        `).bind(workspaceId, organizationId, businessId, actorId, now, now).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true, workspaceId, organizationId, businessId }
          : { ok: false, code: 'PROJECT_WORKSPACE_BINDING_CONFLICT' };
      } catch (_) {
        // A workspace is bound once. Rebinding requires a separately audited
        // revoke-and-reprovision workflow; never silently overwrite authority.
        return { ok: false, code: 'PROJECT_WORKSPACE_BINDING_CONFLICT' };
      }
    },

    async resolveWorkspaceAuthorityContext({ actorId, workspaceId } = {}) {
      if (![actorId, workspaceId].every((value) => ID.test(value || ''))) return null;
      const row = await db.prepare(`
        SELECT w.workspace_id, w.organization_id, w.business_id
        FROM core_v2_project_workspace_authority w
        JOIN core_v2_organizations o
          ON o.organization_id = w.organization_id AND o.status = 'ACTIVE'
        JOIN core_v2_memberships m
          ON m.organization_id = w.organization_id
         AND m.actor_id = ? AND m.status = 'ACTIVE'
        LEFT JOIN core_v2_businesses b
          ON b.business_id = w.business_id
         AND b.organization_id = w.organization_id AND b.status = 'ACTIVE'
        WHERE w.workspace_id = ? AND w.status = 'ACTIVE'
          AND (w.business_id IS NULL OR b.business_id IS NOT NULL)
        LIMIT 1
      `).bind(actorId, workspaceId).first();
      if (!row) return null;
      return {
        actorId,
        workspaceId: row.workspace_id,
        organizationId: row.organization_id,
        businessId: row.business_id ?? null
      };
    }
  });
}
