import { hashApprovalPayload, reserveActionApproval, releaseActionApproval } from '../lib/approvalLedger.js';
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
      createdAt: row.created_at, updatedAt: row.updated_at, expiresAt: row.expires_at,
      approvedAt: row.approved_at, submittedAt: row.submitted_at, verifiedAt: row.verified_at
    };
  }

  async create(item) {
    if (!VALID_STATES.has(item.state)) throw new Error('INVALID_EXECUTION_STATE');
    const expiresAt = Date.parse(item.expiresAt || '');
    if (item.state !== 'PREPARED' || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      throw new Error('EXECUTION_APPROVAL_EXPIRY_INVALID');
    }
    const payloadHash = await hashApprovalPayload({
      id: item.id, userId: item.userId, provider: item.provider, domain: item.domain,
      action: item.action, accountId: item.accountId, previewVersion: item.previewVersion || 1,
      preview: item.preview, operation: item.operation
    });
    const reserved = await reserveActionApproval(this.db, {
      userId: item.userId, approvalId: item.id, domain: 'UNIVERSAL_EXECUTION',
      action: item.action, resourceId: item.id, payloadHash, expiresAt
    });
    if (!reserved) throw new Error('ANOTHER_ACTION_APPROVAL_IS_PENDING');
    try {
      await this.db.prepare(`
        INSERT INTO mrai_executions
        (id,user_id,provider,domain,action,account_id,state,preview_version,preview_json,
         operation_json,submission_json,evidence_json,error_code,created_at,updated_at,expires_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `).bind(
        item.id,item.userId,item.provider,item.domain,item.action,item.accountId,item.state,
        item.previewVersion || 1,await encryptJson(item.preview,this.encryptionSecret),
        await encryptJson(item.operation,this.encryptionSecret),
        await encryptJson(item.submission,this.encryptionSecret),
        await encryptJson(item.evidence,this.encryptionSecret),item.errorCode,
        item.createdAt,item.updatedAt,item.expiresAt
      ).run();
    } catch (error) {
      await releaseActionApproval(this.db, { userId: item.userId, approvalId: item.id, domain: 'UNIVERSAL_EXECUTION', action: item.action, resourceId: item.id, payloadHash });
      throw error;
    }
  }

  async compareAndSet(id, expectedState, patch) {
    if (!VALID_STATES.has(expectedState) || !VALID_STATES.has(patch.state)) {
      throw new Error('INVALID_EXECUTION_STATE');
    }
    let approvalClaim = null;
    if (expectedState === 'PREPARED' && patch.state === 'APPROVED') {
      // Read the exact persisted row once. The subsequent UPDATE compares every
      // approval-bearing column (including the encrypted payload blobs) against
      // this snapshot, closing the read/hash/write race.
      const row = await this.db.prepare(
        'SELECT * FROM mrai_executions WHERE id = ?'
      ).bind(id).first();
      if (!row) return false;
      const item = {
        id: row.id, userId: row.user_id, provider: row.provider, domain: row.domain,
        action: row.action, accountId: row.account_id, state: row.state,
        previewVersion: row.preview_version,
        preview: await decryptJson(row.preview_json, this.encryptionSecret, {}),
        operation: await decryptJson(row.operation_json, this.encryptionSecret, {})
      };
      if (item.state !== 'PREPARED') return false;
      const approvedAtMs = Date.parse(patch.approvedAt || '');
      if (!Number.isFinite(approvedAtMs)) return false;
      const currentPayloadHash = await hashApprovalPayload({
        id: item.id, userId: item.userId, provider: item.provider, domain: item.domain,
        action: item.action, accountId: item.accountId, previewVersion: item.previewVersion,
        preview: item.preview, operation: item.operation
      });
      approvalClaim = {
        item, row, approvedAtMs, payloadHash: currentPayloadHash
      };
      if (typeof this.db.batch !== 'function') {
        // Never fall back to consuming an approval separately from the state
        // transition: that would reintroduce a crash window.
        return false;
      }
    } else if (expectedState === 'PREPARED' && patch.state === 'FAILED') {
      const item = await this.get(id);
      if (item) {
        const payloadHash = await hashApprovalPayload({
          id: item.id, userId: item.userId, provider: item.provider, domain: item.domain,
          action: item.action, accountId: item.accountId, previewVersion: item.previewVersion || 1,
          preview: item.preview, operation: item.operation
        });
        await releaseActionApproval(this.db, {
          userId: item.userId, approvalId: id, domain: 'UNIVERSAL_EXECUTION',
          action: item.action, resourceId: id, payloadHash
        });
      }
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
    let where = 'id = ? AND state = ?';
    values.push(id, expectedState);
    // Enforce expiry in the same atomic UPDATE that claims approval.
    if (expectedState === 'PREPARED' && patch.state === 'APPROVED') {
      where += ' AND expires_at IS NOT NULL AND expires_at > ?';
      values.push(patch.approvedAt);
    }
    const updateSql = `UPDATE mrai_executions SET ${sets.join(', ')} WHERE ${where}`;
    if (approvalClaim) {
      const { item, row, approvedAtMs, payloadHash } = approvalClaim;
      const guardedUpdate = this.db.prepare(`
        UPDATE mrai_executions SET ${sets.join(', ')}
        WHERE ${where}
          AND user_id = ? AND provider = ? AND domain = ? AND action = ?
          AND account_id IS ? AND preview_version = ?
          AND preview_json IS ? AND operation_json IS ?
          AND EXISTS (
            SELECT 1 FROM mrai_action_approval_locks
            WHERE user_id = ? AND approval_id = ? AND domain = 'UNIVERSAL_EXECUTION'
              AND action = ? AND resource_id = ? AND payload_hash = ? AND expires_at > ?
          )
      `).bind(
        ...values,
        item.userId, item.provider, item.domain, item.action,
        item.accountId, item.previewVersion, row.preview_json, row.operation_json,
        item.userId, id, item.action, id, payloadHash, approvedAtMs
      );
      const consumeExactLock = this.db.prepare(`
        DELETE FROM mrai_action_approval_locks
        WHERE user_id = ? AND approval_id = ? AND domain = 'UNIVERSAL_EXECUTION'
          AND action = ? AND resource_id = ? AND payload_hash = ? AND expires_at > ?
          AND EXISTS (
            SELECT 1 FROM mrai_executions
            WHERE id = ? AND user_id = ? AND state = 'APPROVED' AND approved_at = ?
          )
      `).bind(
        item.userId, id, item.action, id, payloadHash, approvedAtMs,
        id, item.userId, patch.approvedAt
      );
      const results = await this.db.batch([guardedUpdate, consumeExactLock]);
      return Number(results?.[0]?.meta?.changes || 0) === 1 &&
        Number(results?.[1]?.meta?.changes || 0) === 1;
    }
    const result = await this.db.prepare(updateSql).bind(...values).run();
    return Number(result.meta?.changes || 0) === 1;
  }
}
