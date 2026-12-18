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
import { createD1ApprovalStore } from '../policy/d1ApprovalStore.js';
import { consumeProjectApproval } from './projectApprovalLedger.js';

const ID = /^[A-Za-z0-9:_-]{1,128}$/;

/**
 * Strip internal idempotency fingerprints and evidence above the caller's
 * explicitly granted classification. Project.read alone never grants access
 * to confidential or restricted evidence metadata.
 */
export function redactProjectForRead(project, {
  canReadConfidentialEvidence = false,
  canReadRestrictedEvidence = false,
  canReadRisks = false,
  canReadGovernance = false,
  canReadResources = false,
  canReadFinance = false,
  canReadProcurement = false
} = {}) {
  if (!project || typeof project !== 'object') return null;
  const evidenceRecords = (Array.isArray(project.evidenceRecords) ? project.evidenceRecords : [])
    .filter((item) => item.classification === 'INTERNAL' ||
      (item.classification === 'CONFIDENTIAL' && canReadConfidentialEvidence === true) ||
      (item.classification === 'RESTRICTED' && canReadRestrictedEvidence === true));
  const events = (Array.isArray(project.events) ? project.events : []).map((event) => {
    const { fingerprint, ...safeEvent } = event || {};
    return safeEvent;
  });
  return {
    ...project,
    evidenceRecords,
    risks: canReadRisks ? (project.risks || []) : [],
    issues: canReadRisks ? (project.issues || []) : [],
    decisions: canReadGovernance ? (project.decisions || []) : [],
    changeRequests: canReadGovernance ? (project.changeRequests || []) : [],
    resourceAssignments: canReadResources ? (project.resourceAssignments || []) : [],
    budgetLines: canReadFinance ? (project.budgetLines || []) : [],
    costRecords: canReadFinance ? (project.costRecords || []) : [],
    procurementRequests: canReadProcurement ? (project.procurementRequests || []) : [],
    procurementBids: canReadProcurement ? (project.procurementBids || []) : [],
    procurementAwards: canReadProcurement ? (project.procurementAwards || []) : [],
    events
  };
}


export function createD1ProjectApplicationService({
  db,
  encryptionSecret,
  resolveWorkspaceAuthorityContext,
  verifyProjectApproval,
  now = () => Date.now()
} = {}) {
  if (typeof resolveWorkspaceAuthorityContext !== 'function') {
    throw new TypeError('A trusted workspace authority resolver is required');
  }
  if (typeof now !== 'function') throw new TypeError('A clock function is required');

  const projects = createD1ProjectStore(db, { encryptionSecret });
  const authority = createD1OrganizationAuthorityStore(db);
  const projectApprovalStore = createD1ApprovalStore(db);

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

      const hasPermission = async (permissionKey) => {
        const result = await authority.authorize({
          actorId,
          organizationId: resolved.organizationId,
          businessId: resolved.businessId ?? null,
          permissionKey,
          now: timestamp
        });
        return result.ok === true && result.allowed === true;
      };

      const canReadConfidentialEvidence = await hasPermission('project.evidence.read.confidential');
      const canReadRestrictedEvidence = await hasPermission('project.evidence.read.restricted');
      const canReadRisks = await hasPermission('project.risk.read');
      const canReadGovernance = await hasPermission('project.governance.read');
      const canReadResources = await hasPermission('project.resource.read');
      const canReadFinance = await hasPermission('project.finance.read');
      const canReadProcurement = await hasPermission('project.procurement.read');
      const present = (value) => ({
        ...value,
        project: redactProjectForRead(value.project, {
          canReadConfidentialEvidence,
          canReadRestrictedEvidence,
          canReadRisks,
          canReadGovernance,
          canReadResources,
          canReadFinance,
          canReadProcurement
        }),
        ...(value.event ? {
          event: Object.fromEntries(Object.entries(value.event).filter(([key]) => key !== 'fingerprint'))
        } : {})
      });

      const applied = await applyProjectCommand({
        project,
        command,
        now: timestamp,
        context: {
          actorId,
          authorize: async ({ permission }) => hasPermission(permission),
          isActorInWorkspace: async ({ actorId: targetActorId }) => {
            const membership = await authority.isActiveMember({
              actorId: targetActorId,
              organizationId: resolved.organizationId
            });
            return membership.ok === true && membership.active === true;
          },
          verifyApproval: async (binding) => {
              // The verifier is injected by trusted server composition. It must
              // consume an actor-, project-, action-, payload- and version-bound
              // single-use approval from the authoritative approval ledger.
              if (binding.actorId !== actorId ||
                  binding.workspaceId !== project.workspaceId ||
                  binding.projectId !== project.projectId ||
                  !['project.schedule.baseline', 'project.procurement.award'].includes(binding.action)) {
                return false;
              }
              const approvalBinding = {
                ...binding,
                expectedProjectVersion: project.version,
                organizationId: resolved.organizationId,
                businessId: resolved.businessId ?? null
              };
              if (typeof verifyProjectApproval === 'function') {
                return (await verifyProjectApproval(approvalBinding)) === true;
              }
              const consumed = await consumeProjectApproval(projectApprovalStore, approvalBinding, timestamp);
              return consumed.ok === true;
          }
        }
      });
      if (!applied.ok) return applied;
      if (applied.duplicate) return present(applied);

      const approvalRequired = command.type === 'SCHEDULE_BASELINE_SET' ||
        command.type === 'PROCUREMENT_AWARD_PROPOSE';
      let saved = false;
      try {
        saved = await projects.compareAndSwapInWorkspace(
          project.workspaceId,
          project.projectId,
          project.version,
          applied.project
        );
      } catch (_) {
        return approvalRequired
          ? { ok: false, code: 'PROJECT_PERSISTENCE_UNCERTAIN_AFTER_APPROVAL_CONSUMPTION', retrySafe: false, approvalConsumed: true }
          : { ok: false, code: 'PROJECT_PERSISTENCE_UNAVAILABLE', retrySafe: true };
      }
      if (!saved) return approvalRequired
        ? { ok: false, code: 'PROJECT_VERSION_CONFLICT_APPROVAL_CONSUMED', retrySafe: false, approvalConsumed: true }
        : { ok: false, code: 'PROJECT_VERSION_CONFLICT', retrySafe: true };
      return present({ ok: true, duplicate: false, project: applied.project, event: applied.event });
    }
  });
}
