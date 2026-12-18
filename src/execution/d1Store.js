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
      recoveryToken: row.recovery_token,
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

  // Approval and its executor lease are claimed in one conditional update.
  async claimExecution(id, token, now, leaseUntil) {
    const result = await this.db.prepare(`
      UPDATE mrai_executions
      SET state = 'APPROVED', approved_at = ?, updated_at = ?,
          recovery_token = ?, recovery_lease_until = ?
      WHERE id = ? AND state = 'PREPARED'
    `).bind(now, now, token, leaseUntil, id).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  // Every transition by the original executor is fenced by its exact token.
  // Terminal/uncertain states release the lease so reconciliation can claim it.
  async compareAndSetOwned(id, expectedState, token, now, patch) {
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
    for (const [key, column] of [['submission','submission_json'],['evidence','evidence_json']]) {
      if (Object.hasOwn(patch, key)) {
        sets.push(column + ' = ?');
        values.push(await encryptJson(patch[key], this.encryptionSecret));
      }
    }
    if (!sets.length) throw new Error('EMPTY_EXECUTION_UPDATE');
    if (['SUCCEEDED', 'FAILED', 'UNKNOWN'].includes(patch.state)) {
      sets.push('recovery_token = NULL', 'recovery_lease_until = NULL');
    }
    values.push(id, expectedState, token);
    const result = await this.db.prepare(
      `UPDATE mrai_executions SET ${sets.join(', ')} WHERE id = ? AND state = ? AND recovery_token = ? AND recovery_lease_until > ?`
    ).bind(...values, now).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  // Claim UNKNOWN or stale APPROVED/SUBMITTED records only after their current
  // executor/recovery lease expires. Provider idempotency + lookup are required
  // by the service before it calls this method.
  async claimRecovery(id, token, now, leaseUntil) {
    const result = await this.db.prepare(`
      UPDATE mrai_executions
      SET recovery_token = ?, recovery_lease_until = ?, updated_at = ?
      WHERE id = ? AND state IN ('UNKNOWN', 'APPROVED', 'SUBMITTED')
        AND (recovery_token IS NULL OR recovery_lease_until IS NULL OR recovery_lease_until <= ?)
    `).bind(token, leaseUntil, now, id, now).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  async finishRecovery(id, token, now, patch) {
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
    values.push(id, token, now);
    const result = await this.db.prepare(
      `UPDATE mrai_executions SET ${sets.join(', ')} WHERE id = ? AND state IN ('UNKNOWN', 'APPROVED', 'SUBMITTED') AND recovery_token = ? AND recovery_lease_until > ?`
    ).bind(...values).run();
    return Number(result.meta?.changes || 0) === 1;
  }

  async releaseRecovery(id, token, now) {
    const result = await this.db.prepare(`
      UPDATE mrai_executions
      SET recovery_token = NULL, recovery_lease_until = NULL, updated_at = ?
      WHERE id = ? AND state IN ('UNKNOWN', 'APPROVED', 'SUBMITTED') AND recovery_token = ? AND recovery_lease_until > ?
    `).bind(now, id, token, now).run();
    return Number(result.meta?.changes || 0) === 1;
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
