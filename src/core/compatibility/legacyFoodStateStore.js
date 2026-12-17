/**
 * Compare-and-swap writer for Core-owned food changes to the legacy checkpoint.
 *
 * This store is intentionally not imported by the Worker yet. It is a future
 * cutover primitive: every write preserves unrelated fields and blocked
 * operations, and is fenced by the exact D1 source version and payload.
 */
import { createLegacyStateReader } from './legacyStateReader.js';
import { inspectLegacyFoodState } from './legacyFoodState.js';
import { decodeLegacyState, encodeLegacyState } from '../../privacy/legacyStateCrypto.js';

const TABLE = 'mrai_journey_state';
const CLAIM_MS = 60000;
const RETRY_COOLDOWN_MS = 15000;
const STATE_PATCH_FIELDS = new Set([
  'cart', 'deliveryQuote', 'pricing', 'transactionId', 'restaurantOrderId',
  'activeAddress', 'step', 'foodRecommendationPending',
  'foodRecommendationAwaitingFoodType', 'foodRecommendationBudgetCents',
  'pendingPublicRestaurantBrand', 'pendingPublicBranchSelection'
]);
const OPERATION_PATCH_FIELDS = new Set([
  'stage', 'status', 'reason', 'channelUrl', 'branchId', 'branchName',
  'candidates', 'completedAt'
]);
const STAGE_TRANSITIONS = Object.freeze({
  DISCOVER: ['DISCOVER', 'SELECT_BRANCH', 'CATALOG'],
  SELECT_BRANCH: ['SELECT_BRANCH', 'CATALOG'],
  CATALOG: ['CATALOG']
});
// This adapter owns discovery/retry only. It must never mark an external order complete.
const TERMINAL_OR_RELEASED = new Set(['BLOCKED', 'UNCERTAIN']);

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const normalisePhone = (value) => {
  const phone = String(value || '').replace(/[^0-9]/g, '');
  return /^\d{8,15}$/.test(phone) ? phone : null;
};
const safeOperation = (operation) => {
  const copy = JSON.parse(JSON.stringify(operation));
  delete copy.claimToken;
  return copy;
};

async function sha256(value) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function nextVersion(current, now) {
  return Math.max(Number(now), Number(current) + 1);
}

