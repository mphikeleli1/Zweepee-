import { validateProjectReminderPreference } from './projectReminderPolicy.js';

const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const validTime = (value) => Number.isSafeInteger(value) && value >= 0;

function decodePreference(row) {
  if (!row || typeof row.project_id !== 'string' || typeof row.actor_id !== 'string') return null;
  let leadTimesMs;
  try { leadTimesMs = JSON.parse(row.lead_times_json); } catch (_) { return null; }
  const preference = {
    projectId: row.project_id,
    actorId: row.actor_id,
    enabled: row.enabled === 1,
    receiveEscalations: row.receive_escalations === 1,
    channel: row.channel,
    timeZone: row.time_zone,
    leadTimesMs,
    consentedAt: row.consented_at ?? null,
    revokedAt: row.revoked_at ?? null
  };
  return validateProjectReminderPreference(preference).ok ? preference : null;
}

export function createD1ProjectReminderStore(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }

  return Object.freeze({
    async setPreference({
      projectId, workspaceId, actorId, enabled, receiveEscalations = false, channel = 'WHATSAPP',
      timeZone = 'Africa/Johannesburg', leadTimesMs = [24 * 60 * 60 * 1000, 0],
      consentedAt = null, revokedAt = null, now
    } = {}) {
      if (![projectId, workspaceId, actorId].every((value) => ID.test(value || '')) ||
          !validTime(now)) return { ok: false, code: 'PROJECT_REMINDER_PREFERENCE_SCOPE_INVALID' };
      const preference = {
        projectId, actorId, enabled, receiveEscalations, channel, timeZone, leadTimesMs,
        consentedAt: enabled ? consentedAt : (consentedAt ?? null)
      };
      const valid = validateProjectReminderPreference(preference);
      if (!valid.ok) return valid;
      if (enabled !== true && enabled !== false) {
        return { ok: false, code: 'PROJECT_REMINDER_PREFERENCE_INVALID' };
      }
      try {
        const result = await db.prepare(`INSERT INTO core_v2_project_reminder_preferences
          (project_id, workspace_id, actor_id, enabled, receive_escalations, channel, time_zone, lead_times_json,
           consented_at, revoked_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(project_id, actor_id) DO UPDATE SET
            workspace_id=excluded.workspace_id, enabled=excluded.enabled,
            receive_escalations=excluded.receive_escalations, channel=excluded.channel, time_zone=excluded.time_zone,
            lead_times_json=excluded.lead_times_json,
            consented_at=excluded.consented_at, revoked_at=excluded.revoked_at,
            updated_at=excluded.updated_at`)
          .bind(projectId, workspaceId, actorId, enabled ? 1 : 0, receiveEscalations ? 1 : 0,
            channel, timeZone, JSON.stringify(leadTimesMs), consentedAt, revokedAt, now).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true, projectId, actorId, enabled }
          : { ok: false, code: 'PROJECT_REMINDER_PREFERENCE_NOT_SAVED' };
      } catch (_) {
        return { ok: false, code: 'PROJECT_REMINDER_PREFERENCE_NOT_SAVED', retrySafe: true };
      }
    },

    async listEnabledPreferences(projectId) {
      if (!ID.test(projectId || '')) return [];
      const result = await db.prepare(`SELECT project_id, actor_id, enabled, receive_escalations, channel,
        time_zone, lead_times_json, consented_at, revoked_at
        FROM core_v2_project_reminder_preferences
        WHERE project_id = ? AND enabled = 1
        ORDER BY actor_id ASC`).bind(projectId).all();
      return (Array.isArray(result?.results) ? result.results : [])
        .map(decodePreference).filter(Boolean);
    },

    async reconcileProject({ projectId, workspaceId, plans = [], now } = {}) {
      if (![projectId, workspaceId].every((value) => ID.test(value || '')) ||
          !validTime(now) || !Array.isArray(plans) ||
          plans.some((plan) => !plan || plan.projectId !== projectId ||
            plan.workspaceId !== workspaceId || typeof plan.dedupeKey !== 'string' ||
            plan.dedupeKey.length > 1024 || !ID.test(plan.workItemId || '') ||
            !ID.test(plan.recipientActorId || '') || !validTime(plan.dueAt) ||
            !validTime(plan.scheduledAt) || !['LEAD_TIME', 'AT_DUE', 'ESCALATION'].includes(plan.reminderKind))) {
        return { ok: false, code: 'PROJECT_REMINDER_RECONCILIATION_INVALID' };
      }
      try {
        const existing = await db.prepare(`SELECT dedupe_key FROM core_v2_project_reminder_outbox
          WHERE project_id = ? AND state = 'PENDING'`).bind(projectId).all();
        const activeKeys = new Set(plans.map((plan) => plan.dedupeKey));
        const statements = [];
        for (const row of (existing?.results || [])) {
          if (!activeKeys.has(row.dedupe_key)) {
            statements.push(db.prepare(`UPDATE core_v2_project_reminder_outbox
              SET state='CANCELLED', updated_at=?
              WHERE dedupe_key=? AND project_id=? AND state='PENDING'`)
              .bind(now, row.dedupe_key, projectId));
          }
        }
        for (const plan of plans) {
          statements.push(db.prepare(`INSERT OR IGNORE INTO core_v2_project_reminder_outbox
            (dedupe_key, project_id, workspace_id, work_item_id, recipient_actor_id,
             reminder_kind, due_at, scheduled_at, state, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`)
            .bind(plan.dedupeKey, projectId, workspaceId, plan.workItemId,
              plan.recipientActorId, plan.reminderKind, plan.dueAt,
              plan.scheduledAt, now, now));
        }
        if (statements.length) await db.batch(statements);
        return { ok: true, planned: plans.length, statements: statements.length };
      } catch (_) {
        return { ok: false, code: 'PROJECT_REMINDER_RECONCILIATION_UNAVAILABLE', retrySafe: true };
      }
    },

    async claimDue({ now, leaseMs = 2 * 60 * 1000 } = {}) {
      if (!validTime(now) || !Number.isSafeInteger(leaseMs) || leaseMs < 1000 ||
          leaseMs > 15 * 60 * 1000) return { ok: false, code: 'PROJECT_REMINDER_CLAIM_INVALID' };
      try {
        // An expired in-flight delivery is ambiguous: quarantine it rather than
        // retrying and risking duplicate WhatsApp notifications.
        await db.prepare(`UPDATE core_v2_project_reminder_outbox
          SET state='UNCERTAIN', lease_until=NULL, last_error_code='DELIVERY_LEASE_EXPIRED',
              updated_at=?
          WHERE state='CLAIMED' AND lease_until <= ?`).bind(now, now).run();
        const row = await db.prepare(`UPDATE core_v2_project_reminder_outbox
          SET state='CLAIMED', claimed_at=?, lease_until=?,
              attempt_count=attempt_count+1, updated_at=?
          WHERE dedupe_key = (
            SELECT dedupe_key FROM core_v2_project_reminder_outbox
            WHERE state='PENDING' AND scheduled_at <= ?
            ORDER BY scheduled_at ASC, created_at ASC LIMIT 1
          ) AND state='PENDING'
          RETURNING dedupe_key, project_id, workspace_id, work_item_id,
            recipient_actor_id, reminder_kind, due_at, scheduled_at,
            attempt_count, lease_until`)
          .bind(now, now + leaseMs, now, now).first();
        return { ok: true, reminder: row || null };
      } catch (_) {
        return { ok: false, code: 'PROJECT_REMINDER_CLAIM_UNAVAILABLE', retrySafe: true };
      }
    },

    async markSent({ dedupeKey, now, providerMessageId } = {}) {
      if (typeof dedupeKey !== 'string' || dedupeKey.length > 1024 || !validTime(now) ||
          typeof providerMessageId !== 'string' || !providerMessageId.trim() ||
          providerMessageId.length > 200) return { ok: false, code: 'PROJECT_REMINDER_SENT_INPUT_INVALID' };
      try {
        const result = await db.prepare(`UPDATE core_v2_project_reminder_outbox
          SET state='SENT', sent_at=?, updated_at=?, lease_until=NULL,
              provider_message_id=?, last_error_code=NULL
          WHERE dedupe_key=? AND state='CLAIMED'`)
          .bind(now, now, providerMessageId, dedupeKey).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true } : { ok: false, code: 'PROJECT_REMINDER_NOT_CLAIMED' };
      } catch (_) { return { ok: false, code: 'PROJECT_REMINDER_UPDATE_UNAVAILABLE', retrySafe: true }; }
    },

    async markUncertain({ dedupeKey, now, errorCode = 'DELIVERY_OUTCOME_UNKNOWN' } = {}) {
      if (typeof dedupeKey !== 'string' || dedupeKey.length > 1024 || !validTime(now) ||
          typeof errorCode !== 'string' || !/^[A-Z0-9_]{1,80}$/.test(errorCode)) {
        return { ok: false, code: 'PROJECT_REMINDER_UPDATE_INVALID' };
      }
      try {
        const result = await db.prepare(`UPDATE core_v2_project_reminder_outbox
          SET state='UNCERTAIN', lease_until=NULL, last_error_code=?, updated_at=?
          WHERE dedupe_key=? AND state='CLAIMED'`).bind(errorCode, now, dedupeKey).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true } : { ok: false, code: 'PROJECT_REMINDER_NOT_CLAIMED' };
      } catch (_) { return { ok: false, code: 'PROJECT_REMINDER_UPDATE_UNAVAILABLE', retrySafe: true }; }
    },

    async releaseClaim({ dedupeKey, now, retryAfterMs = 5 * 60 * 1000, errorCode = 'DELIVERY_NOT_ATTEMPTED' } = {}) {
      if (typeof dedupeKey !== 'string' || !dedupeKey.trim() || dedupeKey.length > 1024 ||
          !validTime(now) || !Number.isSafeInteger(retryAfterMs) ||
          retryAfterMs < 60 * 1000 || retryAfterMs > 60 * 60 * 1000 ||
          typeof errorCode !== 'string' || !/^[A-Z0-9_]{1,80}$/.test(errorCode)) {
        return { ok: false, code: 'PROJECT_REMINDER_RELEASE_INPUT_INVALID' };
      }
      try {
        const result = await db.prepare(`UPDATE core_v2_project_reminder_outbox
          SET state='PENDING', lease_until=NULL, claimed_at=NULL,
              scheduled_at=MAX(scheduled_at, ?), last_error_code=?, updated_at=?
          WHERE dedupe_key=? AND state='CLAIMED'`)
          .bind(now + retryAfterMs, errorCode, now, dedupeKey).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true, retryAt: now + retryAfterMs }
          : { ok: false, code: 'PROJECT_REMINDER_NOT_CLAIMED' };
      } catch (_) {
        return { ok: false, code: 'PROJECT_REMINDER_RELEASE_UNAVAILABLE', retrySafe: true };
      }
    },

    /**
     * Record an authenticated Green-API status callback against the exact
     * provider message ID issued by mrAI. Raw provider descriptions are never
     * persisted; only a bounded failure category is retained.
     */
    async recordGreenApiDeliveryReceipt({
      providerMessageId, status, providerTimestamp, receivedAt, failureCode = null
    } = {}) {
      const allowed = {
        sent: 'SENT', delivered: 'DELIVERED', read: 'READ',
        failed: 'FAILED', noAccount: 'UNDELIVERABLE', notInGroup: 'UNDELIVERABLE',
        suspended: 'SUSPENDED', yellowCard: 'SUSPENDED', noActiveSession: 'FAILED'
      };
      if (typeof providerMessageId !== 'string' || !providerMessageId.trim() ||
          providerMessageId.length > 200 || !allowed[status] ||
          !validTime(providerTimestamp) || !validTime(receivedAt) ||
          (failureCode !== null && (typeof failureCode !== 'string' || !/^[A-Z0-9_]{1,80}$/.test(failureCode)))) {
        return { ok: false, code: 'PROJECT_REMINDER_RECEIPT_INPUT_INVALID' };
      }
      const normalized = allowed[status];
      const receiptKey = 'green-api:' + providerMessageId + ':' + normalized + ':' + providerTimestamp;
      try {
        const matched = await db.prepare(`SELECT dedupe_key FROM core_v2_project_reminder_outbox
          WHERE provider_message_id=? AND state='SENT' LIMIT 1`)
          .bind(providerMessageId).first();
        if (!matched?.dedupe_key) return { ok: true, matched: false, ignored: true };
        const inserted = await db.prepare(`INSERT OR IGNORE INTO core_v2_project_reminder_delivery_receipts
          (receipt_key, provider, provider_message_id, outbox_dedupe_key, status,
           provider_timestamp, received_at, failure_code)
          VALUES (?, 'GREEN_API', ?, ?, ?, ?, ?, ?)`)
          .bind(receiptKey, providerMessageId, matched.dedupe_key, normalized,
            providerTimestamp, receivedAt, failureCode).run();
        const duplicate = Number(inserted?.meta?.changes || 0) !== 1;
        if (duplicate) return { ok: true, matched: true, duplicate: true, status: normalized };
        const latestReceipt = await db.prepare(`SELECT MAX(provider_timestamp) AS latest_timestamp
          FROM core_v2_project_reminder_delivery_receipts
          WHERE outbox_dedupe_key=?`).bind(matched.dedupe_key).first();
        if (Number.isSafeInteger(latestReceipt?.latest_timestamp) &&
            providerTimestamp < latestReceipt.latest_timestamp) {
          return { ok: true, matched: true, duplicate: false, stale: true, status: normalized };
        }
        const result = await db.prepare(`UPDATE core_v2_project_reminder_outbox
          SET delivery_status = CASE
                WHEN delivery_status='READ' THEN 'READ'
                WHEN delivery_status='DELIVERED' AND ? IN ('SENT','FAILED','UNDELIVERABLE','SUSPENDED') THEN 'DELIVERED'
                WHEN delivery_status='SENT' AND ? IN ('FAILED','UNDELIVERABLE','SUSPENDED') THEN ?
                WHEN ? IN ('SENT','DELIVERED','READ') THEN ?
                ELSE delivery_status END,
              delivered_at = CASE WHEN ? IN ('DELIVERED','READ') THEN COALESCE(delivered_at, ?) ELSE delivered_at END,
              read_at = CASE WHEN ?='READ' THEN COALESCE(read_at, ?) ELSE read_at END,
              delivery_failure_code = CASE
                WHEN ? IN ('SENT','DELIVERED','READ') THEN NULL
                WHEN ? IN ('FAILED','UNDELIVERABLE','SUSPENDED') THEN ?
                ELSE delivery_failure_code END,
              updated_at=MAX(updated_at, ?)
          WHERE dedupe_key=? AND provider_message_id=? AND state='SENT'`)
          .bind(normalized, normalized, normalized, normalized, normalized,
            normalized, providerTimestamp, normalized, providerTimestamp,
            normalized, normalized, failureCode, receivedAt,
            matched.dedupe_key, providerMessageId).run();
        return Number(result?.meta?.changes || 0) === 1
          ? { ok: true, matched: true, duplicate: false, status: normalized }
          : { ok: false, code: 'PROJECT_REMINDER_RECEIPT_TARGET_CHANGED' };
      } catch (_) {
        return { ok: false, code: 'PROJECT_REMINDER_RECEIPT_PERSISTENCE_UNAVAILABLE', retrySafe: true };
      }
    },

    async readDeliverySummary({ projectId } = {}) {
      if (!ID.test(projectId || '')) return { ok: false, code: 'PROJECT_REMINDER_STATUS_QUERY_INVALID' };
      try {
        const rows = await db.prepare(`SELECT reminder_kind, state, delivery_status, COUNT(*) AS count,
            MAX(updated_at) AS latest_at
          FROM core_v2_project_reminder_outbox
          WHERE project_id=?
          GROUP BY reminder_kind, state, delivery_status
          ORDER BY reminder_kind, state, delivery_status`).bind(projectId).all();
        const recent = await db.prepare(`SELECT reminder_kind, state, delivery_status,
            created_at, updated_at, sent_at, delivered_at, read_at, last_error_code,
            delivery_failure_code
          FROM core_v2_project_reminder_outbox
          WHERE project_id=?
          ORDER BY updated_at DESC LIMIT 20`).bind(projectId).all();
        return {
          ok: true,
          counts: (rows?.results || []).map(row => ({
            reminderKind: row.reminder_kind, state: row.state,
            deliveryStatus: row.delivery_status, count: Number(row.count || 0),
            latestAt: row.latest_at
          })),
          recent: (recent?.results || []).map(row => ({
            reminderKind: row.reminder_kind, state: row.state,
            deliveryStatus: row.delivery_status, createdAt: row.created_at,
            updatedAt: row.updated_at, sentAt: row.sent_at,
            deliveredAt: row.delivered_at, readAt: row.read_at,
            errorCode: row.last_error_code || row.delivery_failure_code || null
          }))
        };
      } catch (_) {
        return { ok: false, code: 'PROJECT_REMINDER_STATUS_UNAVAILABLE', retrySafe: true };
      }
    },

    async cancelPendingForActor({ projectId, actorId, now } = {}) {
      if (![projectId, actorId].every((value) => ID.test(value || '')) || !validTime(now)) {
        return { ok: false, code: 'PROJECT_REMINDER_CANCEL_INVALID' };
      }
      try {
        const result = await db.prepare(`UPDATE core_v2_project_reminder_outbox
          SET state='CANCELLED', updated_at=?
          WHERE project_id=? AND recipient_actor_id=? AND state='PENDING'`)
          .bind(now, projectId, actorId).run();
        return { ok: true, cancelled: Number(result?.meta?.changes || 0) };
      } catch (_) { return { ok: false, code: 'PROJECT_REMINDER_CANCEL_UNAVAILABLE', retrySafe: true }; }
    }
  });
}
