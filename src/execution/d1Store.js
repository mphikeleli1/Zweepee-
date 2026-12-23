import { EXECUTION_STATES } from './index.js';

const VALID_STATES = new Set(Object.values(EXECUTION_STATES));
const parse = (value, fallback = null) => {
  if (value == null) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
};
const encode = (bytes) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
};
const decode = (value) => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));

async function deriveKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('EXECUTION_DATA_ENCRYPTION_KEY must be at least 32 characters.');
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt','decrypt']);
}
async function encryptJson(value, secret) {
  if (value == null) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(secret);
  const encrypted = await crypto.subtle.encrypt(
    { name:'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value))
  );
  return 'enc:v1:' + encode(new Uint8Array([...iv, ...new Uint8Array(encrypted)]));
}
async function decryptJson(value, secret, fallback = null) {
  if (value == null) return fallback;
  // Backward compatibility for any pre-encryption rows; new writes are always encrypted.
  if (!String(value).startsWith('enc:v1:')) return parse(value, fallback);
  const bytes = decode(String(value).slice(7));
  const iv = bytes.slice(0,12);
  const ciphertext = bytes.slice(12);
  const key = await deriveKey(secret);
  const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv }, key, ciphertext);
  return parse(new TextDecoder().decode(plain), fallback);
}

