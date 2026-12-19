import { encryptInboundPayload, decryptInboundPayload } from "../whatsapp/inboundPayloadCrypto.js";
import { sha256Hex, sealPlan } from "./plan.js";

const PROVIDERS = new Set(["GREEN_API", "META_WEBHOOK"]);
const OUTCOME_STATUS = new Set(["HELP", "NEEDS_CLARIFICATION", "JOURNEY_ADVANCE_PENDING"]);

function requireDb(db) {
  if (!db?.prepare || typeof db.batch !== "function") throw new Error("CORE3_D1_UNAVAILABLE");
}

async function actorKey(actorId, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(actorId)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function requireEvent(event) {
  if (!event || !PROVIDERS.has(event.provider) ||
      typeof event.eventId !== "string" || !event.eventId ||
      typeof event.actorId !== "string" || !event.actorId ||
      typeof event.claimToken !== "string" || !event.claimToken) {
    throw new Error("CORE3_INVALID_EVENT_IDENTITY");
  }
}

/**
 * D1 persistence adapter. It reuses whatsapp_inbound_events as the only
 * inbound claim authority; Core 3.0 never creates a competing event ledger.
 */
export function createCore3D1Store(db, { now = () => Date.now(), encryptionSecret } = {}) {
  requireDb(db);
  if (typeof encryptionSecret !== "string" || encryptionSecret.length < 32) {
    throw new Error("CORE3_PLAN_ENCRYPTION_KEY_REQUIRED");
  }

  async function assertOwned(event) {
    requireEvent(event);
    const row = await db.prepare(`SELECT status, processing_token
      FROM whatsapp_inbound_events WHERE provider=? AND message_id=? LIMIT 1`)
      .bind(event.provider, event.eventId).first();
    if (row?.status !== "PROCESSING" || row.processing_token !== event.claimToken) {
      throw new Error("CORE3_INBOUND_CLAIM_NOT_OWNED");
    }
    return true;
  }

  async function loadPlan(event) {
    await assertOwned(event);
    const row = await db.prepare(`SELECT p.actor_id,p.plan_hash,p.plan_json,p.status,
        COUNT(t.task_id) AS task_count
      FROM core_v3_plans p
      JOIN whatsapp_inbound_events e ON e.provider=p.provider AND e.message_id=p.message_id
      LEFT JOIN core_v3_plan_tasks t ON t.provider=p.provider AND t.message_id=p.message_id
      WHERE p.provider=? AND p.message_id=?
        AND e.status='PROCESSING'
      GROUP BY p.provider,p.message_id LIMIT 1`)
      .bind(event.provider,event.eventId).first();
    if (!row) return null;
    if (row.actor_id !== await actorKey(event.actorId, encryptionSecret)) throw new Error("CORE3_PLAN_ACTOR_CONFLICT");
    if (typeof row.plan_json !== "string" || !row.plan_json.startsWith("enc:v1:")) {
      throw new Error("CORE3_PLAN_CIPHERTEXT_INVALID");
    }
    const decrypted = await decryptInboundPayload(row.plan_json, encryptionSecret);
    if (!decrypted) throw new Error("CORE3_PLAN_DECRYPTION_FAILED");
    if (!decrypted || decrypted.provider !== event.provider || decrypted.eventId !== event.eventId ||
        decrypted.actorId !== event.actorId || !Array.isArray(decrypted.tasks) || !decrypted.tasks.length) {
      throw new Error("CORE3_PLAN_CONTENT_INVALID");
    }
    const sealed = await sealPlan(decrypted);
    if (sealed.hash !== row.plan_hash) throw new Error("CORE3_PLAN_HASH_VERIFICATION_FAILED");
    const taskRows = await db.prepare(`SELECT actor_id,task_id,task_hash,task_order FROM core_v3_plan_tasks
      WHERE provider=? AND message_id=? ORDER BY task_order ASC`).bind(event.provider,event.eventId).all();
    const actorDigest = await actorKey(event.actorId, encryptionSecret);
    const expected = decrypted.tasks.map(async (task, index) => ({
      taskId: task.taskId, taskHash: await sha256Hex(task), taskOrder: index
    }));
    const expectedRows = await Promise.all(expected);
    const actualRows = taskRows.results || [];
    if (actualRows.length !== expectedRows.length || expectedRows.some((item, index) =>
      actualRows[index]?.actor_id !== actorDigest ||
      actualRows[index]?.task_id !== item.taskId ||
      actualRows[index]?.task_hash !== item.taskHash ||
      Number(actualRows[index]?.task_order) !== item.taskOrder
    )) throw new Error("CORE3_PLAN_TASK_INTEGRITY_FAILED");
    return {
      planHash: row.plan_hash,
      status: row.status,
      taskCount: Number(row.task_count),
      plan: decrypted
    };
  }

  async function savePlan(event, plan) {
    requireEvent(event);
    if (!plan || plan.provider !== event.provider || plan.eventId !== event.eventId ||
        plan.actorId !== event.actorId || typeof plan.planHash !== "string" ||
        !/^[a-f0-9]{64}$/.test(plan.planHash) || typeof plan.canonical !== "string") {
      throw new Error("CORE3_INVALID_DURABLE_PLAN");
    }
    if (await sha256Hex(plan.canonical) !== plan.planHash) throw new Error("CORE3_PLAN_HASH_MISMATCH");
    let durablePlan;
    try { durablePlan = JSON.parse(plan.canonical); } catch (_) { throw new Error("CORE3_PLAN_CANONICAL_JSON_INVALID"); }
    if (durablePlan?.schemaVersion !== "3.0" || durablePlan.provider !== event.provider ||
        durablePlan.eventId !== event.eventId || durablePlan.actorId !== event.actorId ||
        !Array.isArray(durablePlan.tasks) || !durablePlan.tasks.length) {
      throw new Error("CORE3_PLAN_CANONICAL_IDENTITY_MISMATCH");
    }
    const createdAt = Number.isSafeInteger(durablePlan.createdAt) ? durablePlan.createdAt : now();
    const actorDigest = await actorKey(event.actorId, encryptionSecret);
    const encryptedPlan = await encryptInboundPayload(durablePlan, encryptionSecret);
    if (typeof encryptedPlan !== "string" || !encryptedPlan.startsWith("enc:v1:")) {
      throw new Error("CORE3_PLAN_ENCRYPTION_FAILED");
    }
    const expectedTasks = [];
    const statements = [
      db.prepare(`INSERT OR IGNORE INTO core_v3_plans
        (provider,message_id,actor_id,plan_hash,status,plan_json,created_at,updated_at)
        SELECT ?,?,?,?,'PLANNED',?,?,?
        FROM whatsapp_inbound_events
        WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
        .bind(event.provider,event.eventId,actorDigest,plan.planHash,encryptedPlan,createdAt,createdAt,
          event.provider,event.eventId,event.claimToken)
    ];

    for (let index = 0; index < durablePlan.tasks.length; index++) {
      const task = durablePlan.tasks[index];
      if (!task || typeof task.taskId !== "string" || !task.capability?.id || !task.capability?.version) {
        throw new Error("CORE3_INVALID_PLAN_TASK");
      }
      const taskHash = await sha256Hex(task);
      const encryptedTask = await encryptInboundPayload(task, encryptionSecret);
      if (typeof encryptedTask !== "string" || !encryptedTask.startsWith("enc:v1:")) {
        throw new Error("CORE3_TASK_ENCRYPTION_FAILED");
      }
      expectedTasks.push({ taskId: task.taskId, taskHash, taskOrder: index });
      statements.push(db.prepare(`INSERT OR IGNORE INTO core_v3_plan_tasks
        (provider,message_id,actor_id,task_id,task_order,capability_id,capability_version,
         intent,task_hash,requires_approval,status,task_json,created_at,updated_at)
        SELECT ?,?,?,?,?,?,?,?,?,?,'PLANNED',?,?,?
        FROM core_v3_plans p
        JOIN whatsapp_inbound_events e ON e.provider=p.provider AND e.message_id=p.message_id
        WHERE p.provider=? AND p.message_id=? AND p.actor_id=? AND p.plan_hash=?
          AND e.status='PROCESSING' AND e.processing_token=?`)
        .bind(event.provider,event.eventId,actorDigest,task.taskId,index,task.capability.id,
          task.capability.version,task.intent,taskHash,task.requiresApproval ? 1 : 0,encryptedTask,createdAt,createdAt,
          event.provider,event.eventId,actorDigest,durablePlan.planHash,event.claimToken));
    }

    await db.batch(statements);
    const persisted = await db.prepare(`SELECT plan_hash,actor_id,status FROM core_v3_plans
      WHERE provider=? AND message_id=? LIMIT 1`).bind(event.provider,event.eventId).first();
    if (persisted?.plan_hash !== durablePlan.planHash || persisted?.actor_id !== actorDigest) {
      throw new Error("CORE3_PLAN_PERSISTENCE_NOT_CONFIRMED");
    }
    const rows = await db.prepare(`SELECT task_id,task_hash,task_order FROM core_v3_plan_tasks
      WHERE provider=? AND message_id=? ORDER BY task_order ASC`).bind(event.provider,event.eventId).all();
    const actualTasks = rows.results || [];
    if (actualTasks.length !== expectedTasks.length || expectedTasks.some((expected, index) =>
      actualTasks[index]?.task_id !== expected.taskId ||
      actualTasks[index]?.task_hash !== expected.taskHash ||
      Number(actualTasks[index]?.task_order) !== expected.taskOrder
    )) throw new Error("CORE3_PLAN_TASK_SET_INCOMPLETE");
    return { planHash: persisted.plan_hash, status: persisted.status };
  }

  async function recordClarification(event, outcome) {
    await assertOwned(event);
    const status = String(outcome?.code || "");
    const mapped = status === "HELP" ? "HELP"
      : status === "JOURNEY_ANSWER_REQUIRES_VERSIONED_ADVANCE" ? "JOURNEY_ADVANCE_PENDING"
      : "NEEDS_CLARIFICATION";
    if (!OUTCOME_STATUS.has(mapped)) throw new Error("CORE3_INVALID_OUTCOME_STATUS");
    const timestamp = now();
    const actorDigest = await actorKey(event.actorId, encryptionSecret);
    const encryptedOutcome = await encryptInboundPayload(outcome || {}, encryptionSecret);
    if (typeof encryptedOutcome !== "string" || !encryptedOutcome.startsWith("enc:v1:")) {
      throw new Error("CORE3_OUTCOME_ENCRYPTION_FAILED");
    }
    await db.prepare(`INSERT OR IGNORE INTO core_v3_inbound_outcomes
      (provider,message_id,actor_id,status,outcome_json,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?
      FROM whatsapp_inbound_events
      WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
      .bind(event.provider,event.eventId,actorDigest,mapped,encryptedOutcome,timestamp,timestamp,
        event.provider,event.eventId,event.claimToken).run();
    const saved = await db.prepare(`SELECT actor_id,status,outcome_json FROM core_v3_inbound_outcomes
      WHERE provider=? AND message_id=? LIMIT 1`).bind(event.provider,event.eventId).first();
    if (!saved || saved.actor_id !== actorDigest || saved.status !== mapped ||
        typeof saved.outcome_json !== "string" || !saved.outcome_json.startsWith("enc:v1:")) {
      throw new Error("CORE3_OUTCOME_PERSISTENCE_NOT_CONFIRMED");
    }
    const savedOutcome = await decryptInboundPayload(saved.outcome_json, encryptionSecret);
    if (!savedOutcome || JSON.stringify(savedOutcome) !== JSON.stringify(outcome || {})) {
      throw new Error("CORE3_OUTCOME_CONTENT_MISMATCH");
    }
    return { status: saved.status };
  }

  return Object.freeze({ assertOwned, loadPlan, savePlan, recordClarification });
}
