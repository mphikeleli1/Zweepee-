import { EXECUTION_STATES } from './index.js';

const VALID_STATES = new Set(Object.values(EXECUTION_STATES));
const parse = (value, fallback = null) => {
  if (value == null) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
};

/** Cloudflare D1 implementation of the execution store contract. */
export class D1ExecutionStore {
  constructor(db) {
    if (!db?.prepare) throw new TypeError('Cloudflare D1 binding is required');
    this.db = db;
  }

  async get(id) {
    const row = await this.db.prepare(
      'SELECT * FROM mrai_executions WHERE id = ?'
    ).bind(id).first();
    if (!row) return null;
    return {
      id: row.id, userId: row.user_id, provider: row.provider, domain: row.domain,
      action: row.action, accountId: row.account_id, state: row.state,
      previewVersion: row.preview_version, preview: parse(row.preview_json, {}),
      operation: parse(row.operation_json, {}), submission: parse(row.submission_json),
      evidence: parse(row.evidence_json), errorCode: row.error_code,
      createdAt: row.created_at, updatedAt: row.updated_at,
      approvedAt: row.approved_at, submittedAt: row.submitted_at, verifiedAt: row.verified_at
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
      item.previewVersion || 1,JSON.stringify(item.preview),JSON.stringify(item.operation),
      item.submission ? JSON.stringify(item.submission) : null,
      item.evidence ? JSON.stringify(item.evidence) : null,item.errorCode,
      item.createdAt,item.updatedAt
    ).run();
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
        values.push(patch[key] == null ? null : JSON.stringify(patch[key]));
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
