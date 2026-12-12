/**
 * Universal, fail-closed execution engine.
 *
 * Every destination adapter follows the same contract:
 * prepare -> explicit user approval of the exact payload -> provider execution
 * -> provider-confirmed evidence -> tracked outcome.
 * This module never treats a prepared pack, attempted request, or unverified
 * response as a completed external action.
 */
const nowIso = () => new Date().toISOString();
const makeId = () => `exec_${crypto.randomUUID()}`;

export async function hashExecutionPayload(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

import { AgentSelfAwareness } from '../agents/selfAwareness.js';

const safeJson = (value) => {
  try { return JSON.stringify(value ?? {}); } catch { return '{}'; }
};

export class AgentExecutionEngine {
  constructor(db, { adapters = {}, selfAwareness = null, clock = nowIso, idFactory = makeId } = {}) {
    this.db = db;
    this.adapters = adapters;
    this.selfAwareness = selfAwareness || new AgentSelfAwareness(db);
    this.clock = clock;
    this.idFactory = idFactory;
  }

  async reflectOutcome(row, outcome, details = {}) {
    // Cross-destination operational learning is telemetry only; it cannot change execution state.
    try {
      if (!this.selfAwareness?.recordOutcome || !row?.actor_id) return;
      await this.selfAwareness.recordOutcome(row.actor_id, {
        action: String(row.action || 'EXECUTION').slice(0, 80),
        destination: String(row.destination || 'UNKNOWN').slice(0, 80),
        outcome,
        providerReference: details.providerReference || null,
        verified: details.verified === true,
        status: details.status || outcome
      });
    } catch (_) { /* provider execution remains authoritative */ }
  }

  async prepare({ actorId, destination, action, payload, summary, expiresAt } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    if (![actorId, destination, action].every((v) => typeof v === 'string' && v.trim()) ||
        !payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { success: false, status: 'INVALID_EXECUTION_REQUEST' };
    }
    const executionId = this.idFactory();
    const payloadHash = await hashExecutionPayload(payload);
    const createdAt = this.clock();
    const expiry = expiresAt || new Date(Date.parse(createdAt) + 10 * 60 * 1000).toISOString();
    await this.db.prepare(`
      INSERT INTO agent_executions
        (execution_id, actor_id, destination, action, status, payload_json,
         payload_hash, summary, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'AWAITING_APPROVAL', ?, ?, ?, ?, ?, ?)
    `).bind(executionId, actorId, destination, action, safeJson(payload), payloadHash,
      String(summary || '').slice(0, 1000), expiry, createdAt, createdAt).run();
    return {
      success: true, status: 'AWAITING_APPROVAL', executionId, payloadHash,
      destination, action, summary: String(summary || ''),
      expiresAt: expiry
    };
  }

  async executeApproved(executionId, approval = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const row = await this.db.prepare(
      'SELECT * FROM agent_executions WHERE execution_id = ?'
    ).bind(executionId).first();
    if (!row) return { success: false, status: 'EXECUTION_NOT_FOUND' };
    // No caller-supplied approval object is sufficient. Every consequential
    // execution must present the exact central ledger lock for atomic claim.
    if (!approval.actionApprovalLock) {
      return { success: false, status: 'EXACT_APPROVAL_REQUIRED', executed: false, executionId };
    }
    if (row.status !== 'AWAITING_APPROVAL') {
      return { success: false, status: 'NOT_AWAITING_APPROVAL', currentStatus: row.status };
    }
    if (Date.parse(row.expires_at) <= Date.parse(this.clock())) {
      await this.#setStatus(executionId, 'EXPIRED', 'AWAITING_APPROVAL');
      return { success: false, status: 'APPROVAL_EXPIRED' };
    }
    const payload = (() => { try { return JSON.parse(row.payload_json); } catch { return null; } })();
    const actualHash = await hashExecutionPayload(payload);
    if (!payload || actualHash !== row.payload_hash || approval.payloadHash !== row.payload_hash) {
      await this.#setStatus(executionId, 'REJECTED', 'AWAITING_APPROVAL');
      return { success: false, status: 'APPROVAL_PAYLOAD_MISMATCH' };
    }
    if (approval.approved !== true || !approval.actorId || approval.actorId !== row.actor_id ||
        !approval.approvedAt || !Number.isFinite(Date.parse(approval.approvedAt))) {
      return { success: false, status: 'EXPLICIT_APPROVAL_REQUIRED' };
    }
    const adapter = this.adapters[row.destination];
    const canExecute = !!adapter && typeof adapter.execute === 'function';
    const approvedAt = approval.approvedAt;
    const updatedAt = this.clock();
    const approvalNowMs = Date.parse(updatedAt);

    // For WhatsApp official submissions, consume the exact central approval
    // and claim the execution in one D1 transaction. A crash can therefore
    // never burn an approval while leaving the execution unclaimed.
    if (approval.actionApprovalLock) {
      const lock = approval.actionApprovalLock;
      const actorId = String(row.actor_id || '').replace(/^\+/, '').replace(/@(c\.us|s\.whatsapp\.net)$/i, '');
      if (!/^\d{10,15}$/.test(actorId) ||
          lock.domain !== 'OFFICIAL_SUBMISSION' ||
          lock.action !== 'SUBMIT_OR_LODGE' ||
          row.action !== lock.action ||
          lock.resourceId !== executionId ||
          lock.payloadHash !== row.payload_hash ||
          !Number.isFinite(Number(lock.expiresAt)) ||
          Number(lock.expiresAt) <= approvalNowMs ||
          typeof this.db.batch !== 'function') {
        return { success: false, status: 'EXACT_APPROVAL_REQUIRED', executed: false, executionId };
      }
      const nextState = canExecute ? 'EXECUTING' : 'APPROVED';
      const update = this.db.prepare(`
        UPDATE agent_executions
        SET status=?, approved_at=?, updated_at=?
        WHERE execution_id=? AND actor_id=? AND destination=? AND action=?
          AND status='AWAITING_APPROVAL' AND payload_hash=? AND payload_json=?
          AND expires_at > ?
          AND EXISTS (
            SELECT 1 FROM mrai_action_approval_locks
            WHERE user_id=? AND approval_id=? AND domain=? AND action=?
              AND resource_id=? AND payload_hash=? AND expires_at > ?
          )
      `).bind(nextState, approvedAt, updatedAt, executionId, row.actor_id,
        row.destination, row.action, row.payload_hash, row.payload_json, approvedAt,
        actorId, executionId, lock.domain, lock.action, lock.resourceId,
        lock.payloadHash, approvalNowMs);
      // A consumed approval must leave the permanent ledger tombstone.
      // Keep the tombstone write, execution claim and lock deletion in the same
      // D1 batch so a crash cannot consume without recording the terminal ID.
      const tombstone = this.db.prepare(`
        INSERT INTO mrai_action_approval_tombstones
          (approval_id, user_id, domain, action, resource_id, payload_hash,
           expires_at, terminal_state, terminal_at)
        SELECT l.approval_id, l.user_id, l.domain, l.action, l.resource_id,
          l.payload_hash, l.expires_at, 'CONSUMED', ?
        FROM mrai_action_approval_locks l
        WHERE l.user_id=? AND l.approval_id=? AND l.domain=? AND l.action=?
          AND l.resource_id=? AND l.payload_hash=? AND l.expires_at > ?
          AND EXISTS (
            SELECT 1 FROM agent_executions
            WHERE execution_id=? AND actor_id=? AND status=? AND approved_at=?
              AND payload_hash=? AND payload_json=?
          )
        ON CONFLICT(approval_id) DO NOTHING
      `).bind(approvalNowMs, actorId, executionId, lock.domain, lock.action,
        lock.resourceId, lock.payloadHash, approvalNowMs, executionId,
        row.actor_id, nextState, approvedAt, row.payload_hash, row.payload_json);
      const consume = this.db.prepare(`
        DELETE FROM mrai_action_approval_locks
        WHERE user_id=? AND approval_id=? AND domain=? AND action=?
          AND resource_id=? AND payload_hash=? AND expires_at > ?
          AND EXISTS (
            SELECT 1 FROM mrai_action_approval_tombstones t
            WHERE t.approval_id=? AND t.user_id=? AND t.domain=? AND t.action=?
              AND t.resource_id=? AND t.payload_hash=?
              AND t.terminal_state='CONSUMED' AND t.terminal_at=?
          )
      `).bind(actorId, executionId, lock.domain, lock.action, lock.resourceId,
        lock.payloadHash, approvalNowMs, executionId, actorId, lock.domain,
        lock.action, lock.resourceId, lock.payloadHash, approvalNowMs);
      let batch;
      try { batch = await this.db.batch([update, tombstone, consume]); }
      catch (_) { return { success: false, status: 'APPROVAL_CLAIM_UNCERTAIN', executed: 'UNKNOWN', retryAllowed: false, executionId }; }
      if (Number(batch?.[0]?.meta?.changes || 0) !== 1 ||
          Number(batch?.[2]?.meta?.changes || 0) !== 1) {
        return { success: false, status: 'EXACT_APPROVAL_NOT_CLAIMED', executed: false, executionId };
      }
      if (!canExecute) {
        return { success: false, status: 'PROVIDER_NOT_CONNECTED', executed: false, executionId, approved: true };
      }
    }

    let result;
    try {
      result = await adapter.execute({
        executionId, action: row.action, payload, actorId: row.actor_id,
        idempotencyKey: executionId
      });
    } catch (_) {
      // A timeout/exception can happen after the provider accepted the request.
      // Never tell the caller it definitely did not execute, and never auto-retry.
      await this.#setStatus(executionId, 'EXECUTION_UNCERTAIN', 'EXECUTING');
      await this.reflectOutcome(row, 'OUTCOME_UNCERTAIN', { status: 'EXECUTION_UNCERTAIN' });
      return {
        success: false,
        status: 'EXECUTION_UNCERTAIN',
        executed: 'UNKNOWN',
        retryAllowed: false,
        executionId,
        message: 'The provider did not return a definitive response. Reconcile the provider record before any retry.'
      };
    }

    const evidence = result?.evidence;
    const validEvidence = result?.verified === true && result?.completed === true &&
      evidence && typeof evidence.providerReference === 'string' && evidence.providerReference.trim() &&
      typeof evidence.confirmedAt === 'string' && Number.isFinite(Date.parse(evidence.confirmedAt)) &&
      typeof evidence.sourceUrl === 'string' && /^https:\/\//i.test(evidence.sourceUrl);
    if (!validEvidence) {
      const definiteFailure = result?.definiteFailure === true;
      const failureStatus = String(result?.status || 'PROVIDER_RESPONSE_UNVERIFIED').slice(0, 80);
      await this.#setStatus(executionId, definiteFailure ? 'FAILED' : 'UNVERIFIED_RESPONSE', 'EXECUTING');
      await this.reflectOutcome(row, definiteFailure ? 'DEFINITE_FAILURE' : 'OUTCOME_UNCERTAIN', { status: failureStatus });
      return { success: false, status: definiteFailure ? 'DEFINITE_PROVIDER_FAILURE' : 'UNVERIFIED_PROVIDER_RESPONSE', executed: false, executionId };
    }

    const completedAt = this.clock();
    await this.db.prepare(`
      UPDATE agent_executions SET status='COMPLETED', provider_reference=?,
        evidence_json=?, completed_at=?, updated_at=?
      WHERE execution_id=? AND status='EXECUTING'
    `).bind(evidence.providerReference, safeJson(evidence), completedAt, completedAt, executionId).run();
    await this.reflectOutcome(row, 'VERIFIED_COMPLETION', { providerReference: evidence.providerReference, verified: true, status: 'COMPLETED' });
    return {
      success: true, status: 'COMPLETED', executed: true, executionId,
      providerReference: evidence.providerReference, evidence
    };
  }

  async beginPortalHandoff(executionId, actorId, portalUrl) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const row = await this.db.prepare(
      'SELECT status, actor_id, expires_at, portal_url FROM agent_executions WHERE execution_id=?'
    ).bind(executionId).first();
    if (!row || row.actor_id !== actorId) return { success: false, status: 'EXECUTION_NOT_FOUND' };
    // A portal handoff is downstream of an already-recorded central approval.
    // It must never turn a merely prepared execution into an authorised action.
    if (row.status === 'AWAITING_USER_PORTAL') {
      if (typeof portalUrl !== 'string' || portalUrl !== row.portal_url) {
        return { success: false, status: 'PORTAL_HANDOFF_ALREADY_BOUND' };
      }
      return { success: true, status: 'AWAITING_USER_PORTAL', executionId, portalUrl, reused: true };
    }
    if (row.status !== 'APPROVED') {
      return { success: false, status: 'NOT_ELIGIBLE_FOR_PORTAL_HANDOFF', currentStatus: row.status };
    }
    const now = this.clock();
    const nowMs = Date.parse(now);
    if (!Number.isFinite(nowMs) || Date.parse(row.expires_at) <= nowMs) {
      await this.#setStatus(executionId, 'EXPIRED', 'APPROVED');
      return { success: false, status: 'APPROVAL_EXPIRED' };
    }
    if (typeof portalUrl !== 'string' || !/^https:\/\//i.test(portalUrl)) {
      return { success: false, status: 'INVALID_PORTAL_URL' };
    }
    const nextExpiry = new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
    const updated = await this.db.prepare(`
      UPDATE agent_executions SET status='AWAITING_USER_PORTAL',
        portal_url=?, expires_at=?, updated_at=?
      WHERE execution_id=? AND actor_id=? AND status='APPROVED' AND expires_at > ?
    `).bind(portalUrl, nextExpiry, now, executionId, actorId, now).run();
    if (Number(updated.meta?.changes || 0) !== 1) {
      return { success: false, status: 'PORTAL_HANDOFF_NOT_CLAIMED' };
    }
    return { success: true, status: 'AWAITING_USER_PORTAL', executionId, portalUrl };
  }

  async recordUserReportedSubmission(executionId, actorId, providerReference) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const reference = String(providerReference || '').trim();
    if (!reference || reference.length > 160 || /[\r\n<>\\\\]/.test(reference)) {
      return { success: false, status: 'INVALID_PROVIDER_REFERENCE' };
    }
    const row = await this.db.prepare(
      'SELECT status, actor_id FROM agent_executions WHERE execution_id=?'
    ).bind(executionId).first();
    if (!row || row.actor_id !== actorId) return { success: false, status: 'EXECUTION_NOT_FOUND' };
    if (row.status !== 'AWAITING_USER_PORTAL') {
      return { success: false, status: 'NOT_AWAITING_PORTAL_SUBMISSION', currentStatus: row.status };
    }
    const reportedAt = this.clock();
    await this.db.prepare(`
      UPDATE agent_executions SET status='USER_REPORTED_SUBMISSION',
        user_reported_reference=?, user_reported_at=?, proof_status='AWAITING_PROVIDER_VERIFICATION',
        updated_at=? WHERE execution_id=? AND actor_id=? AND status='AWAITING_USER_PORTAL'
    `).bind(reference, reportedAt, reportedAt, executionId, actorId).run();
    return {
      success: true, status: 'USER_REPORTED_SUBMISSION',
      providerReference: reference, reportedAt,
      note: 'User supplied a reference. Provider receipt or status has not yet been independently verified.'
    };
  }

  async confirmProviderEvidence(input = {}, secret) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    if (!secret || typeof secret !== 'string') return { success: false, status: 'CALLBACK_SECRET_NOT_CONFIGURED' };
    const {
      executionId, providerId, providerReference, confirmedAt, sourceUrl, sentAt, signature
    } = input;
    if (![executionId, providerId, providerReference, confirmedAt, sourceUrl, sentAt, signature]
      .every((value) => typeof value === 'string' && value.trim())) {
      return { success: false, status: 'INVALID_CALLBACK' };
    }
    if (!/^[a-zA-Z0-9._-]{2,80}$/.test(providerId) ||
        !/^https:\/\//i.test(sourceUrl) ||
        !Number.isFinite(Date.parse(confirmedAt)) ||
        !Number.isFinite(Date.parse(sentAt)) ||
        Math.abs(Date.parse(this.clock()) - Date.parse(sentAt)) > 5 * 60 * 1000 ||
        !/^[a-f0-9]{64}$/i.test(signature)) {
      return { success: false, status: 'INVALID_CALLBACK' };
    }
    const signed = [executionId, providerId, providerReference, confirmedAt, sourceUrl, sentAt].join('|');
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
    );
    const signatureBytes = Uint8Array.from(signature.match(/.{2}/g), (pair) => parseInt(pair, 16));
    const verified = await crypto.subtle.verify(
      'HMAC', key, signatureBytes, new TextEncoder().encode(signed)
    );
    if (!verified) return { success: false, status: 'INVALID_CALLBACK_SIGNATURE' };

    const row = await this.db.prepare(
      'SELECT status, user_reported_reference, actor_id, destination, action FROM agent_executions WHERE execution_id=?'
    ).bind(executionId).first();
    if (!row) return { success: false, status: 'EXECUTION_NOT_FOUND' };
    if (!['AWAITING_USER_PORTAL', 'USER_REPORTED_SUBMISSION'].includes(row.status)) {
      return { success: false, status: 'NOT_AWAITING_PROVIDER_CONFIRMATION' };
    }
    if (row.user_reported_reference && row.user_reported_reference !== providerReference) {
      return { success: false, status: 'PROVIDER_REFERENCE_MISMATCH' };
    }
    const evidence = {
      providerId, providerReference, confirmedAt, sourceUrl,
      verification: 'SIGNED_PROVIDER_CALLBACK'
    };
    const completedAt = this.clock();
    const updated = await this.db.prepare(`
      UPDATE agent_executions SET status='COMPLETED', provider_reference=?,
        evidence_json=?, proof_status='PROVIDER_VERIFIED', completed_at=?, updated_at=?
      WHERE execution_id=? AND status IN ('AWAITING_USER_PORTAL','USER_REPORTED_SUBMISSION')
    `).bind(providerReference, safeJson(evidence), completedAt, completedAt, executionId).run();
    if (Number(updated.meta?.changes || 0) !== 1) {
      return { success: false, status: 'CALLBACK_ALREADY_PROCESSED' };
    }
    await this.reflectOutcome(row, 'VERIFIED_COMPLETION', { providerReference, verified: true, status: 'COMPLETED' });
    return { success: true, status: 'COMPLETED', providerReference, evidence };
  }

  async get(executionId, actorId) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const row = await this.db.prepare(
      'SELECT execution_id, destination, action, status, summary, provider_reference, evidence_json, portal_url, user_reported_reference, user_reported_at, proof_status, created_at, approved_at, completed_at, expires_at FROM agent_executions WHERE execution_id=? AND actor_id=?'
    ).bind(executionId, actorId).first();
    if (!row) return { success: false, status: 'EXECUTION_NOT_FOUND' };
    let evidence = null;
    try { evidence = row.evidence_json ? JSON.parse(row.evidence_json) : null; } catch { evidence = null; }
    return { success: true, execution: { ...row, evidence } };
  }

  async #setStatus(executionId, status, expectedStatus) {
    // A late failure/expiry path must never overwrite a newer concurrent claim
    // (for example EXECUTING or COMPLETED) with a stale terminal status.
    if (!expectedStatus) throw new TypeError('EXPECTED_EXECUTION_STATUS_REQUIRED');
    return this.db.prepare(
      'UPDATE agent_executions SET status=?, updated_at=? WHERE execution_id=? AND status=?'
    ).bind(status, this.clock(), executionId, expectedStatus).run();
  }
}
