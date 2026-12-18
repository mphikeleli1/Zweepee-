/**
 * Organisation membership and explicit delegated-authority store.
 *
 * Titles/roles are descriptive. Only explicit, scoped, time-bounded grants
 * confer permissions. This store does not execute business operations.
 */
const ORG_TYPES = new Set(['BUSINESS','HOUSEHOLD','SCHOOL','CHURCH','NGO','COMMUNITY','OTHER']);
const RELATIONSHIPS = new Set(['OWNER','PARTNER','DIRECTOR','MANAGER','EMPLOYEE','CONTRACTOR','PROFESSIONAL','MEMBER','OTHER']);
const PERMISSION = /^[a-z][a-z0-9]*(?:[._:-][a-z0-9]+)*$/;
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const OWNER_ADMIN_PERMISSIONS = [
  'organization.manage',
  'business.manage',
  'membership.manage',
  'authority.manage',
  'audit.read',
  'project.create'
];

function validId(value) { return typeof value === 'string' && ID.test(value); }
function validName(value) { return typeof value === 'string' && value.trim().length > 0 && value.length <= 160; }
function validTime(value) { return Number.isSafeInteger(value) && value >= 0; }
function statement(db, sql, values) { return db.prepare(sql).bind(...values); }

export function createD1OrganizationAuthorityStore(db) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('A D1 database with prepare() and batch() is required');
  }

  async function hasPermission(actorId, organizationId, businessId, permissionKey, now, amountMinor, currency) {
    const rows = await db.prepare(`
      SELECT g.max_amount_minor, g.currency
      FROM core_v2_authority_grants g
      JOIN core_v2_memberships m ON m.membership_id = g.membership_id
      JOIN core_v2_organizations o ON o.organization_id = m.organization_id
      LEFT JOIN core_v2_businesses b ON b.business_id = g.business_id
      WHERE m.organization_id = ? AND m.actor_id = ?
        AND m.status = 'ACTIVE' AND o.status = 'ACTIVE'
        AND g.status = 'ACTIVE' AND g.permission_key = ?
        AND g.valid_from <= ? AND (g.valid_until IS NULL OR g.valid_until > ?)
        AND (g.business_id IS NULL OR g.business_id = ?)
        AND (g.business_id IS NULL OR b.organization_id = m.organization_id)
      LIMIT 20
    `).bind(organizationId, actorId, permissionKey, now, now, businessId || '').all();
    for (const row of rows?.results || []) {
      if (amountMinor !== null && amountMinor !== undefined) {
        if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) continue;
        if (row.max_amount_minor !== null && row.max_amount_minor !== undefined &&
            amountMinor > row.max_amount_minor) continue;
        if (row.currency && row.currency !== currency) continue;
      }
      return true;
    }
    return false;
  }

  return Object.freeze({
    /**
     * Resolve a project workspace only when it is the organisation's own
     * canonical ID and the actor has an active membership in that organisation.
     * No message-supplied organisation or business claim is trusted.
     */
    async resolveWorkspaceAuthorityContext({ actorId, workspaceId } = {}) {
      if (!validId(actorId) || !validId(workspaceId)) return null;
      try {
        const row = await db.prepare(`
          SELECT o.organization_id
          FROM core_v2_organizations o
          JOIN core_v2_memberships m ON m.organization_id = o.organization_id
          WHERE o.organization_id = ? AND o.status = 'ACTIVE'
            AND m.actor_id = ? AND m.status = 'ACTIVE'
          LIMIT 1
        `).bind(workspaceId, actorId).first();
        if (row?.organization_id !== workspaceId) return null;
        return {
          actorId,
          workspaceId,
          organizationId: row.organization_id,
          businessId: null
        };
      } catch (_) {
        return null;
      }
    },

    async createOrganization(input = {}) {
      const { organizationId, organizationType, displayName, ownerActorId, membershipId, grantIds, now } = input;
      if (!validId(organizationId) || !ORG_TYPES.has(organizationType) ||
          !validName(displayName) || !validId(ownerActorId) || !validId(membershipId) ||
          !Array.isArray(grantIds) || grantIds.length !== OWNER_ADMIN_PERMISSIONS.length ||
          !grantIds.every(validId) || new Set(grantIds).size !== grantIds.length || !validTime(now)) {
        return { ok: false, code: 'INVALID_ORGANIZATION_INPUT' };
      }
      const stmts = [
        statement(db, `INSERT INTO core_v2_organizations
          (organization_id, organization_type, display_name, status, version, created_by_actor_id, created_at, updated_at)
          VALUES (?, ?, ?, 'ACTIVE', 1, ?, ?, ?)`,
          [organizationId, organizationType, displayName.trim(), ownerActorId, now, now]),
        statement(db, `INSERT INTO core_v2_memberships
          (membership_id, organization_id, actor_id, relationship, status, granted_by_actor_id, created_at, updated_at)
          VALUES (?, ?, ?, 'OWNER', 'ACTIVE', ?, ?, ?)`,
          [membershipId, organizationId, ownerActorId, ownerActorId, now, now])
      ];
      OWNER_ADMIN_PERMISSIONS.forEach((permissionKey, index) => {
        stmts.push(statement(db, `INSERT INTO core_v2_authority_grants
          (grant_id, membership_id, business_id, permission_key, max_amount_minor, currency,
           valid_from, valid_until, status, granted_by_actor_id, created_at, revoked_at)
          VALUES (?, ?, NULL, ?, NULL, NULL, ?, NULL, 'ACTIVE', ?, ?, NULL)`,
          [grantIds[index], membershipId, permissionKey, now, ownerActorId, now]));
      });
      try {
        await db.batch(stmts);
        return { ok: true, organizationId, membershipId };
      } catch (_) {
        return { ok: false, code: 'ORGANIZATION_CREATE_CONFLICT' };
      }
    },

    async createBusiness(input = {}) {
      const { businessId, organizationId, displayName, branchCode = null, actorId, now } = input;
      if (!validId(businessId) || !validId(organizationId) || !validName(displayName) ||
          (branchCode !== null && (typeof branchCode !== 'string' || branchCode.length > 64)) ||
          !validId(actorId) || !validTime(now)) return { ok: false, code: 'INVALID_BUSINESS_INPUT' };
      if (!await hasPermission(actorId, organizationId, null, 'business.manage', now)) {
        return { ok: false, code: 'BUSINESS_MANAGEMENT_NOT_AUTHORIZED' };
      }
      try {
        const result = await db.prepare(`INSERT INTO core_v2_businesses
          (business_id, organization_id, display_name, branch_code, status, version, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'ACTIVE', 1, ?, ?)`)
          .bind(businessId, organizationId, displayName.trim(), branchCode, now, now).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true, businessId }
          : { ok: false, code: 'BUSINESS_CREATE_CONFLICT' };
      } catch (_) { return { ok: false, code: 'BUSINESS_CREATE_CONFLICT' }; }
    },

    async addMembership(input = {}) {
      const { membershipId, organizationId, actorId, relationship, grantedByActorId, now } = input;
      if (!validId(membershipId) || !validId(organizationId) || !validId(actorId) ||
          !RELATIONSHIPS.has(relationship) || !validId(grantedByActorId) || !validTime(now)) {
        return { ok: false, code: 'INVALID_MEMBERSHIP_INPUT' };
      }
      if (!await hasPermission(grantedByActorId, organizationId, null, 'membership.manage', now)) {
        return { ok: false, code: 'MEMBERSHIP_MANAGEMENT_NOT_AUTHORIZED' };
      }
      try {
        const result = await db.prepare(`INSERT INTO core_v2_memberships
          (membership_id, organization_id, actor_id, relationship, status, granted_by_actor_id, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`)
          .bind(membershipId, organizationId, actorId, relationship, grantedByActorId, now, now).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true, membershipId }
          : { ok: false, code: 'MEMBERSHIP_CREATE_CONFLICT' };
      } catch (_) { return { ok: false, code: 'MEMBERSHIP_CREATE_CONFLICT' }; }
    },

    async setMembershipStatus({ membershipId, organizationId, actorId, status, now } = {}) {
      if (!validId(membershipId) || !validId(organizationId) || !validId(actorId) ||
          !['ACTIVE','SUSPENDED','REVOKED'].includes(status) || !validTime(now)) {
        return { ok: false, code: 'INVALID_MEMBERSHIP_STATUS_CHANGE' };
      }
      if (!await hasPermission(actorId, organizationId, null, 'membership.manage', now)) {
        return { ok: false, code: 'MEMBERSHIP_MANAGEMENT_NOT_AUTHORIZED' };
      }
      const membership = await db.prepare(`SELECT relationship, status FROM core_v2_memberships
        WHERE membership_id = ? AND organization_id = ? LIMIT 1`)
        .bind(membershipId, organizationId).first();
      if (!membership || (membership.status === 'REVOKED' && status !== 'REVOKED')) {
        return { ok: false, code: 'MEMBERSHIP_STATUS_CONFLICT' };
      }
      const stmts = [
        statement(db, `UPDATE core_v2_memberships SET status = ?, updated_at = ?
          WHERE membership_id = ? AND organization_id = ? AND status <> 'REVOKED'
            AND (? = 'ACTIVE' OR relationship <> 'OWNER' OR
              (SELECT COUNT(*) FROM core_v2_memberships
               WHERE organization_id = ? AND relationship = 'OWNER' AND status = 'ACTIVE') > 1)`,
          [status, now, membershipId, organizationId, status, organizationId])
      ];
      if (status !== 'ACTIVE') {
        stmts.push(statement(db, `UPDATE core_v2_authority_grants SET status = 'REVOKED', revoked_at = ?
          WHERE membership_id = ? AND status = 'ACTIVE'
            AND EXISTS (SELECT 1 FROM core_v2_memberships
              WHERE membership_id = ? AND status IN ('SUSPENDED','REVOKED'))`,
          [now, membershipId, membershipId]));
      }
      const results = await db.batch(stmts);
      return Number(results?.[0]?.meta?.changes || 0) === 1
        ? { ok: true, membershipId, status }
        : { ok: false, code: 'MEMBERSHIP_STATUS_CONFLICT' };
    },

    async grantAuthority(input = {}) {
      const { grantId, membershipId, organizationId, businessId = null, permissionKey,
        maxAmountMinor = null, currency = null, validFrom, validUntil = null, grantedByActorId, now } = input;
      if (!validId(grantId) || !validId(membershipId) || !validId(organizationId) ||
          (businessId !== null && !validId(businessId)) ||
          typeof permissionKey !== 'string' || !PERMISSION.test(permissionKey) ||
          (maxAmountMinor !== null && (!Number.isSafeInteger(maxAmountMinor) || maxAmountMinor < 0)) ||
          (currency !== null && (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency))) ||
          ((maxAmountMinor === null) !== (currency === null)) ||
          !validTime(validFrom) || (validUntil !== null && (!validTime(validUntil) || validUntil <= validFrom)) ||
          !validId(grantedByActorId) || !validTime(now)) return { ok: false, code: 'INVALID_AUTHORITY_GRANT' };
      if (!await hasPermission(grantedByActorId, organizationId, businessId, 'authority.manage', now)) {
        return { ok: false, code: 'AUTHORITY_MANAGEMENT_NOT_AUTHORIZED' };
      }
      try {
        const result = await db.prepare(`INSERT INTO core_v2_authority_grants
          (grant_id, membership_id, business_id, permission_key, max_amount_minor, currency,
           valid_from, valid_until, status, granted_by_actor_id, created_at, revoked_at)
          SELECT ?, m.membership_id, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, NULL
          FROM core_v2_memberships m
          LEFT JOIN core_v2_businesses b ON b.business_id = ?
          WHERE m.membership_id = ? AND m.organization_id = ? AND m.status = 'ACTIVE'
            AND (? IS NULL OR b.organization_id = m.organization_id)`)
          .bind(grantId, businessId, permissionKey, maxAmountMinor, currency, validFrom, validUntil,
            grantedByActorId, now, businessId, membershipId, organizationId, businessId).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true, grantId }
          : { ok: false, code: 'AUTHORITY_GRANT_TARGET_INVALID' };
      } catch (_) { return { ok: false, code: 'AUTHORITY_GRANT_CONFLICT' }; }
    },

    async revokeAuthority({ grantId, organizationId, actorId, now } = {}) {
      if (!validId(grantId) || !validId(organizationId) || !validId(actorId) || !validTime(now)) {
        return { ok: false, code: 'INVALID_AUTHORITY_REVOCATION' };
      }
      if (!await hasPermission(actorId, organizationId, null, 'authority.manage', now)) {
        return { ok: false, code: 'AUTHORITY_MANAGEMENT_NOT_AUTHORIZED' };
      }
      const result = await db.prepare(`UPDATE core_v2_authority_grants
        SET status = 'REVOKED', revoked_at = ?
        WHERE grant_id = ? AND status = 'ACTIVE'
          AND membership_id IN (SELECT membership_id FROM core_v2_memberships WHERE organization_id = ?)`)
        .bind(now, grantId, organizationId).run();
      return Number(result?.meta?.changes || 0) === 1
        ? { ok: true, grantId }
        : { ok: false, code: 'AUTHORITY_REVOKE_CONFLICT' };
    },

    async isActiveMember({ actorId, organizationId } = {}) {
      if (!validId(actorId) || !validId(organizationId)) {
        return { ok: false, active: false, code: 'INVALID_MEMBERSHIP_LOOKUP' };
      }
      const membership = await db.prepare(`
        SELECT m.membership_id
        FROM core_v2_memberships m
        JOIN core_v2_organizations o ON o.organization_id = m.organization_id
        WHERE m.organization_id = ? AND m.actor_id = ?
          AND m.status = 'ACTIVE' AND o.status = 'ACTIVE'
        LIMIT 1
      `).bind(organizationId, actorId).first();
      return { ok: true, active: Boolean(membership), code: membership ? 'ACTIVE_MEMBER' : 'NOT_ACTIVE_MEMBER' };
    },

    async authorize({ actorId, organizationId, businessId = null, permissionKey, now,
      amountMinor = null, currency = null } = {}) {
      if (!validId(actorId) || !validId(organizationId) ||
          (businessId !== null && !validId(businessId)) ||
          typeof permissionKey !== 'string' || !PERMISSION.test(permissionKey) ||
          !validTime(now) ||
          (amountMinor !== null && (!Number.isSafeInteger(amountMinor) || amountMinor < 0)) ||
          (currency !== null && (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency))) ||
          (amountMinor !== null && currency === null)) {
        return { ok: false, allowed: false, code: 'INVALID_AUTHORIZATION_REQUEST' };
      }
      const allowed = await hasPermission(actorId, organizationId, businessId, permissionKey, now, amountMinor, currency);
      return { ok: true, allowed, code: allowed ? 'AUTHORIZED' : 'AUTHORITY_NOT_GRANTED' };
    },

    async recordAudit(input = {}) {
      const { auditId, organizationId, businessId = null, actorId, actionKey,
        targetType, targetId, outcome, detailsHash = null, now } = input;
      if (!validId(auditId) || !validId(organizationId) ||
          (businessId !== null && !validId(businessId)) || !validId(actorId) ||
          typeof actionKey !== 'string' || !PERMISSION.test(actionKey) ||
          typeof targetType !== 'string' || !/^[A-Z_]{1,48}$/.test(targetType) ||
          !validId(targetId) || !['ALLOWED','DENIED','GRANTED','REVOKED','CHANGED'].includes(outcome) ||
          (detailsHash !== null && (typeof detailsHash !== 'string' || !/^[a-f0-9]{64}$/.test(detailsHash))) ||
          !validTime(now)) return { ok: false, code: 'INVALID_AUTHORITY_AUDIT' };
      try {
        const result = await db.prepare(`INSERT INTO core_v2_authority_audit
          (audit_id, organization_id, business_id, actor_id, action_key, target_type, target_id, outcome, details_hash, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .bind(auditId, organizationId, businessId, actorId, actionKey, targetType, targetId, outcome, detailsHash, now).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true, auditId }
          : { ok: false, code: 'AUTHORITY_AUDIT_WRITE_FAILED' };
      } catch (_) { return { ok: false, code: 'AUTHORITY_AUDIT_WRITE_FAILED' }; }
    }
  });
}
