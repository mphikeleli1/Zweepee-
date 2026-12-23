import { inventoryLegacySnapshot } from './legacyStateInventory.js';
import { planLegacyJourneyHandover } from './legacyJourneyHandoverPlanner.js';
import { createOwnershipGuardedD1 } from '../transport/ownershipGuardedDatabase.js';

const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const HASH = /^[a-f0-9]{64}$/;
const PHONE = /^\d{7,15}$/;
const PROVIDERS = new Set(['GREEN_API','META_WEBHOOK']);
const timeOk = (n) => Number.isSafeInteger(n) && n >= 0;

async function hash(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2,'0')).join('');
}
function guard(db) {
  return db.prepare(`SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('not-json','$') END`);
}
function senders(phone) { return [phone, phone+'@c.us', phone+'@s.whatsapp.net']; }
function containsLegacyField(value, fields) {
  if (!value || typeof value !== 'object') return false;
  for (const [key, child] of Object.entries(value)) {
    if (fields.has(key) || containsLegacyField(child, fields)) return true;
  }
  return false;
}

/**
 * Recoverable two-database handover coordinator.
 * Worker DB owns stage/finalize; Core DB owns idempotent journey commit.
 * Never call this from live routing until both migrations and recovery runner
 * have been separately verified.
 */
export function createCrossDatabaseLegacyHandover({ workerDb, coreDb, senderPhoneNumber, assertWriteOwnership } = {}) {
  if (!PHONE.test(senderPhoneNumber || '')) {
    throw new TypeError('The authenticated sender phone number is required');
  }
  if (typeof assertWriteOwnership !== 'function') {
    throw new TypeError('A live Worker sender-fence verifier is required');
  }
  for (const [name, db] of [['workerDb',workerDb],['coreDb',coreDb]]) {
    if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
      throw new TypeError(name+' must be a D1 database binding');
    }
  }

  // Every standalone D1 read/write is rechecked against the current sender
  // fence; each atomic D1 batch is checked immediately before submission. The
  // explicit phase checks below provide clear failure codes.
  const guardedWorkerDb = createOwnershipGuardedD1(workerDb, assertWriteOwnership);
  const guardedCoreDb = createOwnershipGuardedD1(coreDb, assertWriteOwnership);

  async function prepare(input = {}) {
    try { await assertWriteOwnership(); } catch (_) { return {ok:false,code:'CROSS_DB_SENDER_FENCE_INVALID',retrySafe:true}; }
    const { intentId, legacyPhoneNumber, sourceVersion, sourcePayload, identity,
      inboundClaim, coreJourney, messageHash, now } = input;
    if (legacyPhoneNumber !== senderPhoneNumber || !ID.test(intentId || '') || !PHONE.test(legacyPhoneNumber || '') ||
        !Number.isSafeInteger(sourceVersion) || sourceVersion < 0 ||
        typeof sourcePayload !== 'string' || sourcePayload.length > 512000 ||
        !ID.test(identity?.actorId || '') || identity.verified !== true ||
        identity.channel !== 'WHATSAPP' ||
        identity.address !== legacyPhoneNumber+'@c.us' ||
        !PROVIDERS.has(identity.provider) || !/^\d{1,16}$/.test(identity.identityVersion || '') ||
        inboundClaim?.claimed !== true || inboundClaim.provider !== identity.provider ||
        typeof inboundClaim.messageId !== 'string' || !inboundClaim.messageId.trim() ||
        inboundClaim.messageId.length > 256 ||
        typeof inboundClaim.token !== 'string' || inboundClaim.token.length < 16 ||
        inboundClaim.token.length > 256 ||
        !HASH.test(messageHash || '') || !timeOk(now) ||
        coreJourney?.schemaVersion !== 1 || coreJourney.actorId !== identity.actorId ||
        coreJourney.status !== 'ACTIVE' || !ID.test(coreJourney.journeyId || '') ||
        !ID.test(coreJourney.taskId || '') || !Number.isSafeInteger(coreJourney.version) || coreJourney.version < 1 ||
        coreJourney.createdAt !== now || coreJourney.updatedAt !== now) {
      return {ok:false,code:'CROSS_DB_HANDOVER_INPUT_INVALID'};
    }
    let state;
    try { state = JSON.parse(sourcePayload); } catch (_) { return {ok:false,code:'CROSS_DB_SOURCE_INVALID'}; }
    if (!state || typeof state !== 'object' || Array.isArray(state)) return {ok:false,code:'CROSS_DB_SOURCE_INVALID'};
    const sourceHash = await hash(sourcePayload);
    const inventory = await inventoryLegacySnapshot({
      ok:true,source:'mrai_journey_state',actorId:identity.actorId,
      sourceVersion,sourcePayload,state
    });
    const plan = planLegacyJourneyHandover(inventory);
    if (!plan.ok || plan.automaticTransferAllowed !== true) {
      return {ok:false,code:plan.code || 'CROSS_DB_HANDOVER_REQUIRES_REVIEW'};
    }
    if (identity.provider === 'META_WEBHOOK' && identity.actorId !== legacyPhoneNumber) {
      return {ok:false,code:'CROSS_DB_META_ACTOR_MISMATCH'};
    }
    let recordJson;
    try { recordJson = JSON.stringify(coreJourney); }
    catch (_) { return {ok:false,code:'CROSS_DB_CORE_RECORD_INVALID'}; }
    if (typeof recordJson !== 'string' || recordJson.length > 256000) {
      return {ok:false,code:'CROSS_DB_CORE_RECORD_TOO_LARGE'};
    }
    const legacyFields = new Set(plan.actions.map((action) => action.field));
    if (containsLegacyField(coreJourney, legacyFields)) {
      return {ok:false,code:'CROSS_DB_CORE_RECORD_CONTAINS_LEGACY_STATE'};
    }
    const messageId = inboundClaim.messageId;
    const processingToken = inboundClaim.token;
    const accepted = senders(legacyPhoneNumber);
    try {
      const results = await guardedWorkerDb.batch([
        guardedWorkerDb.prepare(`INSERT INTO core_v2_legacy_handover_intents
          (intent_id,actor_id,phone_number,provider,message_id,processing_token,
           source_version,source_hash,source_payload,core_journey_id,core_task_id,
           core_record_json,core_created_at,core_updated_at,message_hash,status,receipt_hash,created_at,updated_at)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'PREPARED',NULL,?,?
          WHERE EXISTS (SELECT 1 FROM mrai_journey_state
            WHERE phone_number=? AND journey_owner='LEGACY' AND updated_at=? AND state_json=?)
          AND EXISTS (SELECT 1 FROM whatsapp_inbound_events
            WHERE provider=? AND message_id=? AND status='PROCESSING'
              AND processing_token=? AND identity_verified=1 AND actor_id IN (?,?,?))`)
          .bind(intentId,identity.actorId,legacyPhoneNumber,identity.provider,messageId,
            processingToken,sourceVersion,sourceHash,sourcePayload,
            coreJourney.journeyId,coreJourney.taskId,recordJson,coreJourney.createdAt,coreJourney.updatedAt,messageHash,now,now,
            legacyPhoneNumber,sourceVersion,sourcePayload,identity.provider,messageId,
            processingToken,...accepted),
        guard(guardedWorkerDb),
        guardedWorkerDb.prepare(`UPDATE mrai_journey_state SET journey_owner='TRANSFER_PENDING'
          WHERE phone_number=? AND journey_owner='LEGACY' AND updated_at=? AND state_json=?
            AND EXISTS (SELECT 1 FROM core_v2_legacy_handover_intents
              WHERE intent_id=? AND status='PREPARED' AND actor_id=? AND source_hash=?)`)
          .bind(legacyPhoneNumber,sourceVersion,sourcePayload,intentId,identity.actorId,sourceHash),
        guard(guardedWorkerDb)
      ]);
      if ([0,2].every(i=>Number(results?.[i]?.meta?.changes||0)===1)) {
        return {ok:true,status:'PREPARED',intentId,actorId:identity.actorId,sourceHash};
      }
      return {ok:false,code:'CROSS_DB_PREPARE_CONFLICT',retrySafe:true};
    } catch (_) { return {ok:false,code:'CROSS_DB_PREPARE_FAILED',retrySafe:true}; }
  }

  async function commitCore(intentId, now) {
    try { await assertWriteOwnership(); } catch (_) { return {ok:false,code:'CROSS_DB_SENDER_FENCE_INVALID',retrySafe:true}; }
    if (!ID.test(intentId || '')) return {ok:false,code:'CROSS_DB_INTENT_ID_INVALID'};
    if (!timeOk(now)) return {ok:false,code:'CROSS_DB_COMMIT_TIME_INVALID'};
    const intent = await guardedWorkerDb.prepare(`SELECT * FROM core_v2_legacy_handover_intents
      WHERE intent_id=? AND status IN ('PREPARED','CORE_COMMITTED','RECOVERY_REQUIRED') LIMIT 1`)
      .bind(intentId).first();
    if (!intent) return {ok:false,code:'CROSS_DB_INTENT_NOT_FOUND'};
    if (intent.phone_number !== senderPhoneNumber) return {ok:false,code:'CROSS_DB_SENDER_MISMATCH'};
    if (intent.status === 'RECOVERY_REQUIRED') return {ok:false,code:'CROSS_DB_RECOVERY_REQUIRED'};
    const source = await guardedWorkerDb.prepare(`SELECT 1 AS ok FROM mrai_journey_state
      WHERE phone_number=? AND journey_owner='TRANSFER_PENDING' AND updated_at=? AND state_json=? LIMIT 1`)
      .bind(intent.phone_number,intent.source_version,intent.source_payload).first();
    // The original inbound event proves identity at reservation time. It need
    // not remain PROCESSING during recovery: a Worker may have safely failed or
    // timed out after the durable handover reservation was written. The sender
    // fence plus immutable intent/source hash are revalidated on every recovery.
    const acceptedSenders = senders(intent.phone_number);
    const event = await guardedWorkerDb.prepare(`SELECT 1 AS ok FROM whatsapp_inbound_events
      WHERE provider=? AND message_id=? AND identity_verified=1
        AND actor_id IN (?,?,?) LIMIT 1`)
      .bind(intent.provider,intent.message_id,...acceptedSenders).first();
    if (!source || !event) return {ok:false,code:'CROSS_DB_SOURCE_OR_EVENT_NOT_RECOVERABLE',retrySafe:true};
    if (!HASH.test(intent.source_hash || '') || !HASH.test(intent.message_hash || '') ||
        await hash(intent.source_payload) !== intent.source_hash) {
      return {ok:false,code:'CROSS_DB_INTENT_CORRUPT'};
    }
    let storedCoreRecord;
    try { storedCoreRecord = JSON.parse(intent.core_record_json); }
    catch (_) { return {ok:false,code:'CROSS_DB_CORE_RECORD_CORRUPT'}; }
    if (!storedCoreRecord || storedCoreRecord.schemaVersion !== 1 ||
        storedCoreRecord.actorId !== intent.actor_id ||
        storedCoreRecord.journeyId !== intent.core_journey_id ||
        storedCoreRecord.taskId !== intent.core_task_id ||
        storedCoreRecord.status !== 'ACTIVE' || !Number.isSafeInteger(storedCoreRecord.version) || storedCoreRecord.version < 1 ||
        storedCoreRecord.createdAt !== intent.core_created_at ||
        storedCoreRecord.updatedAt !== intent.core_updated_at) {
      return {ok:false,code:'CROSS_DB_CORE_RECORD_CORRUPT'};
    }
    const recordHash = await hash(intent.core_record_json);
    const receiptHash = await hash(JSON.stringify({
      intentId,actorId:intent.actor_id,journeyId:intent.core_journey_id,
      sourceVersion:intent.source_version,sourceHash:intent.source_hash,recordHash
    }));
    try {
      await guardedCoreDb.batch([
        guardedCoreDb.prepare(`INSERT INTO core_v2_journeys
          (journey_id,actor_id,task_id,status,version,record_json,created_at,updated_at)
          VALUES (?,?,?,'ACTIVE',?,?,?,?)
          ON CONFLICT(actor_id,journey_id) DO NOTHING`)
          .bind(intent.core_journey_id,intent.actor_id,intent.core_task_id,storedCoreRecord.version,
            intent.core_record_json,intent.core_created_at,intent.core_updated_at),
        guardedCoreDb.prepare(`INSERT INTO core_v2_legacy_handover_receipts
          (intent_id,actor_id,journey_id,source_version,source_hash,record_hash,committed_at)
          SELECT ?,?,?,?,?,?,?
          WHERE EXISTS (SELECT 1 FROM core_v2_journeys
            WHERE actor_id=? AND journey_id=? AND record_json=?)
          ON CONFLICT(intent_id) DO NOTHING`)
          .bind(intentId,intent.actor_id,intent.core_journey_id,intent.source_version,
            intent.source_hash,recordHash,now,intent.actor_id,intent.core_journey_id,
            intent.core_record_json)
      ]);
      const receipt = await guardedCoreDb.prepare(`SELECT * FROM core_v2_legacy_handover_receipts
        WHERE intent_id=? LIMIT 1`).bind(intentId).first();
      if (!receipt || receipt.actor_id !== intent.actor_id ||
          receipt.journey_id !== intent.core_journey_id ||
          receipt.source_version !== intent.source_version ||
          receipt.source_hash !== intent.source_hash || receipt.record_hash !== recordHash) {
        return {ok:false,code:'CROSS_DB_CORE_COMMIT_UNCONFIRMED',retrySafe:true};
      }
      return {ok:true,status:'CORE_COMMITTED',intentId,actorId:intent.actor_id,
        journeyId:intent.core_journey_id,sourceHash:intent.source_hash,receiptHash,recordHash};
    } catch (_) { return {ok:false,code:'CROSS_DB_CORE_COMMIT_FAILED',retrySafe:true}; }
  }

  async function finalize({ intentId } = {}, now) {
    try { await assertWriteOwnership(); } catch (_) { return {ok:false,code:'CROSS_DB_SENDER_FENCE_INVALID',retrySafe:true}; }
    if (!ID.test(intentId || '') || !timeOk(now)) {
      return {ok:false,code:'CROSS_DB_CORE_RECEIPT_REQUIRED'};
    }
    const intent = await guardedWorkerDb.prepare(`SELECT * FROM core_v2_legacy_handover_intents
      WHERE intent_id=? LIMIT 1`).bind(intentId).first();
    if (!intent) return {ok:false,code:'CROSS_DB_INTENT_NOT_FOUND'};
    if (intent.phone_number !== senderPhoneNumber) return {ok:false,code:'CROSS_DB_SENDER_MISMATCH'};
    const coreReceipt = await guardedCoreDb.prepare(`SELECT * FROM core_v2_legacy_handover_receipts
      WHERE intent_id=? LIMIT 1`).bind(intentId).first();
    if (!coreReceipt || coreReceipt.actor_id !== intent.actor_id ||
        coreReceipt.journey_id !== intent.core_journey_id ||
        coreReceipt.source_version !== intent.source_version ||
        coreReceipt.source_hash !== intent.source_hash ||
        coreReceipt.record_hash !== await hash(intent.core_record_json)) {
      return {ok:false,code:'CROSS_DB_CORE_RECEIPT_NOT_VERIFIED',retrySafe:true};
    }
    const receiptHash = await hash(JSON.stringify({
      intentId:intent.intent_id,actorId:intent.actor_id,journeyId:intent.core_journey_id,
      sourceVersion:intent.source_version,sourceHash:intent.source_hash,recordHash:coreReceipt.record_hash
    }));
    if (intent.status === 'COMPLETED' && intent.receipt_hash === receiptHash) {
      return {ok:true,status:'COMPLETED',intentId:intent.intent_id,actorId:intent.actor_id};
    }
    const accepted = senders(intent.phone_number);
    try {
      const results = await guardedWorkerDb.batch([
        guardedWorkerDb.prepare(`UPDATE core_v2_legacy_handover_intents
          SET status='CORE_COMMITTED',receipt_hash=?,updated_at=?
          WHERE intent_id=? AND actor_id=? AND source_version=? AND source_hash=?
            AND status IN ('PREPARED','CORE_COMMITTED')`)
          .bind(receiptHash,now,intent.intent_id,intent.actor_id,intent.source_version,intent.source_hash),
        guard(guardedWorkerDb),
        guardedWorkerDb.prepare(`UPDATE mrai_journey_state SET journey_owner='CORE'
          WHERE phone_number=? AND journey_owner='TRANSFER_PENDING'
            AND updated_at=? AND state_json=?
            AND EXISTS (SELECT 1 FROM core_v2_legacy_handover_intents
              WHERE intent_id=? AND status='CORE_COMMITTED' AND receipt_hash=?)`)
          .bind(intent.phone_number,intent.source_version,intent.source_payload,intent.intent_id,receiptHash),
        guard(guardedWorkerDb),
        guardedWorkerDb.prepare(`UPDATE whatsapp_inbound_events
          SET core_actor_id=?,core_message_hash=?,core_updated_at=?
          WHERE provider=? AND message_id=? AND identity_verified=1 AND actor_id IN (?,?,?)
            AND (core_actor_id IS NULL OR core_actor_id=?)
            AND (core_message_hash IS NULL OR core_message_hash=?)
            AND EXISTS (SELECT 1 FROM mrai_journey_state
              WHERE phone_number=? AND journey_owner='CORE' AND updated_at=? AND state_json=?)`)
          .bind(intent.actor_id,intent.message_hash,now,intent.provider,intent.message_id,
            ...accepted,intent.actor_id,intent.message_hash,
            intent.phone_number,intent.source_version,intent.source_payload),
        guard(guardedWorkerDb),
        guardedWorkerDb.prepare(`UPDATE core_v2_legacy_handover_intents SET status='COMPLETED',updated_at=?
          WHERE intent_id=? AND status='CORE_COMMITTED' AND receipt_hash=?`)
          .bind(now,intent.intent_id,receiptHash),
        guard(guardedWorkerDb)
      ]);
      if ([0,2,4,6].every(i=>Number(results?.[i]?.meta?.changes||0)===1)) {
        return {ok:true,status:'COMPLETED',intentId:intent.intent_id,actorId:intent.actor_id};
      }
      return {ok:false,code:'CROSS_DB_FINALIZE_CONFLICT',retrySafe:true};
    } catch (_) { return {ok:false,code:'CROSS_DB_FINALIZE_FAILED',retrySafe:true}; }
  }

  async function inspect(intentId) {
    if (!ID.test(intentId || '')) return null;
    return guardedWorkerDb.prepare('SELECT intent_id,actor_id,phone_number,provider,message_id,source_version,source_hash,core_journey_id,status,receipt_hash,created_at,updated_at FROM core_v2_legacy_handover_intents WHERE intent_id=? LIMIT 1')
      .bind(intentId).first();
  }
  async function listRecoverable({ phoneNumber, limit = 10 } = {}) {
    if (phoneNumber !== senderPhoneNumber || !PHONE.test(phoneNumber || '') || !Number.isSafeInteger(limit) || limit < 1 || limit > 25) {
      return { ok:false, code:'CROSS_DB_RECOVERY_QUERY_INVALID', intents:[] };
    }
    try {
      await assertWriteOwnership();
      const result = await guardedWorkerDb.prepare(`SELECT intent_id,actor_id,phone_number,provider,message_id,status,updated_at
        FROM core_v2_legacy_handover_intents
        WHERE phone_number=? AND status IN ('PREPARED','CORE_COMMITTED')
        ORDER BY created_at ASC LIMIT ?`).bind(phoneNumber,limit).all();
      return { ok:true, intents:Array.isArray(result?.results) ? result.results : [] };
    } catch (_) {
      return { ok:false, code:'CROSS_DB_RECOVERY_QUERY_FAILED', retrySafe:true, intents:[] };
    }
  }
  async function recoverPending({ phoneNumber, now, limit = 10 } = {}) {
    if (!timeOk(now)) return { ok:false, code:'CROSS_DB_RECOVERY_TIME_INVALID', recovered:[], pending:[] };
    const listed = await listRecoverable({ phoneNumber, limit });
    if (!listed.ok) return { ...listed, recovered:[], pending:[] };
    const recovered = [];
    const pending = [];
    for (const intent of listed.intents) {
      const result = await recover(intent.intent_id, now);
      (result.ok && result.status === 'COMPLETED' ? recovered : pending).push({
        intentId:intent.intent_id,
        status:result.status || intent.status,
        code:result.code || null
      });
    }
    return { ok:pending.length===0, recovered, pending };
  }
  async function recover(intentId, now) {
    const existing = await inspect(intentId);
    if (!existing) return {ok:false,code:'CROSS_DB_INTENT_NOT_FOUND'};
    if (existing.phone_number !== senderPhoneNumber) return {ok:false,code:'CROSS_DB_SENDER_MISMATCH'};
    if (existing.status === 'COMPLETED') return {ok:true,status:'COMPLETED',intentId};
    const receipt = await commitCore(intentId, now);
    if (!receipt.ok) return receipt;
    return finalize({intentId}, now);
  }
  return Object.freeze({prepare,commitCore,finalize,inspect,listRecoverable,recover,recoverPending});
}