/** Cloudflare D1 implementation. All user content and provider payloads are encrypted at rest. */
export class D1ExecutionStore {
  constructor(db, encryptionSecret) {
    if (!db?.prepare) throw new TypeError('Cloudflare D1 binding is required');
    if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
      throw new TypeError('Execution data encryption key is required');
    }
    this.db = db;
    this.encryptionSecret = encryptionSecret;
  }

  async get(id) {
    const row = await this.db.prepare(
      'SELECT * FROM mrai_executions WHERE id = ?'
    ).bind(id).first();
    if (!row) return null;
    const secret = this.encryptionSecret;
    return {
      id: row.id, userId: row.user_id, provider: row.provider, domain: row.domain,
      action: row.action, accountId: row.account_id, state: row.state,
      previewVersion: row.preview_version, preview: await decryptJson(row.preview_json, secret, {}),
      operation: await decryptJson(row.operation_json, secret, {}),
      submission: await decryptJson(row.submission_json, secret),
      evidence: await decryptJson(row.evidence_json, secret),
      errorCode: row.error_code,
      createdAt: row.created_at, updatedAt: row.updated_at,
      approvedAt: row.approved_at, submittedAt: row.submitted_at, verifiedAt: row.verified_at,
      recoveryLeaseUntil: row.recovery_lease_until
    };
  }

  async create(item) {
    if (!VALID_STATES.has(item.state)) throw new Error('INVALID_EXECUTION_STATE');
    await this.db.prepare(`
      INSERT INTO mrai_executions
      (id,user_id,provider,domain,action,account_id,state,preview_version,preview_json,
       operation_json,submission_json,evidence_json,error_code,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).bind(
      item.id,item.userId,item.provider,item.domain,item.action,item.accountId,item.state,
      item.previewVersion || 1,await encryptJson(item.preview,this.encryptionSecret),
      await encryptJson(item.operation,this.encryptionSecret),
      await encryptJson(item.submission,this.encryptionSecret),
      await encryptJson(item.evidence,this.encryptionSecret),item.errorCode,
      item.createdAt,item.updatedAt
    ).run();
  }

  // Claim any interrupted nonterminal provider state without changing its
  // state before reconciliation. The expected state fences stale workers.
  async claimRecovery(id, expectedState, token, now, leaseUntil) {
    const result = await this.db.prepare(`
      UPDATE mrai_executions
      SET recovery_token = ?, recovery_lease_until = ?, updated_at = ?
      WHERE id = ? AND state = ?
        AND state IN ('APPROVED','SUBMITTED','UNKNOWN')
        AND (recovery_token IS NULL OR recovery_lease_until IS NULL OR recovery_lease_until <= ?)
    `).bind(token, leaseUntil, now, id, expectedState, now).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  async finishRecovery(id, expectedState, token, patch) {
    const columns = {
      state: 'state', updatedAt: 'updated_at', submittedAt: 'submitted_at',
      verifiedAt: 'verified_at', errorCode: 'error_code'
    };
    const sets = [];
    const values = [];
    for (const [key, column] of Object.entries(columns)) {
      if (Object.hasOwn(patch, key)) { sets.push(column + ' = ?'); values.push(patch[key]); }
    }
    for (const [key, column] of [['submission','submission_json'],['evidence','evidence_json']]) {
      if (Object.hasOwn(patch, key)) {
        sets.push(column + ' = ?');
        values.push(await encryptJson(patch[key], this.encryptionSecret));
      }
    }
    if (!sets.length) throw new Error('EMPTY_EXECUTION_UPDATE');
    sets.push('recovery_token = NULL', 'recovery_lease_until = NULL');
    values.push(id, expectedState, token);
    const result = await this.db.prepare(
      `UPDATE mrai_executions SET ${sets.join(', ')} WHERE id = ? AND state = ? AND recovery_token = ?`
    ).bind(...values).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  async releaseRecovery(id, expectedState, token, now) {
    const result = await this.db.prepare(`
      UPDATE mrai_executions
      SET recovery_token = NULL, recovery_lease_until = NULL, updated_at = ?
      WHERE id = ? AND state = ? AND recovery_token = ?
    `).bind(now, id, expectedState, token).run();
    return Number(result.meta?.changes || 0) === 1;
  }


  async prepareLegacyExecution({ executionId, actorId, destination, action, payload, payloadHash, summary, expiresAt, now }) {
    await this.db.prepare(`
      INSERT INTO agent_executions
        (execution_id, actor_id, destination, action, status, payload_json, payload_hash,
         summary, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'AWAITING_APPROVAL', ?, ?, ?, ?, ?, ?)
    `).bind(executionId, actorId, destination, action, JSON.stringify(payload),
      payloadHash, String(summary || '').slice(0, 1000), expiresAt, now, now).run();
    return { success: true, status: 'AWAITING_APPROVAL', executionId, payloadHash, destination, action, summary, expiresAt };
  }

  async getLegacyExecution(executionId, actorId) {
    const row = await this.db.prepare(
      'SELECT execution_id, actor_id, destination, action, status, payload_json, payload_hash, summary, expires_at, approved_at, provider_reference, evidence_json, completed_at, portal_url, user_reported_reference, user_reported_at, proof_status, created_at, updated_at FROM agent_executions WHERE execution_id=? AND actor_id=?'
    ).bind(executionId, actorId).first();
    if (!row) return null;
    let evidence = null;
    try { evidence = row.evidence_json ? JSON.parse(row.evidence_json) : null; } catch { evidence = null; }
    const {
      payload_json, payload_hash, actor_id,
      ...visible
    } = row;
    return { ...visible, evidence };
  }

  async claimLegacyExecution(executionId, actorId, approvedAt, now) {
    const result = await this.db.prepare(`
      UPDATE agent_executions SET status='EXECUTING', approved_at=?, updated_at=?
      WHERE execution_id=? AND actor_id=? AND status='AWAITING_APPROVAL'
    `).bind(approvedAt, now, executionId, actorId).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  async setLegacyExecutionStatus(executionId, expectedStatus, status, now) {
    const result = await this.db.prepare(
      'UPDATE agent_executions SET status=?, updated_at=? WHERE execution_id=? AND status=?'
    ).bind(status, now, executionId, expectedStatus).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  async completeLegacyExecution(executionId, providerReference, evidence, now) {
    const result = await this.db.prepare(`
      UPDATE agent_executions SET status='COMPLETED', provider_reference=?,
        evidence_json=?, proof_status='PROVIDER_VERIFIED', completed_at=?, updated_at=?
      WHERE execution_id=? AND status='EXECUTING'
    `).bind(providerReference, JSON.stringify(evidence), now, now, executionId).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  async beginLegacyPortalHandoff(executionId, actorId, portalUrl, now, expiresAt) {
    const result = await this.db.prepare(`
      UPDATE agent_executions SET status='AWAITING_USER_PORTAL',
        portal_url=?, expires_at=?, updated_at=?
      WHERE execution_id=? AND actor_id=? AND status IN ('AWAITING_APPROVAL','AWAITING_USER_PORTAL')
        AND expires_at>?
    `).bind(portalUrl, expiresAt, now, executionId, actorId, now).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  async recordLegacyUserReference(executionId, actorId, reference, now) {
    const result = await this.db.prepare(`
      UPDATE agent_executions SET status='USER_REPORTED_SUBMISSION',
        user_reported_reference=?, user_reported_at=?,
        proof_status='AWAITING_PROVIDER_VERIFICATION', updated_at=?
      WHERE execution_id=? AND actor_id=? AND status='AWAITING_USER_PORTAL'
    `).bind(reference, now, now, executionId, actorId).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  async confirmLegacyProviderEvidence({ executionId, providerId, providerReference, confirmedAt, sourceUrl }, now) {
    const row = await this.db.prepare(
      'SELECT status, user_reported_reference, actor_id, destination, action FROM agent_executions WHERE execution_id = ?'
    ).bind(executionId).first();
    if (!row) return { success: false, status: 'EXECUTION_NOT_FOUND' };
    if (!['AWAITING_USER_PORTAL', 'USER_REPORTED_SUBMISSION'].includes(row.status)) {
      return { success: false, status: 'NOT_AWAITING_PROVIDER_CONFIRMATION' };
    }
    if (row.user_reported_reference && row.user_reported_reference !== providerReference) {
      return { success: false, status: 'PROVIDER_REFERENCE_MISMATCH' };
    }
    const evidence = JSON.stringify({
      providerId, providerReference, confirmedAt, sourceUrl,
      verification: 'SIGNED_PROVIDER_CALLBACK'
    });
    const result = await this.db.prepare(`
      UPDATE agent_executions SET status='COMPLETED', provider_reference=?,
        evidence_json=?, proof_status='PROVIDER_VERIFIED', completed_at=?, updated_at=?
      WHERE execution_id=? AND status IN ('AWAITING_USER_PORTAL','USER_REPORTED_SUBMISSION')
        AND (user_reported_reference IS NULL OR user_reported_reference=?)
    `).bind(providerReference, evidence, now, now, executionId, providerReference).run();
    if (Number(result.meta?.changes || 0) !== 1) {
      return { success: false, status: 'CALLBACK_ALREADY_PROCESSED' };
    }
    return {
      success: true, status: 'COMPLETED', providerReference,
      actorId: row.actor_id, destination: row.destination, action: row.action,
      evidence: { providerId, providerReference, confirmedAt, sourceUrl, verification: 'SIGNED_PROVIDER_CALLBACK' }
    };
  }

  async listOperationalReviewQueue(staleBefore) {
    const [universal, legacy] = await Promise.all([
      this.db.prepare(
        "SELECT id AS execution_id, user_id AS actor_id, provider, domain AS destination, action, state AS status, error_code, created_at, updated_at FROM mrai_executions WHERE state='UNKNOWN' ORDER BY updated_at ASC LIMIT 100"
      ).all(),
      this.db.prepare(
        "SELECT execution_id, actor_id, destination, action, status, provider_reference, created_at, updated_at FROM agent_executions WHERE status='EXECUTION_UNCERTAIN' OR (status='EXECUTING' AND updated_at<=?) ORDER BY updated_at ASC LIMIT 100"
      ).bind(staleBefore).all()
    ]);
    return { universal: universal.results || [], legacy: legacy.results || [] };
  }

  async reconcileLegacyExecution({ executionId, resolution, reviewer, evidenceReference, now, staleCutoff }) {
    const legacy = await this.db.prepare(
      "SELECT status, updated_at FROM agent_executions WHERE execution_id=?"
    ).bind(executionId).first();
    if (!legacy || (legacy.status !== 'EXECUTION_UNCERTAIN' &&
        !(legacy.status === 'EXECUTING' && String(legacy.updated_at || '') <= staleCutoff))) {
      return { success: false, status: 'NOT_ELIGIBLE_FOR_RECONCILIATION' };
    }
    const previousState = legacy.status;
    const targetState = resolution === 'COMPLETED' ? 'COMPLETED' : 'FAILED';
    const reconciliationId = crypto.randomUUID();
    const update = this.db.prepare(
      "UPDATE agent_executions SET status=?, provider_reference=COALESCE(provider_reference, ?), proof_status='OPERATOR_RECONCILED', completed_at=?, updated_at=? WHERE execution_id=? AND status=? AND updated_at=?"
    ).bind(targetState, evidenceReference, now, now, executionId, legacy.status, legacy.updated_at);
    const audit = this.db.prepare(
      "INSERT INTO execution_operations_reconciliation_audit (reconciliation_id, system, execution_id, previous_state, resolved_state, reviewer, evidence_reference, created_at) SELECT ?, 'LEGACY', ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM agent_executions WHERE execution_id=? AND status=? AND updated_at=?)"
    ).bind(reconciliationId, executionId, previousState, targetState, reviewer, evidenceReference, now,
      executionId, targetState, now);
    const results = await this.db.batch([update, audit]);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
        Number(results?.[1]?.meta?.changes || 0) !== 1) {
      return { success: false, status: 'RECONCILIATION_CONFLICT' };
    }
    return { success: true, status: 'RESOLVED', previousState, targetState, reconciliationId };
  }

  async reconcileUniversalExecution({ executionId, resolution, reviewer, evidenceReference, now }) {
    const targetState = resolution === 'COMPLETED' ? 'SUCCEEDED' : 'FAILED';
    const reconciliationId = crypto.randomUUID();
    const update = this.db.prepare(
      "UPDATE mrai_executions SET state=?, error_code=NULL, updated_at=? WHERE id=? AND state='UNKNOWN'"
    ).bind(targetState, now, executionId);
    const audit = this.db.prepare(
      "INSERT INTO execution_operations_reconciliation_audit (reconciliation_id, system, execution_id, previous_state, resolved_state, reviewer, evidence_reference, created_at) SELECT ?, 'UNIVERSAL', ?, 'UNKNOWN', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM mrai_executions WHERE id=? AND state=? AND updated_at=?)"
    ).bind(reconciliationId, executionId, targetState, reviewer, evidenceReference, now, executionId, targetState, now);
    const results = await this.db.batch([update, audit]);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
        Number(results?.[1]?.meta?.changes || 0) !== 1) {
      return { success: false, status: 'RECONCILIATION_CONFLICT' };
    }
    return { success: true, status: 'RESOLVED', previousState: 'UNKNOWN', targetState, reconciliationId };
  }

  async compareAndSet(id, expectedState, patch) {
    if (!VALID_STATES.has(expectedState) || !VALID_STATES.has(patch.state)) {
      throw new Error('INVALID_EXECUTION_STATE');
    }
    const columns = {
      state: 'state', approvedAt: 'approved_at', submittedAt: 'submitted_at',
      verifiedAt: 'verified_at', updatedAt: 'updated_at', errorCode: 'error_code'
    };
    const sets = [];
    const values = [];
    for (const [key, column] of Object.entries(columns)) {
      if (Object.hasOwn(patch, key)) { sets.push(column + ' = ?'); values.push(patch[key]); }
    }
    for (const [key, column] of [
      ['submission','submission_json'],['evidence','evidence_json']
    ]) {
      if (Object.hasOwn(patch, key)) {
        sets.push(column + ' = ?');
        values.push(await encryptJson(patch[key],this.encryptionSecret));
      }
    }
    if (!sets.length) throw new Error('EMPTY_EXECUTION_UPDATE');
    values.push(id, expectedState);
    const result = await this.db.prepare(
      `UPDATE mrai_executions SET ${sets.join(', ')} WHERE id = ? AND state = ?`
    ).bind(...values).run();
    return Number(result.meta?.changes || 0) === 1;
  }
}