export function createLegacyFoodStateStore(db, { stateEncryptionSecret = null, stateEncryptionRequired = false } = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }
  const reader = createLegacyStateReader(db, { stateEncryptionSecret, stateEncryptionRequired });

  async function readRow(actorPhone) {
    const phoneNumber = normalisePhone(actorPhone);
    if (!phoneNumber) return fail('LEGACY_FOOD_ACTOR_INVALID');
    const row = await db.prepare(
      `SELECT state_json, updated_at FROM ${TABLE} WHERE phone_number = ? LIMIT 1`
    ).bind(phoneNumber).first();
    if (!row) return fail('LEGACY_FOOD_STATE_NOT_FOUND');
    if (typeof row.state_json !== 'string' || !Number.isSafeInteger(Number(row.updated_at))) {
      return fail('LEGACY_FOOD_SOURCE_INVALID');
    }
    let state;
    try {
      const decoded = await decodeLegacyState(row.state_json, {
        secret: stateEncryptionSecret,
        purpose: 'employment-journey-d1',
        actorId: phoneNumber,
        recordId: 'mrai_journey_state',
        required: stateEncryptionRequired
      });
      state = decoded.value;
    } catch (error) {
      const message = String(error?.message || '');
      return fail(message.includes('DECRYPTION_FAILED') ? 'LEGACY_FOOD_SOURCE_DECRYPTION_FAILED' :
        message.includes('PLAINTEXT_BLOCKED') ? 'LEGACY_FOOD_SOURCE_PLAINTEXT_BLOCKED' :
          'LEGACY_FOOD_SOURCE_JSON_CORRUPT');
    }
    if (!isRecord(state)) return fail('LEGACY_FOOD_SOURCE_SHAPE_INVALID');
    const sourceVersion = Number(row.updated_at);
    const continuity = await inspectLegacyFoodState({
      ok: true, source: TABLE, actorId: phoneNumber, sourceVersion,
      sourcePayload: row.state_json, state
    });
    if (!continuity.ok) {
      return fail('LEGACY_FOOD_SOURCE_CONTINUITY_INVALID', {
        reason: continuity.code, field: continuity.field
      });
    }
    return { ok: true, phoneNumber, state, sourcePayload: row.state_json, sourceVersion };
  }

  async function compareAndSwap(source, nextState, now) {
    if (!Number.isSafeInteger(now) || now < 0) return fail('LEGACY_FOOD_TIMESTAMP_INVALID');
    const version = nextVersion(source.sourceVersion, now);
    const payload = await encodeLegacyState(nextState, {
      secret: stateEncryptionSecret,
      purpose: 'employment-journey-d1',
      actorId: source.phoneNumber,
      recordId: 'mrai_journey_state',
      required: stateEncryptionRequired
    });
    const sourceHash = await sha256(payload);
    if (!sourceHash) return fail('LEGACY_FOOD_SOURCE_HASH_UNAVAILABLE');
    const result = await db.prepare(
      `UPDATE ${TABLE} SET state_json = ?, updated_at = ?
       WHERE phone_number = ? AND updated_at = ? AND state_json = ?`
    ).bind(payload, version, source.phoneNumber, source.sourceVersion, source.sourcePayload).run();
    if (Number(result?.meta?.changes || 0) !== 1) return fail('LEGACY_FOOD_SOURCE_VERSION_CONFLICT', { retrySafe: true });
    return { ok: true, actorId: source.phoneNumber, sourceVersion: version, sourceHash };
  }

  async function read(actorPhone) {
    const snapshot = await reader.readSnapshot(actorPhone);
    if (!snapshot.ok) return snapshot;
    return inspectLegacyFoodState(snapshot);
  }

  async function patchFoodState({
    actorPhone, expectedSourceVersion, expectedSourceHash,
    set = {}, clear = [], now = Date.now()
  } = {}) {
    const source = await readRow(actorPhone);
    if (!source.ok) return source;
    if (!Number.isSafeInteger(expectedSourceVersion) ||
        expectedSourceVersion !== source.sourceVersion ||
        typeof expectedSourceHash !== 'string' ||
        !/^[a-f0-9]{64}$/.test(expectedSourceHash)) {
      return fail('LEGACY_FOOD_SOURCE_VERSION_CONFLICT', { retrySafe: true });
    }
    const actualHash = await sha256(source.sourcePayload);
    if (!actualHash || actualHash !== expectedSourceHash) {
      return fail('LEGACY_FOOD_SOURCE_VERSION_CONFLICT', { retrySafe: true });
    }
    if (!isRecord(set) || Object.keys(set).some((key) => !STATE_PATCH_FIELDS.has(key)) ||
        !Array.isArray(clear) || clear.some((key) => !STATE_PATCH_FIELDS.has(key)) ||
        new Set(clear).size !== clear.length ||
        Object.keys(set).some((key) => clear.includes(key))) {
      return fail('LEGACY_FOOD_STATE_PATCH_NOT_ALLOWED');
    }
    let encoded;
    try { encoded = JSON.stringify(set); }
    catch (_) { return fail('LEGACY_FOOD_STATE_PATCH_INVALID'); }
    if (typeof encoded !== 'string') return fail('LEGACY_FOOD_STATE_PATCH_INVALID');
    const nextState = { ...source.state, ...JSON.parse(encoded) };
    for (const key of clear) nextState[key] = null;
    const candidatePayload = JSON.stringify(nextState);
    const candidateSnapshot = {
      ok: true, source: TABLE, actorId: source.phoneNumber,
      sourceVersion: nextVersionValue(source.sourceVersion, now),
      sourcePayload: candidatePayload, state: nextState
    };
    const checked = await inspectLegacyFoodState(candidateSnapshot);
    if (!checked.ok) {
      return fail('LEGACY_FOOD_STATE_PATCH_INVALID', {
        reason: checked.code, field: checked.field
      });
    }
    const saved = await compareAndSwap(source, nextState, now);
    if (!saved.ok) return saved;
    return { ...saved, outcome: 'FOOD_STATE_PATCHED', foodState: checked.foodState };
  }

  async function claimPublicRestaurantOperation({
    actorPhone, operationId, claimToken, now = Date.now()
  } = {}) {
    const source = await readRow(actorPhone);
    if (!source.ok) return source;
    if (typeof operationId !== 'string' || !operationId.trim() ||
        typeof claimToken !== 'string' || claimToken.length < 8 || claimToken.length > 128) {
      return fail('LEGACY_PUBLIC_OPERATION_CLAIM_INPUT_INVALID');
    }
    const operations = Array.isArray(source.state.blockedOperations) ? source.state.blockedOperations : [];
    const index = operations.findIndex((item) =>
      item?.id === operationId && item?.kind === 'PUBLIC_RESTAURANT_ORDER'
    );
    if (index < 0) return fail('LEGACY_PUBLIC_OPERATION_NOT_FOUND');
    const operation = operations[index];
    if (Number(operation.expiresAt || 0) > 0 && Number(operation.expiresAt) <= now) {
      return { ok: false, code: 'LEGACY_PUBLIC_OPERATION_EXPIRED', operation: safeOperation(operation) };
    }
    if (operation.status === 'CLAIMED' && Number(operation.leaseUntil || 0) > now) {
      return { ok: false, code: 'LEGACY_PUBLIC_OPERATION_BUSY', operation: safeOperation(operation) };
    }
    const lastAttemptAt = Number(operation.lastAttemptAt || 0);
    if (lastAttemptAt > 0 && now - lastAttemptAt < RETRY_COOLDOWN_MS) {
      return {
        ok: false, code: 'LEGACY_PUBLIC_OPERATION_RATE_LIMITED',
        retryAfterMs: RETRY_COOLDOWN_MS - Math.max(0, now - lastAttemptAt),
        operation: safeOperation(operation)
      };
    }
    if (operation.status !== 'BLOCKED' &&
        !(operation.status === 'CLAIMED' && Number(operation.leaseUntil || 0) <= now)) {
      return { ok: false, code: 'LEGACY_PUBLIC_OPERATION_NOT_RETRYABLE', operation: safeOperation(operation) };
    }
    const claimed = {
      ...operation,
      status: 'CLAIMED',
      claimToken,
      leaseUntil: now + CLAIM_MS,
      attempts: Number(operation.attempts || 0) + 1,
      lastAttemptAt: now,
      updatedAt: now
    };
    const nextState = { ...source.state, blockedOperations: [...operations] };
    nextState.blockedOperations[index] = claimed;
    const saved = await compareAndSwap(source, nextState, now);
    if (!saved.ok) return saved;
    return {
      ...saved,
      ok: true,
      outcome: 'PUBLIC_OPERATION_CLAIMED',
      claimToken,
      leaseUntil: claimed.leaseUntil,
      operation: safeOperation(claimed)
    };
  }

  async function renewPublicRestaurantOperationClaim({
    actorPhone, operationId, claimToken, now = Date.now()
  } = {}) {
    const source = await readRow(actorPhone);
    if (!source.ok) return source;
    const operations = Array.isArray(source.state.blockedOperations) ? source.state.blockedOperations : [];
    const index = operations.findIndex((item) =>
      item?.id === operationId && item?.kind === 'PUBLIC_RESTAURANT_ORDER'
    );
    if (index < 0) return fail('LEGACY_PUBLIC_OPERATION_NOT_FOUND');
    const operation = operations[index];
    if (operation.status !== 'CLAIMED' || operation.claimToken !== claimToken ||
        Number(operation.leaseUntil || 0) <= now) {
      return fail('LEGACY_PUBLIC_OPERATION_CLAIM_LOST');
    }
    const renewed = { ...operation, leaseUntil: now + CLAIM_MS, updatedAt: now };
    const nextState = { ...source.state, blockedOperations: [...operations] };
    nextState.blockedOperations[index] = renewed;
    const saved = await compareAndSwap(source, nextState, now);
    if (!saved.ok) return saved;
    return {
      ...saved, ok: true, outcome: 'PUBLIC_OPERATION_CLAIM_RENEWED',
      leaseUntil: renewed.leaseUntil, operation: safeOperation(renewed)
    };
  }

  async function updatePublicRestaurantOperation({
    actorPhone, operationId, claimToken, operationPatch = {}, statePatch = {}, now = Date.now()
  } = {}) {
    const source = await readRow(actorPhone);
    if (!source.ok) return source;
    if (!isRecord(operationPatch) || Object.keys(operationPatch).some((key) => !OPERATION_PATCH_FIELDS.has(key)) ||
        !isRecord(statePatch) || Object.keys(statePatch).some((key) => !STATE_PATCH_FIELDS.has(key))) {
      return fail('LEGACY_PUBLIC_OPERATION_PATCH_NOT_ALLOWED');
    }
    const operations = Array.isArray(source.state.blockedOperations) ? source.state.blockedOperations : [];
    const index = operations.findIndex((item) =>
      item?.id === operationId && item?.kind === 'PUBLIC_RESTAURANT_ORDER'
    );
    if (index < 0) return fail('LEGACY_PUBLIC_OPERATION_NOT_FOUND');
    const current = operations[index];
    if (current.status !== 'CLAIMED' || current.claimToken !== claimToken ||
        Number(current.leaseUntil || 0) <= now) {
      return fail('LEGACY_PUBLIC_OPERATION_CLAIM_LOST');
    }
    if (operationPatch.stage &&
        !STAGE_TRANSITIONS[current.stage]?.includes(operationPatch.stage)) {
      return fail('LEGACY_PUBLIC_OPERATION_STAGE_TRANSITION_INVALID');
    }
    if (operationPatch.status !== undefined &&
        !TERMINAL_OR_RELEASED.has(operationPatch.status)) {
      return fail('LEGACY_PUBLIC_OPERATION_STATUS_TRANSITION_INVALID');
    }
    const updated = { ...current, ...JSON.parse(JSON.stringify(operationPatch)), updatedAt: now };
    if (updated.status !== 'CLAIMED') {
      delete updated.claimToken;
      updated.leaseUntil = null;
    }
    const nextState = { ...source.state, ...JSON.parse(JSON.stringify(statePatch)), blockedOperations: [...operations] };
    nextState.blockedOperations[index] = updated;
    const nextVersion = nextVersionValue(source.sourceVersion, now);
    const candidateSnapshot = {
      ok: true,
      source: TABLE,
      actorId: source.phoneNumber,
      sourceVersion: nextVersion,
      sourcePayload: JSON.stringify(nextState),
      state: nextState
    };
    const checked = await inspectLegacyFoodState(candidateSnapshot);
    if (!checked.ok) return fail('LEGACY_PUBLIC_OPERATION_STATE_INVALID', { reason: checked.code, field: checked.field });
    const saved = await compareAndSwap(source, nextState, now);
    if (!saved.ok) return saved;
    return {
      ...saved, ok: true, outcome: 'PUBLIC_OPERATION_UPDATED',
      operation: safeOperation(updated),
      foodState: checked.foodState
    };
  }

  return Object.freeze({
    read,
    patchFoodState,
    claimPublicRestaurantOperation,
    renewPublicRestaurantOperationClaim,
    updatePublicRestaurantOperation
  });
}

function nextVersionValue(current, now) {
  return Math.max(Number(now), Number(current) + 1);
}
