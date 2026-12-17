import { decodeLegacyState, encodeLegacyState } from './legacyStateCrypto.js';

const TABLE = 'mrai_journey_state';
const DEFAULT_BATCH_SIZE = 25;
const MAX_BATCH_SIZE = 100;

/**
 * Bounded, resumable migration for mrai_journey_state.state_json.
 *
 * Dry-run is the default. Writes require BOTH dryRun:false and allowWrites:true.
 * Every update is a compare-and-swap against the exact original payload and
 * updated_at value, so an active user's newer checkpoint is never overwritten.
 * The phone-number cursor is operational metadata and must never be logged.
 */
export async function migrateLegacyJourneyD1Batch({
  db,
  secret,
  afterPhone = null,
  limit = DEFAULT_BATCH_SIZE,
  dryRun = true,
  allowWrites = false
} = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('D1_DATABASE_REQUIRED');
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('LEGACY_STATE_ENCRYPTION_KEY_MISSING_OR_WEAK');
  if (dryRun !== true && dryRun !== false) throw new TypeError('DRY_RUN_FLAG_INVALID');
  if (!dryRun && allowWrites !== true) throw new Error('LEGACY_STATE_MIGRATION_WRITE_GUARD_REQUIRED');

  const batchSize = Math.max(1, Math.min(MAX_BATCH_SIZE, Number.isSafeInteger(limit) ? limit : DEFAULT_BATCH_SIZE));
  const rows = await db.prepare(
    `SELECT phone_number, state_json, updated_at FROM ${TABLE}
     WHERE (? IS NULL OR phone_number > ?)
     ORDER BY phone_number ASC LIMIT ?`
  ).bind(afterPhone, afterPhone, batchSize).all();
  const records = Array.isArray(rows?.results) ? rows.results : [];
  const report = {
    dryRun,
    scanned: records.length,
    wouldEncrypt: 0,
    encrypted: 0,
    alreadyEncrypted: 0,
    conflicts: 0,
    invalid: 0,
    writesBlocked: 0,
    nextCursor: records.length === batchSize ? records[records.length - 1].phone_number : null,
    complete: records.length < batchSize
  };

  for (const row of records) {
    const actorId = String(row?.phone_number || '');
    const serialized = row?.state_json;
    if (!/^\\d{8,15}$/.test(actorId) || typeof serialized !== 'string' ||
        !Number.isSafeInteger(Number(row?.updated_at))) {
      report.invalid += 1;
      continue;
    }

    let decoded;
    try {
      decoded = await decodeLegacyState(serialized, {
        secret, purpose: 'employment-journey-d1',
        actorId, recordId: TABLE, required: false
      });
    } catch {
      report.invalid += 1;
      continue;
    }

    if (!decoded.legacy) {
      report.alreadyEncrypted += 1;
      continue;
    }

    let encrypted;
    try {
      encrypted = await encodeLegacyState(decoded.value, {
        secret, purpose: 'employment-journey-d1',
        actorId, recordId: TABLE, required: true
      });
      const verified = await decodeLegacyState(encrypted, {
        secret, purpose: 'employment-journey-d1',
        actorId, recordId: TABLE, required: true
      });
      if (verified.legacy || JSON.stringify(verified.value) !== JSON.stringify(decoded.value)) {
        report.invalid += 1;
        continue;
      }
    } catch {
      report.invalid += 1;
      continue;
    }

    if (dryRun) {
      report.wouldEncrypt += 1;
      continue;
    }
    if (!allowWrites) {
      report.writesBlocked += 1;
      continue;
    }

    const result = await db.prepare(
      `UPDATE ${TABLE} SET state_json = ?
       WHERE phone_number = ? AND updated_at = ? AND state_json = ?`
    ).bind(encrypted, actorId, row.updated_at, serialized).run();
    if (Number(result?.meta?.changes || 0) === 1) report.encrypted += 1;
    else report.conflicts += 1;
  }

  return Object.freeze(report);
}
