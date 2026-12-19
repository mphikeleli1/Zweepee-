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
import { issueProjectApproval, consumeProjectApproval } from './projectApprovalLedger.js';
import { createProjectEvidenceStorage } from './projectEvidenceStorage.js';
import { readProjectEvidence } from './projectEvidenceAccess.js';
import { buildProjectWorkQueue } from './projectWorkQueue.js';
import { buildProjectScheduleCalendar } from './projectScheduleCalendar.js';
import { planProjectWorkReminders, validateProjectReminderBeforeDispatch as validateReminderDispatchPolicy } from './projectReminderPolicy.js';
import { createD1ProjectReminderStore } from './d1ProjectReminderStore.js';
import { createD1WhatsAppActorLinkStore } from '../identity/d1WhatsAppActorLinkStore.js';
import { createD1ProjectEvidenceLedger } from './d1ProjectEvidenceLedger.js';
import { createD1ProjectEvidenceAuditStore } from './d1ProjectEvidenceAudit.js';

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
      (item.classification === 'RESTRICTED' && canReadRestrictedEvidence === true))
    .map(({ storageRef, ...safeEvidence }) => safeEvidence);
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
  evidenceBucket,
  evidenceEncryptionSecret = encryptionSecret,
  systemActorId = null,
  now = () => Date.now()
} = {}) {
  if (typeof resolveWorkspaceAuthorityContext !== 'function') {
    throw new TypeError('A trusted workspace authority resolver is required');
  }
  if (typeof now !== 'function') throw new TypeError('A clock function is required');

  const projects = createD1ProjectStore(db, { encryptionSecret });
  const authority = createD1OrganizationAuthorityStore(db);
  const projectApprovalStore = createD1ApprovalStore(db);
  const evidenceAuditStore = createD1ProjectEvidenceAuditStore(db);
  const projectReminderStore = createD1ProjectReminderStore(db);
  const whatsappActorLinkStore = createD1WhatsAppActorLinkStore(db);
  const evidenceLedger = createD1ProjectEvidenceLedger(db, { auditStore:evidenceAuditStore });
  const evidenceStorage = evidenceBucket
    ? createProjectEvidenceStorage({ bucket: evidenceBucket, encryptionSecret: evidenceEncryptionSecret })
    : null;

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

  const service = {
    /**
     * Read-only delivery calendar. Due dates are commitments, not meetings.
     * The server clock and persisted project aggregate remain authoritative.
     */
    async readScheduleCalendar({ actorId, projectId, timeZone = 'UTC', windowStartAt = 0,
      windowEndAt = Number.MAX_SAFE_INTEGER } = {}) {
      if (!ID.test(actorId || '') || !ID.test(projectId || '')) {
        return { ok: false, code: 'PROJECT_SCHEDULE_CALENDAR_QUERY_INVALID' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      if (actorId !== project.ownerActorId) {
        let access;
        try {
          access = await authority.authorize({
            actorId, organizationId: resolved.organizationId,
            businessId: resolved.businessId ?? null,
            permissionKey: 'project.read', now: timestamp
          });
        } catch (_) {
          return { ok: false, code: 'PROJECT_AUTHORITY_UNAVAILABLE', retrySafe: true };
        }
        if (access.ok !== true || access.allowed !== true) {
          return { ok: false, code: 'PROJECT_ACCESS_NOT_AUTHORIZED' };
        }
      }
      const calendar = buildProjectScheduleCalendar(project, {
        now: timestamp, timeZone, windowStartAt, windowEndAt
      });
      if (!calendar.ok) return calendar;
      return {
        ok: true,
        project: {
          projectId: project.projectId,
          name: project.name,
          status: project.status,
          version: project.version
        },
        calendar
      };
    },

    /**
     * Read-only, project-authorised operational view. Only project.read is
     * required; the projection contains task metadata, not evidence content,
     * storage references, financial records or governance records.
     */
    async readWorkQueue({ actorId, projectId, dueSoonWindowMs } = {}) {
      if (!ID.test(actorId || '') || !ID.test(projectId || '')) {
        return { ok: false, code: 'PROJECT_WORK_QUEUE_QUERY_INVALID' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      if (actorId !== project.ownerActorId) {
        let access;
        try {
          access = await authority.authorize({
            actorId, organizationId: resolved.organizationId,
            businessId: resolved.businessId ?? null,
            permissionKey: 'project.read', now: timestamp
          });
        } catch (_) {
          return { ok: false, code: 'PROJECT_AUTHORITY_UNAVAILABLE', retrySafe: true };
        }
        if (access.ok !== true || access.allowed !== true) {
          return { ok: false, code: 'PROJECT_ACCESS_NOT_AUTHORIZED' };
        }
      }
      const queue = buildProjectWorkQueue(project, {
        now: timestamp,
        ...(dueSoonWindowMs === undefined ? {} : { dueSoonWindowMs })
      });
      if (!queue.ok) return queue;
      return {
        ok: true,
        project: {
          projectId: project.projectId,
          name: project.name,
          status: project.status,
          version: project.version
        },
        queue
      };
    },
    /**
     * Read-only reminder delivery and escalation monitoring. Only project
     * readers may see aggregate counts and timestamps; no contact addresses,
     * message bodies or provider error descriptions are exposed.
     */
    async readProjectReminderDeliveryStatus({ actorId, projectId } = {}) {
      if (!ID.test(actorId || '') || !ID.test(projectId || '')) {
        return { ok: false, code: 'PROJECT_REMINDER_STATUS_QUERY_INVALID' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      if (actorId !== project.ownerActorId) {
        const resolved = await resolveAuthority(actorId, project.workspaceId);
        if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };
        let access;
        try {
          access = await authority.authorize({
            actorId, organizationId: resolved.organizationId,
            businessId: resolved.businessId ?? null,
            permissionKey: 'project.read', now: timestamp
          });
        } catch (_) {
          return { ok: false, code: 'PROJECT_AUTHORITY_UNAVAILABLE', retrySafe: true };
        }
        if (access?.ok !== true || access.allowed !== true) {
          return { ok: false, code: 'PROJECT_ACCESS_NOT_AUTHORIZED' };
        }
      }
      const summary = await projectReminderStore.readDeliverySummary({ projectId });
      if (!summary.ok) return summary;
      return {
        ok: true,
        project: { projectId: project.projectId, name: project.name, status: project.status },
        ...summary,
        readAt: timestamp
      };
    },

    /**
     * Issue a one-time account-link invitation for an existing project actor.
     * The inviter must own the project or hold project.reminder.manage.
     */
    async createProjectWhatsAppLinkInvitation({
      actorId, projectId, targetActorId, expiresInMs = 15 * 60 * 1000
    } = {}) {
      if (![actorId, projectId, targetActorId].every((v) => ID.test(v || ''))) {
        return { ok: false, code: 'WHATSAPP_LINK_INVITATION_INPUT_INVALID' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      if (actorId !== project.ownerActorId) {
        const resolved = await resolveAuthority(actorId, project.workspaceId);
        if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };
        const access = await authority.authorize({
          actorId, organizationId: resolved.organizationId,
          businessId: resolved.businessId ?? null,
          permissionKey: 'project.reminder.manage', now: timestamp
        });
        if (access?.ok !== true || access.allowed !== true) {
          return { ok: false, code: 'PROJECT_REMINDER_MANAGEMENT_NOT_AUTHORIZED' };
        }
      }
      const isProjectActor = targetActorId === project.ownerActorId ||
        project.workItems.some((item) => item.ownerActorId === targetActorId);
      if (!isProjectActor) return { ok: false, code: 'WHATSAPP_LINK_TARGET_NOT_ON_PROJECT' };
      return whatsappActorLinkStore.issueInvitation({
        invitationId: crypto.randomUUID(),
        projectId, workspaceId: project.workspaceId, actorId: targetActorId,
        createdByActorId: actorId, now: timestamp, expiresInMs
      });
    },

    /**
     * Internal redemption path. Only the trusted Worker system actor may pass
     * the active inbound claim token; the store independently verifies the
     * provider-authenticated event and exact message ID.
     */
    async redeemProjectWhatsAppLinkInvitation({
      actorId, code, provider, messageId, processingToken
    } = {}) {
      if (!ID.test(systemActorId || '') || actorId !== systemActorId) {
        return { ok: false, code: 'WHATSAPP_LINK_REDEMPTION_SYSTEM_AUTHORITY_REQUIRED' };
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      return whatsappActorLinkStore.redeemInvitation({
        code, provider, messageId, processingToken, now: timestamp
      });
    },

    /**
     * WhatsApp identity is controlled by its owner. Project managers can
     * remove project assignments/consent, but cannot revoke another person's
     * global account-to-contact binding.
     */
    async revokeProjectWhatsAppActorLink({
      actorId, targetActorId = actorId
    } = {}) {
      if (!ID.test(actorId || '') || !ID.test(targetActorId || '')) {
        return { ok: false, code: 'WHATSAPP_ACTOR_LINK_REVOCATION_INVALID' };
      }
      if (actorId !== targetActorId) {
        return { ok: false, code: 'WHATSAPP_ACTOR_LINK_SELF_REVOCATION_ONLY' };
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      return whatsappActorLinkStore.revokeLink({
        actorId: targetActorId, revokedByActorId: actorId, now: timestamp
      });
    },

    /**
     * Actor-scoped opt-in for project reminders. Enabling requires fresh,
     * explicit consent; disabling revokes consent and cancels pending reminders.
     */
    async configureWorkReminders({
      actorId, projectId, enabled, consent = false, receiveEscalations = false, channel = 'WHATSAPP',
      timeZone = 'Africa/Johannesburg',
      leadTimesMs = [24 * 60 * 60 * 1000, 0]
    } = {}) {
      if (!ID.test(actorId || '') || !ID.test(projectId || '') ||
          typeof enabled !== 'boolean' || typeof consent !== 'boolean' ||
          typeof receiveEscalations !== 'boolean' || (receiveEscalations && !enabled)) {
        return { ok: false, code: 'PROJECT_REMINDER_CONFIGURATION_INVALID' };
      }
      if ((enabled || receiveEscalations) && consent !== true) {
        return { ok: false, code: 'PROJECT_REMINDER_CONSENT_REQUIRED' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }

      // Revoking consent is always available to the preference owner, even
      // after organisation permissions or workspace membership are removed.
      if (enabled) {
        const resolved = await resolveAuthority(actorId, project.workspaceId);
        if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };
        // Project ownership itself grants control of the owner's own reminder
        // preferences. Other team members need explicit delegated grants.
        if (actorId !== project.ownerActorId) {
          try {
            const permissions = ['project.reminder.manage'];
            if (receiveEscalations) permissions.push('project.read');
            for (const permissionKey of permissions) {
              const access = await authority.authorize({
                actorId, organizationId: resolved.organizationId,
                businessId: resolved.businessId ?? null, permissionKey, now: timestamp
              });
              if (access.ok !== true || access.allowed !== true) {
                return { ok: false, code: permissionKey === 'project.read'
                  ? 'PROJECT_ESCALATION_READ_AUTHORITY_REQUIRED'
                  : 'PROJECT_REMINDER_MANAGEMENT_NOT_AUTHORIZED' };
              }
            }
          } catch (_) {
            return { ok: false, code: 'PROJECT_AUTHORITY_UNAVAILABLE', retrySafe: true };
          }
        }
      }

      const saved = await projectReminderStore.setPreference({
        projectId, workspaceId: project.workspaceId, actorId, enabled, receiveEscalations,
        channel, timeZone, leadTimesMs,
        consentedAt: enabled ? timestamp : null,
        revokedAt: enabled ? null : timestamp,
        now: timestamp
      });
      if (!saved.ok) return saved;
      if (!enabled) {
        const cancelled = await projectReminderStore.cancelPendingForActor({
          projectId, actorId, now: timestamp
        });
        if (!cancelled.ok) return { ok: false, code: cancelled.code, preferenceSaved: true };
      }
      return { ok: true, projectId, enabled, receiveEscalations, channel, timeZone, leadTimesMs };
    },

    /**
     * Trusted scheduled reconciliation. It only writes durable reminder intents;
     * it never sends WhatsApp messages or performs external actions.
     */
    async reconcileProjectReminders({ actorId, projectId } = {}) {
      if (!ID.test(systemActorId || '') || actorId !== systemActorId ||
          !ID.test(projectId || '')) {
        return { ok: false, code: 'PROJECT_REMINDER_SYSTEM_AUTHORITY_REQUIRED' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      const preferences = await projectReminderStore.listEnabledPreferences(projectId);
      const plan = planProjectWorkReminders(project, { preferences, now: timestamp });
      if (!plan.ok) return plan;
      return projectReminderStore.reconcileProject({
        projectId, workspaceId: project.workspaceId, plans: plan.plans, now: timestamp
      });
    },

    /** System-only single-claim queue operation; no delivery occurs here. */
    async claimDueProjectReminder({ actorId, leaseMs } = {}) {
      if (!ID.test(systemActorId || '') || actorId !== systemActorId) {
        return { ok: false, code: 'PROJECT_REMINDER_SYSTEM_AUTHORITY_REQUIRED' };
      }
      return projectReminderStore.claimDue({ now: now(), ...(leaseMs === undefined ? {} : { leaseMs }) });
    },

    async releaseProjectReminderClaim({ actorId, dedupeKey, errorCode, retryAfterMs } = {}) {
      if (!ID.test(systemActorId || '') || actorId !== systemActorId) {
        return { ok: false, code: 'PROJECT_REMINDER_SYSTEM_AUTHORITY_REQUIRED' };
      }
      return projectReminderStore.releaseClaim({
        dedupeKey, errorCode, retryAfterMs, now: now()
      });
    },

    /**
     * Fresh system-side preflight for one claimed reminder. It re-reads the
     * encrypted project aggregate, current consent and exact claimed outbox row.
     */
    async validateProjectReminderBeforeDispatch({ actorId, reminder } = {}) {
      if (!ID.test(systemActorId || '') || actorId !== systemActorId ||
          !reminder || typeof reminder.dedupeKey !== 'string' ||
          !ID.test(reminder.projectId || '') || !ID.test(reminder.recipientActorId || '')) {
        return { ok: false, code: 'PROJECT_REMINDER_SYSTEM_AUTHORITY_REQUIRED' };
      }
      const project = await projects.getByProjectId(reminder.projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      let claimed;
      try {
        claimed = await db.prepare(`SELECT dedupe_key, project_id, workspace_id, work_item_id,
          recipient_actor_id, reminder_kind, due_at, scheduled_at, state
          FROM core_v2_project_reminder_outbox
          WHERE dedupe_key=? AND state='CLAIMED' LIMIT 1`)
          .bind(reminder.dedupeKey).first();
      } catch (_) {
        return { ok: false, code: 'PROJECT_REMINDER_CLAIM_LOOKUP_UNAVAILABLE', retrySafe: true };
      }
      if (!claimed || claimed.project_id !== reminder.projectId ||
          claimed.workspace_id !== reminder.workspaceId ||
          claimed.work_item_id !== reminder.workItemId ||
          claimed.recipient_actor_id !== reminder.recipientActorId ||
          claimed.reminder_kind !== reminder.reminderKind ||
          claimed.due_at !== reminder.dueAt ||
          claimed.scheduled_at !== reminder.scheduledAt ||
          claimed.state !== 'CLAIMED') {
        return { ok: false, code: 'PROJECT_REMINDER_CLAIM_CHANGED' };
      }
      const preferences = await projectReminderStore.listEnabledPreferences(reminder.projectId);
      const preference = preferences.find((entry) => entry.actorId === reminder.recipientActorId);
      if (!preference) return { ok: false, code: 'PROJECT_REMINDER_CONSENT_REVOKED' };
      const policy = validateReminderDispatchPolicy({
        project, preference,
        reminder: {
          dedupe_key: claimed.dedupe_key,
          project_id: claimed.project_id,
          workspace_id: claimed.workspace_id,
          work_item_id: claimed.work_item_id,
          recipient_actor_id: claimed.recipient_actor_id,
          reminder_kind: claimed.reminder_kind,
          due_at: claimed.due_at,
          scheduled_at: claimed.scheduled_at
        },
        now: timestamp
      });
      if (!policy.ok) return policy;
      return {
        ok: true,
        preference,
        project: { projectId: project.projectId, name: project.name, status: project.status },
        validatedAt: timestamp
      };
    },

    /** Escalations require current project-read authority, not a title or hierarchy guess. */
    async authorizeProjectReminderEscalation({ actorId, projectId } = {}) {
      const access = await service.readWorkQueue({ actorId, projectId });
      return access?.ok === true
        ? { ok: true, allowed: true }
        : { ok: false, allowed: false, code: access?.code || 'PROJECT_ESCALATION_NOT_AUTHORIZED' };
    },

    async markProjectReminderSent({ actorId, dedupeKey, providerMessageId } = {}) {
      if (!ID.test(systemActorId || '') || actorId !== systemActorId) {
        return { ok: false, code: 'PROJECT_REMINDER_SYSTEM_AUTHORITY_REQUIRED' };
      }
      return projectReminderStore.markSent({ dedupeKey, providerMessageId, now: now() });
    },

    async markProjectReminderUncertain({ actorId, dedupeKey, errorCode } = {}) {
      if (!ID.test(systemActorId || '') || actorId !== systemActorId) {
        return { ok: false, code: 'PROJECT_REMINDER_SYSTEM_AUTHORITY_REQUIRED' };
      }
      return projectReminderStore.markUncertain({
        dedupeKey, errorCode, now: now()
      });
    },

    /**
     * Resolve evidence upload/delete authority against the project's actual workspace.
     * The caller cannot select an organisation or business authority context.
     */
    async authorizeEvidenceAction({ actorId, workspaceId, projectId, permission } = {}) {
      if (![actorId,workspaceId,projectId].every(v => ID.test(v || '')) || !['project.evidence.upload','project.evidence.delete'].includes(permission)) return false;
      try {
        const project = await projects.getByProjectId(projectId);
        if (!project || project.workspaceId !== workspaceId) return false;
        const resolved = await resolveAuthority(actorId, workspaceId);
        if (!resolved) return false;
        const timestamp = now();
        if (!Number.isSafeInteger(timestamp) || timestamp < 0) return false;
        const result = await authority.authorize({
          actorId, organizationId:resolved.organizationId, businessId:resolved.businessId ?? null,
          permissionKey:permission, now:timestamp
        });
        return result?.ok === true && result.allowed === true;
      } catch (_) { return false; }
    },
    /**
     * Register only a fully scanned AVAILABLE evidence object into the project aggregate.
     * Storage references are obtained from the trusted lifecycle ledger, never caller input.
     */
    async registerAvailableEvidence({ actorId, projectId, evidenceId, commandId, title, kind, workItemId } = {}) {
      if (![actorId,projectId,evidenceId,commandId].every(v => ID.test(v || '')) ||
          typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 240) {
        return { ok:false, code:'PROJECT_EVIDENCE_REGISTRATION_INPUT_INVALID' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok:false, code:'PROJECT_NOT_FOUND' };
      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok:false, code:'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe:true };
      const record = await evidenceLedger.get({ evidenceId, projectId, workspaceId:project.workspaceId });
      if (!record || record.status !== 'AVAILABLE' || !record.storageRef || !record.sha256) {
        return { ok:false, code:'PROJECT_EVIDENCE_NOT_AVAILABLE' };
      }
      const existing = (project.evidenceRecords || []).find(item => item.evidenceId === evidenceId);
      if (existing) {
        const same = existing.storageRef === record.storageRef && existing.sha256 === record.sha256 &&
          existing.classification === record.classification && existing.title === title.trim() &&
          existing.kind === kind && (existing.workItemId || null) === (workItemId || null);
        if (!same) return { ok:false, code:'PROJECT_EVIDENCE_REGISTRATION_CONFLICT' };
        // A matching aggregate record is an idempotent retry, but it must
        // still pass the same read and registration authority checks.
        const timestamp = now();
        if (!Number.isSafeInteger(timestamp) || timestamp < 0) return { ok:false, code:'PROJECT_CLOCK_INVALID' };
        for (const permissionKey of ['project.read','project.evidence.register']) {
          const permission = await authority.authorize({
            actorId, organizationId:resolved.organizationId,
            businessId:resolved.businessId ?? null, permissionKey, now:timestamp
          });
          if (permission.ok !== true || permission.allowed !== true) {
            return { ok:false, code:'PROJECT_ACTION_NOT_AUTHORIZED', permission:permissionKey };
          }
        }
        return { ok:true, duplicate:true, evidenceId, projectVersion:project.version };
      }
      return service.applyCommand({ actorId, projectId, command:{
        commandId, type:'EVIDENCE_REGISTER', expectedVersion:project.version,
        evidence:{ evidenceId, title:title.trim(), kind, storageRef:record.storageRef,
          sha256:record.sha256, classification:record.classification, workItemId:workItemId || null }
      }});
    },

    /**
     * Authorize bounded server-side recovery for one pending evidence record.
     * This is not a user permission and must only be called by trusted scheduled composition.
     */
    async authorizeEvidenceRecovery({ actorId, workspaceId, projectId, evidenceId } = {}) {
      if (!ID.test(systemActorId || '') || actorId !== systemActorId || ![workspaceId,projectId,evidenceId].every(v => ID.test(v || ''))) return false;
      try {
        const project = await projects.getByProjectId(projectId);
        if (!project || project.workspaceId !== workspaceId) return false;
        const record = await evidenceLedger.get({ evidenceId, projectId, workspaceId });
        return record?.status === 'DELETE_PENDING';
      } catch (_) { return false; }
    },

    /**
     * Internal, narrowly scoped aggregate unlink. Only the configured system actor
     * may remove an evidence reference, and only while its ledger record is pending deletion.
     */
    async finalizePendingEvidenceDeletion({ actorId, projectId, evidenceId } = {}) {
      if (!ID.test(systemActorId || '') || actorId !== systemActorId || ![projectId,evidenceId].every(v => ID.test(v || ''))) return { ok:false, code:'PROJECT_EVIDENCE_RECOVERY_NOT_AUTHORIZED' };
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok:false, code:'PROJECT_NOT_FOUND' };
      const record = await evidenceLedger.get({ evidenceId, projectId, workspaceId:project.workspaceId });
      if (!record || record.status !== 'DELETE_PENDING') return { ok:false, code:'PROJECT_EVIDENCE_DELETE_NOT_PENDING' };
      if (!project.evidenceRecords.some(item => item.evidenceId === evidenceId)) return { ok:true, duplicate:true, evidenceId };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return { ok:false, code:'PROJECT_CLOCK_INVALID' };
      const applied = await applyProjectCommand({
        project,
        command:{ commandId:'evidence-unlink-' + evidenceId, type:'EVIDENCE_UNREGISTER', expectedVersion:project.version, evidenceId },
        now:timestamp,
        context:{ actorId, authorize:async ({ permission }) => permission === 'project.evidence.delete' }
      });
      if (!applied.ok) return applied;
      if (applied.duplicate) return { ok:true, duplicate:true, evidenceId };
      let saved = false;
      try { saved = await projects.compareAndSwapInWorkspace(project.workspaceId, project.projectId, project.version, applied.project); }
      catch (_) { return { ok:false, code:'PROJECT_EVIDENCE_UNLINK_PERSISTENCE_UNCERTAIN', retrySafe:false }; }
      if (!saved) return { ok:false, code:'PROJECT_VERSION_CONFLICT', retrySafe:true };
      return { ok:true, evidenceId, projectVersion:applied.project.version };
    },
    /**
     * Read-only consistency inspection across the project aggregate, lifecycle ledger
     * and append-only event history. Returns identifiers and discrepancy codes only.
     * It never repairs, deletes, or exposes storage references or file contents.
     */
    async inspectEvidenceConsistency({ actorId, projectId, limit=200 } = {}) {
      if (![actorId,projectId].every(v => ID.test(v || '')) || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
        return { ok:false, code:'PROJECT_EVIDENCE_CONSISTENCY_QUERY_INVALID' };
      }
      try {
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok:false, code:'PROJECT_NOT_FOUND' };
      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok:false, code:'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe:true };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return { ok:false, code:'PROJECT_CLOCK_INVALID' };
      // A full consistency audit can reveal the existence of evidence records.
      // Require authority for every evidence classification before running it.
      for (const permissionKey of ['project.read','audit.read','project.evidence.read.confidential','project.evidence.read.restricted']) {
        const permission = await authority.authorize({
          actorId, organizationId:resolved.organizationId,
          businessId:resolved.businessId ?? null, permissionKey, now:timestamp
        });
        if (permission.ok !== true || permission.allowed !== true) {
          return { ok:false, code:'PROJECT_EVIDENCE_AUDIT_NOT_AUTHORIZED' };
        }
      }
      const listed = await evidenceLedger.listByProject({ projectId, workspaceId:project.workspaceId, limit });
      if (listed?.ok !== true) return listed;
      const ledgerRecords = listed.records || [];
      const aggregateRecords = Array.isArray(project.evidenceRecords) ? project.evidenceRecords : [];
      const visibleLedgerRecords = ledgerRecords;
      const visibleAggregateRecords = aggregateRecords;
      const ledgerById = new Map(visibleLedgerRecords.map(record => [record.evidenceId,record]));
      const aggregateById = new Map(visibleAggregateRecords.map(record => [record.evidenceId,record]));
      const discrepancies = [];
      const add = (evidenceId, code) => discrepancies.push({ evidenceId, code });
      for (const record of visibleLedgerRecords) {
        const aggregate = aggregateById.get(record.evidenceId);
        if (record.status === 'AVAILABLE' && record.registrationStatus === 'PENDING') add(record.evidenceId,'REGISTRATION_PENDING');
        if (record.status === 'AVAILABLE' && !aggregate && record.registrationStatus === 'REGISTERED') add(record.evidenceId,'REGISTERED_BUT_MISSING_FROM_PROJECT');
        else if (record.status === 'AVAILABLE' && !aggregate && record.registrationStatus === 'NOT_REQUIRED') add(record.evidenceId,'AVAILABLE_WITHOUT_PROJECT_REFERENCE');
        if (aggregate && (aggregate.storageRef !== record.storageRef || aggregate.sha256 !== record.sha256 ||
            aggregate.classification !== record.classification)) add(record.evidenceId,'AGGREGATE_LEDGER_METADATA_MISMATCH');
        if (record.status !== 'AVAILABLE' && aggregate) add(record.evidenceId,'PROJECT_REFERENCES_NON_AVAILABLE_EVIDENCE');
        const history = await evidenceAuditStore.list({
          evidenceId:record.evidenceId, projectId, workspaceId:project.workspaceId, limit:500
        });
        if (history?.ok !== true) return { ok:false, code:'PROJECT_EVIDENCE_AUDIT_UNAVAILABLE', retrySafe:true };
        const events = history.events || [];
        if (record.version > 500 || events.length !== record.version) {
          add(record.evidenceId,'AUDIT_HISTORY_INCOMPLETE');
        } else {
          let previous = null;
          let valid = events.length > 0;
          const allowedTransitions = {
            INITIATED:['QUARANTINED','REJECTED','DELETE_PENDING'],
            QUARANTINED:['SCANNING','REJECTED','DELETE_PENDING'],
            SCANNING:['AVAILABLE','QUARANTINED','REJECTED','DELETE_PENDING'],
            AVAILABLE:['DELETE_PENDING'], REJECTED:['DELETE_PENDING'],
            DELETE_PENDING:['DELETED'], DELETED:[]
          };
          for (let i=0;i<events.length;i++) {
            const event=events[i];
            const identityMatches = event.evidence_id === record.evidenceId &&
              event.project_id === projectId && event.workspace_id === project.workspaceId;
            const initialEvent = i===0 && event.from_status === null && event.to_status === 'INITIATED';
            const transitionValid = i>0 && event.from_status === previous &&
              (allowedTransitions[previous] || []).includes(event.to_status);
            if (!identityMatches || event.evidence_version !== i+1 ||
                !(initialEvent || transitionValid)) valid=false;
            previous=event.to_status;
          }
          if (!valid || previous !== record.status) add(record.evidenceId,'AUDIT_LEDGER_STATE_MISMATCH');
        }
      }
      for (const record of visibleAggregateRecords) {
        if (!ledgerById.has(record.evidenceId)) add(record.evidenceId,'PROJECT_REFERENCE_WITHOUT_LEDGER_RECORD');
      }
      return {
        ok:true, projectId, inspectedLedgerRecords:visibleLedgerRecords.length,
        inspectedProjectReferences:visibleAggregateRecords.length,
        incomplete:listed.hasMore === true,
        discrepancies
      };
      } catch (_) {
        return { ok:false, code:'PROJECT_EVIDENCE_CONSISTENCY_UNAVAILABLE', retrySafe:true };
      }
    },

    /**
     * Read evidence lifecycle history only with both project read and organisation audit authority.
     */
    async readEvidenceAudit({ actorId, projectId, evidenceId, limit=100 } = {}) {
      if (![actorId,projectId,evidenceId].every(v => ID.test(v || '')) || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) return { ok:false, code:'PROJECT_EVIDENCE_AUDIT_QUERY_INVALID' };
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok:false, code:'PROJECT_NOT_FOUND' };
      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok:false, code:'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe:true };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return { ok:false, code:'PROJECT_CLOCK_INVALID' };
      for (const permissionKey of ['project.read','audit.read']) {
        const permission = await authority.authorize({ actorId, organizationId:resolved.organizationId, businessId:resolved.businessId ?? null, permissionKey, now:timestamp });
        if (permission.ok !== true || permission.allowed !== true) return { ok:false, code:'PROJECT_EVIDENCE_AUDIT_NOT_AUTHORIZED' };
      }
      const record = await evidenceLedger.get({ evidenceId, projectId, workspaceId:project.workspaceId });
      if (!record) return { ok:false, code:'PROJECT_EVIDENCE_NOT_FOUND' };
      return evidenceAuditStore.list({ evidenceId, projectId, workspaceId:project.workspaceId, limit });
    },
    /**
     * Read an existing project evidence object only after project and
     * classification-specific authority checks. No caller-supplied storage key.
     */
    async readEvidence({ actorId, projectId, evidenceId } = {}) {
      if (!ID.test(actorId || '') || !ID.test(projectId || '') || !ID.test(evidenceId || '')) {
        return { ok: false, code: 'PROJECT_EVIDENCE_READ_INVALID' };
      }
      if (!evidenceStorage) return { ok: false, code: 'PROJECT_EVIDENCE_STORAGE_NOT_CONFIGURED' };
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      return readProjectEvidence({
        actorId, project, evidenceId, storage: evidenceStorage,
        authorize: async (permissionKey) => {
          const result = await authority.authorize({
            actorId,
            organizationId: resolved.organizationId,
            businessId: resolved.businessId ?? null,
            permissionKey,
            now: timestamp
          });
          return result.ok === true && result.allowed === true;
        }
      });
    },

    /**
     * Validate a typed command against the current project and live grants
     * without consuming approvals or writing project state. Approval callbacks
     * are intentionally simulated here; the real one-time approval is consumed
     * only by applyCommand after Core's independent action approval.
     */
    async previewCommand({ actorId, projectId, command } = {}) {
      if (!ID.test(actorId || '') || !ID.test(projectId || '') ||
          !command || typeof command !== 'object' || Array.isArray(command) ||
          !ID.test(command.commandId || '')) {
        return { ok: false, code: 'PROJECT_PREVIEW_INPUT_INVALID' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      let readAccess;
      try {
        readAccess = await authority.authorize({
          actorId, organizationId: resolved.organizationId,
          businessId: resolved.businessId ?? null, permissionKey: 'project.read', now: timestamp
        });
      } catch (_) {
        return { ok: false, code: 'PROJECT_AUTHORITY_UNAVAILABLE', retrySafe: true };
      }
      if (readAccess.ok !== true || readAccess.allowed !== true) {
        return { ok: false, code: 'PROJECT_ACCESS_NOT_AUTHORIZED' };
      }
      const boundCommand = { ...command, expectedVersion: project.version };
      const previewed = await applyProjectCommand({
        project, command: boundCommand, now: timestamp,
        context: {
          actorId,
          authorize: async ({ permission }) => {
            const grant = await authority.authorize({
              actorId, organizationId: resolved.organizationId,
              businessId: resolved.businessId ?? null, permissionKey: permission, now: timestamp
            });
            return grant.ok === true && grant.allowed === true;
          },
          isActorInWorkspace: async ({ actorId: targetActorId }) => {
            const membership = await authority.isActiveMember({
              actorId: targetActorId, organizationId: resolved.organizationId
            });
            return membership.ok === true && membership.active === true;
          },
          verifyApproval: async (binding) => {
            const expected = {
              'project.schedule.baseline': ['SCHEDULE_BASELINE_SET', boundCommand.baseline?.approvalRef],
              'project.budget.baseline': ['BUDGET_BASELINE_SET', boundCommand.baseline?.approvalRef],
              'project.procurement.award': ['PROCUREMENT_AWARD_PROPOSE', boundCommand.award?.approvalRef],
              'project.lifecycle.complete': ['PROJECT_COMPLETE', boundCommand.approvalRef]
            }[binding.action];
            return !!expected && binding.actorId === actorId &&
              binding.workspaceId === project.workspaceId &&
              binding.projectId === project.projectId &&
              expected[0] === boundCommand.type &&
              expected[1] === boundCommand.commandId;
          }
        }
      });
      if (!previewed.ok) return previewed;
      return {
        ok: true,
        command: boundCommand,
        project: { projectId: project.projectId, name: project.name, status: project.status, version: project.version },
        preview: {
          commandType: boundCommand.type,
          expectedVersion: project.version,
          resultingVersion: project.version + 1,
          projectName: project.name,
          notice: 'Validated against current project state and permissions. No project change or approval consumption occurred.'
        }
      };
    },

    /**
     * Create a pending, version-bound approval after the exact command preview
     * has been shown. This does not approve or execute the command.
     */
    async issueApproval({ actorId, projectId, action, approvalRef, command, expiresAt } = {}) {
      if (!ID.test(actorId || '') || !ID.test(projectId || '') ||
          typeof action !== 'string' || typeof approvalRef !== 'string' ||
          !command || typeof command !== 'object' || Array.isArray(command)) {
        return { ok: false, code: 'PROJECT_APPROVAL_INPUT_INVALID' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
        return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      }
      const allowedActions = {
        'project.schedule.baseline': 'SCHEDULE_BASELINE_SET',
        'project.budget.baseline': 'BUDGET_BASELINE_SET',
        'project.procurement.award': 'PROCUREMENT_AWARD_PROPOSE',
        'project.lifecycle.complete': 'PROJECT_COMPLETE'
      };
      if (allowedActions[action] !== command.type || command.expectedVersion !== project.version) {
        return { ok: false, code: 'PROJECT_APPROVAL_BINDING_INVALID' };
      }
      const permission = await authority.authorize({
        actorId,
        organizationId: resolved.organizationId,
        businessId: resolved.businessId ?? null,
        permissionKey: action,
        now: timestamp
      });
      if (permission.ok !== true || permission.allowed !== true) {
        return { ok: false, code: 'PROJECT_ACTION_NOT_AUTHORIZED' };
      }
      const issued = await issueProjectApproval(projectApprovalStore, {
        actorId,
        workspaceId: project.workspaceId,
        projectId: project.projectId,
        action,
        approvalRef,
        command,
        expectedProjectVersion: project.version,
        expiresAt
      }, timestamp);
      if (!issued.ok) return issued;
      return {
        ok: true,
        approval: {
          approvalId: issued.approval.approvalId,
          action: issued.approval.actionId,
          stateVersion: issued.approval.stateVersion,
          expiresAt: issued.approval.expiresAt,
          status: issued.approval.status
        }
      };
    },

    /**
     * Read-only proof that a specific command was durably applied. The caller
     * cannot supply a workspace or organisation; access is resolved from the
     * persisted project and checked against current project.read authority.
     */
    async readCommandStatus({ actorId, projectId, commandId } = {}) {
      if (!ID.test(actorId || '') || !ID.test(projectId || '') || !ID.test(commandId || '')) {
        return { ok: false, code: 'PROJECT_COMMAND_STATUS_INPUT_INVALID' };
      }
      const project = await projects.getByProjectId(projectId);
      if (!project) return { ok: false, code: 'PROJECT_NOT_FOUND' };
      const resolved = await resolveAuthority(actorId, project.workspaceId);
      if (!resolved) return { ok: false, code: 'PROJECT_WORKSPACE_AUTHORITY_UNAVAILABLE', retrySafe: true };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return { ok: false, code: 'PROJECT_CLOCK_INVALID' };
      if (actorId !== project.ownerActorId) {
        const access = await authority.authorize({
          actorId, organizationId: resolved.organizationId,
          businessId: resolved.businessId ?? null, permissionKey: 'project.read', now: timestamp
        });
        if (access.ok !== true || access.allowed !== true) {
          return { ok: false, code: 'PROJECT_ACCESS_NOT_AUTHORIZED' };
        }
      }
      const event = (project.events || []).find((item) => item.commandId === commandId) || null;
      return {
        ok: true,
        applied: !!event,
        project: { projectId: project.projectId, version: project.version, status: project.status },
        event: event ? Object.fromEntries(Object.entries(event).filter(([key]) => key !== 'fingerprint')) : null
      };
    },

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
              // Consume an actor-, project-, action-, payload- and version-bound
              // single-use approval. A custom verifier is a trusted composition override.
              if (binding.actorId !== actorId ||
                  binding.workspaceId !== project.workspaceId ||
                  binding.projectId !== project.projectId ||
                  !['project.schedule.baseline', 'project.budget.baseline', 'project.procurement.award', 'project.lifecycle.complete'].includes(binding.action)) {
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

      const approvalRequired = ['SCHEDULE_BASELINE_SET', 'BUDGET_BASELINE_SET',
        'PROCUREMENT_AWARD_PROPOSE', 'PROJECT_COMPLETE'].includes(command.type);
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
  };
  return Object.freeze(service);
}
