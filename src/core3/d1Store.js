import { encryptInboundPayload, decryptInboundPayload } from "../whatsapp/inboundPayloadCrypto.js";
import { sha256Hex, sealPlan } from "./plan.js";

const PROVIDERS = new Set(["GREEN_API", "META_WEBHOOK"]);
const OUTCOME_STATUS = new Set(["HELP", "NEEDS_CLARIFICATION", "JOURNEY_ADVANCE_PENDING"]);
const safeId = value => typeof value === "string" && value.length > 0 && value.length <= 256;
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

function requireDb(db) {
  if (!db?.prepare || typeof db.batch !== "function") throw new Error("CORE3_D1_UNAVAILABLE");
}

async function hmacHex(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(String(value))));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function actorKey(actorId, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(actorId)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function requireOperationEvent(event) {
  if (!event || !PROVIDERS.has(event.provider) || !safeId(event.eventId) || !safeId(event.actorId)) {
    throw new Error("CORE3_OPERATION_EVENT_IDENTITY_INVALID");
  }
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
export function createCore3D1Store(db, { now = () => Date.now(), encryptionSecret, identitySecret } = {}) {
  requireDb(db);
  if (typeof encryptionSecret !== "string" || encryptionSecret.length < 32) {
    throw new Error("CORE3_PLAN_ENCRYPTION_KEY_REQUIRED");
  }
  if (typeof identitySecret !== "string" || identitySecret.length < 32) {
    throw new Error("CORE3_IDENTITY_HMAC_KEY_REQUIRED");
  }

  async function assertOwned(event) {
    requireEvent(event);
    const row = await db.prepare(`SELECT status, processing_token,payload_json
      FROM whatsapp_inbound_events WHERE provider=? AND message_id=? LIMIT 1`)
      .bind(event.provider, event.eventId).first();
    if (row?.status !== "PROCESSING" || row.processing_token !== event.claimToken) {
      throw new Error("CORE3_INBOUND_CLAIM_NOT_OWNED");
    }
    if (typeof row.payload_json !== "string" || !row.payload_json.startsWith("enc:v1:")) {
      throw new Error("CORE3_INBOUND_ACTOR_BINDING_UNAVAILABLE");
    }
    const payload = await decryptInboundPayload(row.payload_json,encryptionSecret);
    if (!payload || typeof payload.sender !== "string" || payload.sender !== event.actorId) {
      throw new Error("CORE3_INBOUND_ACTOR_BINDING_FAILED");
    }
    return true;
  }

  async function assertPlanOpen(event, actorDigest) {
    const plan = await db.prepare(`SELECT status FROM core_v3_plans
      WHERE provider=? AND message_id=? AND actor_id=? LIMIT 1`)
      .bind(event.provider,event.eventId,actorDigest).first();
    if (!plan || ["COMPLETED","FAILED_FINAL"].includes(plan.status)) {
      throw new Error("CORE3_PLAN_NOT_OPEN_FOR_STAGING");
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
    if (row.actor_id !== await actorKey(event.actorId,identitySecret)) throw new Error("CORE3_PLAN_ACTOR_CONFLICT");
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
    const taskRows = await db.prepare(`SELECT actor_id,task_id,task_hash,task_order,capability_id,capability_version,intent,requires_approval FROM core_v3_plan_tasks
      WHERE provider=? AND message_id=? ORDER BY task_order ASC`).bind(event.provider,event.eventId).all();
    const actorDigest = await actorKey(event.actorId,identitySecret);
    const expected = decrypted.tasks.map(async (task, index) => ({
      taskId: task.taskId, taskHash: await sha256Hex(task), taskOrder: index,
      capabilityId: task.capability.id, capabilityVersion: task.capability.version,
      intent: task.intent, requiresApproval: task.requiresApproval ? 1 : 0
    }));
    const expectedRows = await Promise.all(expected);
    const actualRows = taskRows.results || [];
    if (actualRows.length !== expectedRows.length || expectedRows.some((item, index) =>
      actualRows[index]?.actor_id !== actorDigest ||
      actualRows[index]?.task_id !== item.taskId ||
      actualRows[index]?.task_hash !== item.taskHash ||
      Number(actualRows[index]?.task_order) !== item.taskOrder ||
      actualRows[index]?.capability_id !== item.capabilityId ||
      actualRows[index]?.capability_version !== item.capabilityVersion ||
      actualRows[index]?.intent !== item.intent ||
      Number(actualRows[index]?.requires_approval) !== item.requiresApproval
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
    const actorDigest = await actorKey(event.actorId,identitySecret);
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
      expectedTasks.push({ taskId: task.taskId, taskHash, taskOrder: index,
        actorId: actorDigest, capabilityId: task.capability.id,
        capabilityVersion: task.capability.version, intent: task.intent,
        requiresApproval: task.requiresApproval ? 1 : 0 });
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
    const rows = await db.prepare(`SELECT actor_id,task_id,task_hash,task_order,capability_id,capability_version,intent,requires_approval FROM core_v3_plan_tasks
      WHERE provider=? AND message_id=? ORDER BY task_order ASC`).bind(event.provider,event.eventId).all();
    const actualTasks = rows.results || [];
    if (actualTasks.length !== expectedTasks.length || expectedTasks.some((expected, index) =>
      actualTasks[index]?.task_id !== expected.taskId ||
      actualTasks[index]?.actor_id !== expected.actorId ||
      actualTasks[index]?.task_hash !== expected.taskHash ||
      Number(actualTasks[index]?.task_order) !== expected.taskOrder ||
      actualTasks[index]?.capability_id !== expected.capabilityId ||
      actualTasks[index]?.capability_version !== expected.capabilityVersion ||
      actualTasks[index]?.intent !== expected.intent ||
      Number(actualTasks[index]?.requires_approval) !== expected.requiresApproval
    )) throw new Error("CORE3_PLAN_TASK_SET_INCOMPLETE");
    return { planHash: persisted.plan_hash, status: persisted.status };
  }

  async function createApproval(event, taskId, expiresAt) {
    requireOperationEvent(event);
    const timestamp = now();
    if (!safeId(taskId) || !Number.isSafeInteger(expiresAt) ||
        expiresAt <= timestamp || expiresAt > timestamp + 24 * 60 * 60 * 1000) {
      throw new Error("CORE3_APPROVAL_REQUEST_INVALID");
    }
    const actorDigest = await actorKey(event.actorId,identitySecret);
    await assertPlanOpen(event,actorDigest);
    const task = await db.prepare(`SELECT task_hash,requires_approval,status
      FROM core_v3_plan_tasks WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? LIMIT 1`)
      .bind(event.provider,event.eventId,taskId,actorDigest).first();
    if (!task || Number(task.requires_approval) !== 1 ||
        !["PLANNED","AWAITING_APPROVAL"].includes(task.status)) {
      throw new Error("CORE3_TASK_NOT_APPROVABLE");
    }

    let pending = await db.prepare(`SELECT approval_id,task_hash,status,expires_at
      FROM core_v3_approvals
      WHERE actor_id=? AND provider=? AND message_id=? AND task_id=? AND status='PENDING'
      LIMIT 1`).bind(actorDigest,event.provider,event.eventId,taskId).first();
    if (pending && Number(pending.expires_at) > timestamp) {
      if (pending.task_hash !== task.task_hash) throw new Error("CORE3_PENDING_APPROVAL_TASK_HASH_CONFLICT");
      await db.prepare(`UPDATE core_v3_plan_tasks SET status='AWAITING_APPROVAL',updated_at=?
        WHERE provider=? AND message_id=? AND task_id=? AND actor_id=?
          AND task_hash=? AND requires_approval=1 AND status IN ('PLANNED','AWAITING_APPROVAL')`)
        .bind(timestamp,event.provider,event.eventId,taskId,actorDigest,task.task_hash).run();
      await db.prepare(`UPDATE core_v3_plans SET status=CASE
          WHEN EXISTS (SELECT 1 FROM core_v3_plan_tasks t
            WHERE t.provider=core_v3_plans.provider AND t.message_id=core_v3_plans.message_id
              AND t.actor_id=core_v3_plans.actor_id AND t.status='EXECUTING')
          THEN 'EXECUTING' ELSE 'AWAITING_APPROVAL' END,updated_at=?
        WHERE provider=? AND message_id=? AND actor_id=? AND status<>'COMPLETED'`)
        .bind(timestamp,event.provider,event.eventId,actorDigest).run();
      return { approvalId: pending.approval_id, taskId, taskHash: task.task_hash,
        expiresAt: Number(pending.expires_at), status: "PENDING", reused: true };
    }
    if (pending) {
      await db.prepare(`UPDATE core_v3_approvals SET status='EXPIRED',updated_at=?
        WHERE actor_id=? AND approval_id=? AND status='PENDING' AND expires_at<=?`)
        .bind(timestamp,actorDigest,pending.approval_id,timestamp).run();
    }

    const approvalId = crypto.randomUUID();
    let insertError = null;
    try {
      await db.prepare(`INSERT INTO core_v3_approvals
        (approval_id,actor_id,provider,message_id,task_id,task_hash,status,expires_at,created_at,updated_at)
        SELECT ?,?,?,?,?,?,'PENDING',?,?,?
        FROM core_v3_plan_tasks t
        WHERE t.provider=? AND t.message_id=? AND t.task_id=? AND t.actor_id=?
          AND t.task_hash=? AND t.requires_approval=1
          AND t.status IN ('PLANNED','AWAITING_APPROVAL')`)
        .bind(approvalId,actorDigest,event.provider,event.eventId,taskId,task.task_hash,
          expiresAt,timestamp,timestamp,event.provider,event.eventId,taskId,actorDigest,task.task_hash).run();
    } catch (error) { insertError = error; }
    pending = await db.prepare(`SELECT approval_id,task_hash,status,expires_at FROM core_v3_approvals
      WHERE actor_id=? AND provider=? AND message_id=? AND task_id=? AND status='PENDING'
      LIMIT 1`).bind(actorDigest,event.provider,event.eventId,taskId).first();
    if (!pending) {
      if (insertError) throw insertError;
      throw new Error("CORE3_APPROVAL_PERSISTENCE_NOT_CONFIRMED");
    }
    if (pending.task_hash !== task.task_hash || Number(pending.expires_at) <= timestamp) {
      throw new Error("CORE3_APPROVAL_PERSISTENCE_NOT_CONFIRMED");
    }
    await db.prepare(`UPDATE core_v3_plan_tasks SET status='AWAITING_APPROVAL',updated_at=?
      WHERE provider=? AND message_id=? AND task_id=? AND actor_id=?
        AND task_hash=? AND requires_approval=1 AND status IN ('PLANNED','AWAITING_APPROVAL')`)
      .bind(timestamp,event.provider,event.eventId,taskId,actorDigest,task.task_hash).run();
    await db.prepare(`UPDATE core_v3_plans SET status=CASE
        WHEN EXISTS (SELECT 1 FROM core_v3_plan_tasks t
          WHERE t.provider=core_v3_plans.provider AND t.message_id=core_v3_plans.message_id
            AND t.actor_id=core_v3_plans.actor_id AND t.status='EXECUTING')
        THEN 'EXECUTING' ELSE 'AWAITING_APPROVAL' END,updated_at=?
      WHERE provider=? AND message_id=? AND actor_id=? AND status<>'COMPLETED'`)
      .bind(timestamp,event.provider,event.eventId,actorDigest).run();
    return {
      approvalId: pending.approval_id, taskId, taskHash: task.task_hash,
      expiresAt: Number(pending.expires_at), status: "PENDING",
      reused: pending.approval_id !== approvalId
    };
  }

  async function consumeApproval({ provider, eventId, actorId, taskId, taskHash, approvalId }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        !safeId(taskId) || !/^[a-f0-9]{64}$/.test(String(taskHash || "")) || !safeId(approvalId)) {
      throw new Error("CORE3_APPROVAL_CONSUMPTION_IDENTITY_INVALID");
    }
    const actorDigest = await actorKey(actorId,identitySecret);
    const timestamp = now();
    const updated = await db.prepare(`UPDATE core_v3_approvals SET status='CONSUMED',
      consumed_at=?,updated_at=?
      WHERE actor_id=? AND approval_id=? AND provider=? AND message_id=?
        AND task_id=? AND task_hash=? AND status='PENDING' AND expires_at>?
        AND EXISTS (
          SELECT 1 FROM core_v3_plan_tasks t
          WHERE t.provider=core_v3_approvals.provider
            AND t.message_id=core_v3_approvals.message_id
            AND t.task_id=core_v3_approvals.task_id
            AND t.actor_id=core_v3_approvals.actor_id
            AND t.task_hash=core_v3_approvals.task_hash
            AND t.requires_approval=1
            AND t.status='AWAITING_APPROVAL'
        )`)
      .bind(timestamp,timestamp,actorDigest,approvalId,provider,eventId,taskId,taskHash,timestamp).run();
    if (Number(updated?.meta?.changes || 0) === 1) return { status: "CONSUMED", approvalId, taskId };
    const existing = await db.prepare(`SELECT status,task_hash,expires_at,provider,message_id,task_id
      FROM core_v3_approvals WHERE actor_id=? AND approval_id=? LIMIT 1`)
      .bind(actorDigest,approvalId).first();
    if (existing?.status === "CONSUMED" && existing.task_hash === taskHash &&
        existing.provider === provider && existing.message_id === eventId && existing.task_id === taskId) {
      return { status: "CONSUMED", approvalId, taskId, duplicate: true };
    }
    throw new Error("CORE3_APPROVAL_INVALID_EXPIRED_REUSED_OR_MISMATCHED");
  }

  async function consumeApprovalFromButton({ provider,eventId,actorId,buttonId }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        typeof buttonId !== "string" || !/^mrai:approve:[0-9a-f-]{36}$/.test(buttonId)) {
      throw new Error("CORE3_APPROVAL_BUTTON_INVALID");
    }
    const approvalId = buttonId.slice("mrai:approve:".length);
    const actorDigest = await actorKey(actorId,identitySecret);
    const approval = await db.prepare(`SELECT provider,message_id,task_id,task_hash,status,expires_at
      FROM core_v3_approvals WHERE actor_id=? AND approval_id=? LIMIT 1`)
      .bind(actorDigest,approvalId).first();
    if (!approval || approval.provider !== provider) {
      throw new Error("CORE3_APPROVAL_BUTTON_NOT_OWNED");
    }
    if (approval.status === "PENDING") {
      await consumeApproval({
        provider:approval.provider,eventId:approval.message_id,actorId,
        taskId:approval.task_id,taskHash:approval.task_hash,approvalId
      });
    } else if (approval.status !== "CONSUMED") {
      throw new Error("CORE3_APPROVAL_BUTTON_EXPIRED_OR_REVOKED");
    }
    const task = await db.prepare(`SELECT capability_id,capability_version,requires_approval
      FROM core_v3_plan_tasks WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? AND task_hash=? LIMIT 1`)
      .bind(approval.provider,approval.message_id,approval.task_id,actorDigest,approval.task_hash).first();
    if (!task || Number(task.requires_approval) !== 1) throw new Error("CORE3_APPROVAL_TASK_NOT_FOUND");
    return {
      status:"CONSUMED",approvalId,provider:approval.provider,eventId:approval.message_id,
      actorId,taskId:approval.task_id,taskHash:approval.task_hash,
      capabilityId:task.capability_id,capabilityVersion:task.capability_version,
      duplicate:approval.status === "CONSUMED"
    };
  }

  async function loadOperationForTask({ provider,eventId,actorId,taskId }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) || !safeId(taskId)) {
      throw new Error("CORE3_OPERATION_TASK_LOOKUP_INVALID");
    }
    const actorDigest = await actorKey(actorId,identitySecret);
    const row = await db.prepare(`SELECT operation_key FROM core_v3_operations
      WHERE provider=? AND message_id=? AND actor_id=? AND task_id=? LIMIT 1`)
      .bind(provider,eventId,actorDigest,taskId).first();
    if (!row) return null;
    return loadOperation({provider,eventId,actorId,operationKey:row.operation_key});
  }

  async function revokeApproval({ actorId, approvalId }) {
    if (!safeId(actorId) || !safeId(approvalId)) throw new Error("CORE3_APPROVAL_REVOCATION_IDENTITY_INVALID");
    const actorDigest = await actorKey(actorId,identitySecret);
    const approval = await db.prepare(`SELECT provider,message_id,task_id,task_hash
      FROM core_v3_approvals WHERE actor_id=? AND approval_id=? AND status='PENDING' LIMIT 1`)
      .bind(actorDigest,approvalId).first();
    if (!approval) return { status: "UNCHANGED" };
    const timestamp = now();
    const updated = await db.prepare(`UPDATE core_v3_approvals SET status='REVOKED',updated_at=?
      WHERE actor_id=? AND approval_id=? AND status='PENDING'`)
      .bind(timestamp,actorDigest,approvalId).run();
    if (Number(updated?.meta?.changes || 0) !== 1) return { status: "UNCHANGED" };
    await db.prepare(`UPDATE core_v3_plan_tasks SET status='AWAITING_APPROVAL',updated_at=?
      WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? AND task_hash=? AND status='READY'
        AND EXISTS (
          SELECT 1 FROM core_v3_operations o WHERE o.provider=? AND o.message_id=?
            AND o.task_id=? AND o.actor_id=? AND o.status='PREPARED' AND o.attempt_count=0
        )`)
      .bind(timestamp,approval.provider,approval.message_id,approval.task_id,actorDigest,approval.task_hash,
        approval.provider,approval.message_id,approval.task_id,actorDigest).run();
    await db.prepare(`UPDATE core_v3_plans SET status=CASE
        WHEN EXISTS (SELECT 1 FROM core_v3_plan_tasks t
          WHERE t.provider=core_v3_plans.provider AND t.message_id=core_v3_plans.message_id
            AND t.actor_id=core_v3_plans.actor_id AND t.status='EXECUTING')
        THEN 'EXECUTING' ELSE 'AWAITING_APPROVAL' END,updated_at=?
      WHERE provider=? AND message_id=? AND actor_id=? AND status<>'COMPLETED'`)
      .bind(timestamp,approval.provider,approval.message_id,actorDigest).run();
    return { status: "REVOKED" };
  }

  async function markTaskReady(event, taskId, approvalId = null) {
    requireOperationEvent(event);
    if (typeof taskId !== "string" || !taskId) throw new Error("CORE3_TASK_ID_REQUIRED");
    const actorDigest = await actorKey(event.actorId,identitySecret);
    await assertPlanOpen(event,actorDigest);
    const task = await db.prepare(`SELECT task_hash,requires_approval,status,task_json
      FROM core_v3_plan_tasks WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? LIMIT 1`)
      .bind(event.provider,event.eventId,taskId,actorDigest).first();
    if (!task) throw new Error("CORE3_TASK_NOT_FOUND");
    if (typeof task.task_json !== "string" || !task.task_json.startsWith("enc:v1:")) throw new Error("CORE3_TASK_PAYLOAD_INVALID");
    const sealedTask = await decryptInboundPayload(task.task_json,encryptionSecret);
    if (!sealedTask || await sha256Hex(sealedTask) !== task.task_hash || !Array.isArray(sealedTask.dependsOn)) {
      throw new Error("CORE3_TASK_PAYLOAD_INTEGRITY_FAILED");
    }
    for (const dependencyId of sealedTask.dependsOn) {
      const dependency = await db.prepare(`SELECT status FROM core_v3_operations
        WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? LIMIT 1`)
        .bind(event.provider,event.eventId,dependencyId,actorDigest).first();
      if (dependency?.status !== "COMPLETED") throw new Error("CORE3_TASK_DEPENDENCIES_NOT_COMPLETED");
    }
    if (["READY","EXECUTING","COMPLETED","RECOVERY_REQUIRED"].includes(task.status)) {
      if (Number(task.requires_approval) === 1 && task.status === "READY") {
        if (typeof approvalId !== "string" || !approvalId) throw new Error("CORE3_EXACT_APPROVAL_REQUIRED");
        const approval = await db.prepare(`SELECT status,task_hash,expires_at FROM core_v3_approvals
          WHERE actor_id=? AND approval_id=? AND provider=? AND message_id=? AND task_id=? LIMIT 1`)
          .bind(actorDigest,approvalId,event.provider,event.eventId,taskId).first();
        if (approval?.status !== "CONSUMED" || approval.task_hash !== task.task_hash ||
            Number(approval.expires_at) <= now()) {
          await db.prepare(`UPDATE core_v3_plan_tasks SET status='AWAITING_APPROVAL',updated_at=?
            WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? AND task_hash=? AND status='READY'`)
            .bind(now(),event.provider,event.eventId,taskId,actorDigest,task.task_hash).run();
          return { taskId,status:"AWAITING_APPROVAL",code:"APPROVAL_EXPIRED_OR_REVOKED" };
        }
      }
      return { taskId,status:task.status,duplicate:true };
    }
    let result;
    if (Number(task.requires_approval) === 1) {
      if (typeof approvalId !== "string" || !approvalId) throw new Error("CORE3_EXACT_APPROVAL_REQUIRED");
      result = await db.prepare(`UPDATE core_v3_plan_tasks SET status='READY',updated_at=?
        WHERE provider=? AND message_id=? AND task_id=? AND actor_id=?
          AND task_hash=? AND requires_approval=1
          AND status IN ('PLANNED','AWAITING_APPROVAL')
          AND EXISTS (
            SELECT 1 FROM core_v3_approvals a
            WHERE a.actor_id=? AND a.approval_id=? AND a.provider=?
              AND a.message_id=? AND a.task_id=? AND a.task_hash=?
              AND a.status='CONSUMED' AND a.expires_at>?
          )`)
        .bind(now(),event.provider,event.eventId,taskId,actorDigest,task.task_hash,
          actorDigest,approvalId,event.provider,event.eventId,taskId,task.task_hash,now()).run();
    } else {
      if (approvalId != null) throw new Error("UNEXPECTED_APPROVAL_FOR_UNPROTECTED_TASK");
      result = await db.prepare(`UPDATE core_v3_plan_tasks SET status='READY',updated_at=?
        WHERE provider=? AND message_id=? AND task_id=? AND actor_id=?
          AND requires_approval=0 AND status='PLANNED'`)
        .bind(now(),event.provider,event.eventId,taskId,actorDigest).run();
    }
    if (Number(result?.meta?.changes || 0) !== 1) throw new Error("CORE3_TASK_NOT_READY_OR_APPROVAL_INVALID");
    return { taskId, status: "READY" };
  }

  async function createOperation(event, options = {}) {
    requireOperationEvent(event);
    const { taskId, capabilityId, approvalId = null } = options;
    if (Object.prototype.hasOwnProperty.call(options, "request")) {
      throw new Error("CORE3_OPERATION_REQUEST_MUST_COME_FROM_SEALED_TASK");
    }
    if (typeof taskId !== "string" || !taskId || typeof capabilityId !== "string" || !capabilityId) {
      throw new Error("CORE3_OPERATION_IDENTITY_INVALID");
    }
    const actorDigest = await actorKey(event.actorId,identitySecret);
    await assertPlanOpen(event,actorDigest);
    const task = await db.prepare(`SELECT task_hash,requires_approval,status,task_json,capability_id,capability_version
      FROM core_v3_plan_tasks WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? LIMIT 1`)
      .bind(event.provider,event.eventId,taskId,actorDigest).first();
    if (!task || task.status !== "READY") throw new Error("CORE3_TASK_NOT_READY");
    if (task.capability_id !== capabilityId || typeof task.task_json !== "string" ||
        !task.task_json.startsWith("enc:v1:")) throw new Error("CORE3_TASK_CAPABILITY_OR_PAYLOAD_INVALID");
    const sealedTask = await decryptInboundPayload(task.task_json, encryptionSecret);
    if (!sealedTask || await sha256Hex(sealedTask) !== task.task_hash ||
        !isRecord(sealedTask.prepared)) throw new Error("CORE3_TASK_PAYLOAD_INTEGRITY_FAILED");
    const request = sealedTask.prepared;
    const sealedRequest = await sealPlan({ request });
    const requestHash = await hmacHex(sealedRequest.canonical,identitySecret);
    if (Number(task.requires_approval) === 1) {
      if (typeof approvalId !== "string" || !approvalId) throw new Error("CORE3_EXACT_APPROVAL_REQUIRED");
      const approval = await db.prepare(`SELECT status,task_hash,expires_at FROM core_v3_approvals
        WHERE actor_id=? AND approval_id=? AND provider=? AND message_id=? AND task_id=? LIMIT 1`)
        .bind(actorDigest,approvalId,event.provider,event.eventId,taskId).first();
      if (approval?.status !== "CONSUMED" || approval.task_hash !== task.task_hash || Number(approval.expires_at) <= now()) {
        throw new Error("CORE3_EXACT_APPROVAL_NOT_VALID");
      }
    } else if (approvalId != null) {
      throw new Error("UNEXPECTED_APPROVAL_FOR_UNPROTECTED_TASK");
    }
    const operationKey = await hmacHex([
      "core3-operation",event.provider,event.eventId,taskId,capabilityId,task.task_hash
    ].join("|"),identitySecret);
    const encryptedRequest = await encryptInboundPayload(request, encryptionSecret);
    if (typeof encryptedRequest !== "string" || !encryptedRequest.startsWith("enc:v1:")) {
      throw new Error("CORE3_OPERATION_REQUEST_ENCRYPTION_FAILED");
    }
    const timestamp = now();
    const operationId = crypto.randomUUID();
    await db.prepare(`INSERT OR IGNORE INTO core_v3_operations
      (operation_id,provider,message_id,actor_id,task_id,capability_id,capability_version,task_hash,
       operation_key,request_hash,approval_id,status,request_json,attempt_count,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,'PREPARED',?,0,?,?
      FROM core_v3_plan_tasks t
      WHERE t.provider=? AND t.message_id=? AND t.task_id=? AND t.actor_id=?
        AND t.task_hash=? AND t.capability_id=? AND t.status='READY'
        AND (
          (t.requires_approval=0 AND ? IS NULL) OR
          (t.requires_approval=1 AND EXISTS (
            SELECT 1 FROM core_v3_approvals a
            WHERE a.actor_id=? AND a.approval_id=? AND a.provider=?
              AND a.message_id=? AND a.task_id=? AND a.task_hash=?
              AND a.status='CONSUMED' AND a.expires_at>?
          ))
        )`)
      .bind(operationId,event.provider,event.eventId,actorDigest,taskId,capabilityId,task.capability_version,task.task_hash,
        operationKey,requestHash,approvalId,encryptedRequest,timestamp,timestamp,
        event.provider,event.eventId,taskId,actorDigest,task.task_hash,capabilityId,
        approvalId,actorDigest,approvalId,event.provider,event.eventId,taskId,task.task_hash,now()).run();
    const saved = await db.prepare(`SELECT operation_id,actor_id,task_id,capability_id,capability_version,task_hash,
        request_hash,approval_id,status,attempt_count,last_error_code FROM core_v3_operations WHERE operation_key=? LIMIT 1`)
      .bind(operationKey).first();
    if (!saved || saved.actor_id !== actorDigest || saved.task_id !== taskId ||
        saved.capability_id !== capabilityId || saved.capability_version !== task.capability_version ||
        saved.task_hash !== task.task_hash || saved.request_hash !== requestHash) {
      throw new Error("CORE3_OPERATION_IDENTITY_CONFLICT");
    }
    if (saved.approval_id !== approvalId) {
      if (Number(task.requires_approval) !== 1 || typeof approvalId !== "string" ||
          saved.status !== "PREPARED" ||
          (Number(saved.attempt_count) !== 0 && saved.last_error_code !== "RECONCILED_NOT_EXECUTED")) {
        throw new Error("CORE3_OPERATION_APPROVAL_REBIND_NOT_ALLOWED");
      }
      const rebound = await db.prepare(`UPDATE core_v3_operations SET approval_id=?,last_error_code=NULL,updated_at=?
        WHERE operation_key=? AND actor_id=? AND status='PREPARED'
          AND (attempt_count=0 OR last_error_code='RECONCILED_NOT_EXECUTED')
          AND task_hash=? AND request_hash=?`)
        .bind(approvalId,timestamp,operationKey,actorDigest,task.task_hash,requestHash).run();
      if (Number(rebound?.meta?.changes || 0) !== 1) throw new Error("CORE3_OPERATION_APPROVAL_REBIND_CONFLICT");
    }
    const finalRow = await db.prepare(`SELECT operation_id,status,attempt_count,approval_id
      FROM core_v3_operations WHERE operation_key=? AND actor_id=? LIMIT 1`)
      .bind(operationKey,actorDigest).first();
    if (!finalRow || finalRow.approval_id !== approvalId) throw new Error("CORE3_OPERATION_APPROVAL_BINDING_NOT_CONFIRMED");
    return { operationId: finalRow.operation_id, operationKey, status: finalRow.status, attemptCount: Number(finalRow.attempt_count) };
  }

  async function claimOperation(event, operationKey, leaseMs = 60000) {
    requireOperationEvent(event);
    if (typeof operationKey !== "string" || !/^[a-f0-9]{64}$/.test(operationKey) ||
        !Number.isSafeInteger(leaseMs) || leaseMs < 1000 || leaseMs > 300000) {
      throw new Error("CORE3_OPERATION_CLAIM_INVALID");
    }
    const actorDigest = await actorKey(event.actorId,identitySecret);
    const token = crypto.randomUUID();
    const timestamp = now();
    const claimed = await db.prepare(`UPDATE core_v3_operations
      SET status='EXECUTING',lease_token=?,lease_expires_at=?,attempt_count=attempt_count+1,updated_at=?
      WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=? AND status='PREPARED'
        AND EXISTS (
          SELECT 1 FROM core_v3_plan_tasks t
          WHERE t.provider=core_v3_operations.provider AND t.message_id=core_v3_operations.message_id
            AND t.task_id=core_v3_operations.task_id AND t.actor_id=core_v3_operations.actor_id
            AND t.task_hash=core_v3_operations.task_hash
            AND t.capability_id=core_v3_operations.capability_id
            AND t.capability_version=core_v3_operations.capability_version AND t.status='READY'
            AND ((t.requires_approval=0 AND core_v3_operations.approval_id IS NULL) OR
              (t.requires_approval=1 AND core_v3_operations.approval_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM core_v3_approvals a WHERE a.actor_id=t.actor_id
                  AND a.approval_id=core_v3_operations.approval_id AND a.provider=t.provider
                  AND a.message_id=t.message_id AND a.task_id=t.task_id AND a.task_hash=t.task_hash
                  AND a.status='CONSUMED' AND a.expires_at>?
              )))
        )`)
      .bind(token,timestamp+leaseMs,timestamp,operationKey,event.provider,event.eventId,actorDigest,timestamp).run();
    if (Number(claimed?.meta?.changes || 0) === 1) {
      const row = await db.prepare(`SELECT o.request_json,o.task_id,o.capability_id,o.capability_version,o.task_hash,o.attempt_count
        FROM core_v3_operations o WHERE o.operation_key=? AND o.lease_token=? LIMIT 1`)
        .bind(operationKey,token).first();
      const request = row?.request_json?.startsWith("enc:v1:")
        ? await decryptInboundPayload(row.request_json,encryptionSecret) : null;
      if (!row || !request) {
        await db.prepare(`UPDATE core_v3_operations SET status='RECOVERY_REQUIRED',lease_token=NULL,
          lease_expires_at=NULL,last_error_code='REQUEST_DECRYPTION_FAILED',updated_at=?
          WHERE operation_key=? AND lease_token=? AND status='EXECUTING'`)
          .bind(now(),operationKey,token).run();
        if (row?.task_id) {
          await db.prepare(`UPDATE core_v3_plan_tasks SET status='RECOVERY_REQUIRED',updated_at=?
            WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? AND task_hash=? AND status='READY'`)
            .bind(now(),event.provider,event.eventId,row.task_id,actorDigest,row.task_hash).run();
        }
        throw new Error("CORE3_OPERATION_REQUEST_UNAVAILABLE");
      }
      const taskStarted = await db.prepare(`UPDATE core_v3_plan_tasks SET status='EXECUTING',updated_at=?
        WHERE provider=? AND message_id=? AND task_id=? AND task_hash=? AND status='READY'`)
        .bind(timestamp,event.provider,event.eventId,row.task_id,row.task_hash).run();
      if (Number(taskStarted?.meta?.changes || 0) !== 1) {
        await db.prepare(`UPDATE core_v3_operations SET status='RECOVERY_REQUIRED',lease_token=NULL,
          lease_expires_at=NULL,last_error_code='TASK_EXECUTION_STATE_CONFLICT',updated_at=?
          WHERE operation_key=? AND lease_token=? AND status='EXECUTING'`)
          .bind(now(),operationKey,token).run();
        throw new Error("CORE3_TASK_EXECUTION_STATE_CONFLICT");
      }
      return {
        claimed: true, operationKey, leaseToken: token, request,
        taskId: row.task_id, capabilityId: row.capability_id,
        capabilityVersion: row.capability_version, taskHash: row.task_hash, attemptCount: Number(row.attempt_count)
      };
    }
    const row = await db.prepare(`SELECT status,lease_expires_at,attempt_count,provider_reference,approval_id,capability_version
      FROM core_v3_operations WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=? LIMIT 1`)
      .bind(operationKey,event.provider,event.eventId,actorDigest).first();
    if (!row) throw new Error("CORE3_OPERATION_NOT_FOUND");
    if (row.status === "PREPARED" && row.approval_id) {
      const approval = await db.prepare(`SELECT status,expires_at FROM core_v3_approvals
        WHERE actor_id=? AND approval_id=? AND provider=? AND message_id=? LIMIT 1`)
        .bind(actorDigest,row.approval_id,event.provider,event.eventId).first();
      if (approval?.status !== "CONSUMED" || Number(approval.expires_at) <= timestamp) {
        await db.prepare(`UPDATE core_v3_plan_tasks SET status='AWAITING_APPROVAL',updated_at=?
          WHERE provider=? AND message_id=? AND task_id=(SELECT task_id FROM core_v3_operations WHERE operation_key=?)
            AND actor_id=? AND status='READY'`)
          .bind(timestamp,event.provider,event.eventId,operationKey,actorDigest).run();
        await db.prepare(`UPDATE core_v3_plans SET status=CASE
            WHEN EXISTS (SELECT 1 FROM core_v3_plan_tasks t
              WHERE t.provider=core_v3_plans.provider AND t.message_id=core_v3_plans.message_id
                AND t.actor_id=core_v3_plans.actor_id AND t.status='EXECUTING')
            THEN 'EXECUTING' ELSE 'AWAITING_APPROVAL' END,updated_at=?
          WHERE provider=? AND message_id=? AND actor_id=? AND status<>'COMPLETED'`)
          .bind(timestamp,event.provider,event.eventId,actorDigest).run();
        return { claimed: false, status: "APPROVAL_EXPIRED_OR_REVOKED" };
      }
      return { claimed: false, status: "TASK_NOT_READY" };
    }
    if (row.status === "EXECUTING" && Number(row.lease_expires_at || 0) <= timestamp) {
      const expired = await db.prepare(`UPDATE core_v3_operations SET status='RECOVERY_REQUIRED',
        lease_token=NULL,lease_expires_at=NULL,last_error_code='OPERATION_LEASE_EXPIRED',updated_at=?
        WHERE operation_key=? AND status='EXECUTING' AND lease_expires_at<=?`)
        .bind(timestamp,operationKey,timestamp).run();
      if (Number(expired?.meta?.changes || 0) === 1) {
        await db.prepare(`UPDATE core_v3_plan_tasks SET status='RECOVERY_REQUIRED',updated_at=?
          WHERE provider=? AND message_id=? AND task_id=(SELECT task_id FROM core_v3_operations WHERE operation_key=?)
            AND actor_id=? AND status='EXECUTING'`)
          .bind(timestamp,event.provider,event.eventId,operationKey,actorDigest).run();
      }
      return { claimed: false, status: "RECOVERY_REQUIRED" };
    }
    return {
      claimed: false, status: row.status,
      duplicate: row.status === "COMPLETED",
      providerReference: row.provider_reference || null,
      attemptCount: Number(row.attempt_count), capabilityVersion: row.capability_version
    };
  }

  async function completeOperation({ provider, eventId, actorId, operationKey, leaseToken, result, providerReference = null }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        !/^[a-f0-9]{64}$/.test(String(operationKey || "")) || !safeId(leaseToken)) {
      throw new Error("CORE3_OPERATION_COMPLETION_IDENTITY_INVALID");
    }
    if (!isRecord(result ?? {})) throw new Error("CORE3_OPERATION_RESULT_MUST_BE_OBJECT");
    if (providerReference != null && (typeof providerReference !== "string" || providerReference.length > 256)) {
      throw new Error("CORE3_PROVIDER_REFERENCE_INVALID");
    }
    const actorDigest = await actorKey(actorId,identitySecret);
    const encryptedResult = await encryptInboundPayload(result ?? {},encryptionSecret);
    if (typeof encryptedResult !== "string" || !encryptedResult.startsWith("enc:v1:")) {
      throw new Error("CORE3_OPERATION_RESULT_ENCRYPTION_FAILED");
    }
    const timestamp = now();
    const operation = await db.prepare(`SELECT task_id,task_hash FROM core_v3_operations
      WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=?
        AND status='EXECUTING' AND lease_token=? AND lease_expires_at>?
      LIMIT 1`).bind(operationKey,provider,eventId,actorDigest,leaseToken,timestamp).first();
    if (!operation) throw new Error("CORE3_OPERATION_LEASE_NOT_OWNED");
    const updated = await db.prepare(`UPDATE core_v3_operations SET status='COMPLETED',
      result_json=?,provider_reference=?,last_error_code=NULL,lease_token=NULL,lease_expires_at=NULL,
      completed_at=?,updated_at=?
      WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=?
        AND status='EXECUTING' AND lease_token=? AND lease_expires_at>?`)
      .bind(encryptedResult,providerReference ? String(providerReference).slice(0,256) : null,
        timestamp,timestamp,operationKey,provider,eventId,actorDigest,leaseToken,timestamp).run();
    if (Number(updated?.meta?.changes || 0) !== 1) throw new Error("CORE3_OPERATION_COMPLETION_NOT_RECORDED");
    const taskUpdated = await db.prepare(`UPDATE core_v3_plan_tasks SET status='COMPLETED',updated_at=?
      WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? AND task_hash=? AND status='EXECUTING'`)
      .bind(timestamp,provider,eventId,operation.task_id,actorDigest,operation.task_hash).run();
    if (Number(taskUpdated?.meta?.changes || 0) !== 1) {
      await db.prepare(`UPDATE core_v3_plans SET status='RECOVERY_REQUIRED',updated_at=?
        WHERE provider=? AND message_id=? AND actor_id=?`)
        .bind(timestamp,provider,eventId,actorDigest).run();
      return { status: "COMPLETED", taskState: "RECOVERY_REQUIRED" };
    }
    const remaining = await db.prepare(`SELECT COUNT(*) AS count FROM core_v3_plan_tasks
      WHERE provider=? AND message_id=? AND actor_id=? AND status<>'COMPLETED'`)
      .bind(provider,eventId,actorDigest).first();
    await db.prepare(`UPDATE core_v3_plans SET status=?,updated_at=?
      WHERE provider=? AND message_id=? AND actor_id=?`)
      .bind(Number(remaining?.count || 0) === 0 ? "COMPLETED" : "EXECUTING",
        timestamp,provider,eventId,actorDigest).run();
    return { status: "COMPLETED", taskState: "COMPLETED" };
  }

  async function markOperationUncertain({ provider, eventId, actorId, operationKey, leaseToken, reason }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        !/^[a-f0-9]{64}$/.test(String(operationKey || "")) || !safeId(leaseToken)) {
      throw new Error("CORE3_OPERATION_UNCERTAIN_IDENTITY_INVALID");
    }
    const actorDigest = await actorKey(actorId,identitySecret);
    const reasonCode = typeof reason === "string" && /^[A-Z0-9_]{1,80}$/.test(reason)
      ? reason : "PROVIDER_OUTCOME_UNKNOWN";
    const operation = await db.prepare(`SELECT task_id,task_hash FROM core_v3_operations
      WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=?
        AND status='EXECUTING' AND lease_token=? AND lease_expires_at>?
      LIMIT 1`).bind(operationKey,provider,eventId,actorDigest,leaseToken,now()).first();
    if (!operation) throw new Error("CORE3_OPERATION_LEASE_NOT_OWNED");
    const updated = await db.prepare(`UPDATE core_v3_operations SET status='RECOVERY_REQUIRED',
      lease_token=NULL,lease_expires_at=NULL,result_json=NULL,last_error_code=?,updated_at=?
      WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=?
        AND status='EXECUTING' AND lease_token=? AND lease_expires_at>?`)
      .bind(reasonCode,now(),operationKey,provider,eventId,actorDigest,leaseToken,now()).run();
    if (Number(updated?.meta?.changes || 0) !== 1) throw new Error("CORE3_OPERATION_UNCERTAIN_NOT_RECORDED");
    await db.prepare(`UPDATE core_v3_plan_tasks SET status='RECOVERY_REQUIRED',updated_at=?
      WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? AND task_hash=? AND status='EXECUTING'`)
      .bind(now(),provider,eventId,operation.task_id,actorDigest,operation.task_hash).run();
    await db.prepare(`UPDATE core_v3_plans SET status='RECOVERY_REQUIRED',updated_at=?
      WHERE provider=? AND message_id=? AND actor_id=?`)
      .bind(now(),provider,eventId,actorDigest).run();
    return { status: "RECOVERY_REQUIRED", reason: reasonCode };
  }

  async function loadOperation({ provider, eventId, actorId, operationKey }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        !/^[a-f0-9]{64}$/.test(String(operationKey || ""))) throw new Error("CORE3_OPERATION_LOOKUP_INVALID");
    const actorDigest = await actorKey(actorId,identitySecret);
    const row = await db.prepare(`SELECT o.*,t.task_json,t.intent,t.task_order
      FROM core_v3_operations o JOIN core_v3_plan_tasks t
        ON t.provider=o.provider AND t.message_id=o.message_id AND t.task_id=o.task_id AND t.actor_id=o.actor_id
      WHERE o.operation_key=? AND o.provider=? AND o.message_id=? AND o.actor_id=? LIMIT 1`)
      .bind(operationKey,provider,eventId,actorDigest).first();
    if (!row) return null;
    const request = typeof row.request_json === "string" && row.request_json.startsWith("enc:v1:")
      ? await decryptInboundPayload(row.request_json,encryptionSecret) : null;
    const result = row.result_json == null ? null
      : (typeof row.result_json === "string" && row.result_json.startsWith("enc:v1:")
        ? await decryptInboundPayload(row.result_json,encryptionSecret) : null);
    const task = typeof row.task_json === "string" && row.task_json.startsWith("enc:v1:")
      ? await decryptInboundPayload(row.task_json,encryptionSecret) : null;
    if (!request || (row.result_json != null && !result) || !task ||
        await sha256Hex(task) !== row.task_hash ||
        task.capability?.id !== row.capability_id ||
        task.capability?.version !== row.capability_version) {
      throw new Error("CORE3_OPERATION_OR_TASK_DECRYPTION_FAILED");
    }
    const sealedRequest = await sealPlan({ request });
    const expectedRequestHash = await hmacHex(sealedRequest.canonical,identitySecret);
    if (expectedRequestHash !== row.request_hash) throw new Error("CORE3_OPERATION_REQUEST_HASH_MISMATCH");
    return {
      operationId: row.operation_id, operationKey: row.operation_key,
      taskId: row.task_id, capabilityId: row.capability_id,
      capabilityVersion: row.capability_version, taskHash: row.task_hash, status: row.status,
      task, request, result, providerReference: row.provider_reference || null,
      lastErrorCode: row.last_error_code || null,
      attemptCount: Number(row.attempt_count)
    };
  }

  async function listRunnableTasks(limit = 25, scope = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
        !isRecord(scope)) {
      throw new Error("CORE3_RUNNABLE_TASK_LIMIT_INVALID");
    }
    let query = `SELECT p.provider,p.message_id,p.actor_id,p.plan_hash,p.plan_json,
        t.task_id,t.task_hash,t.task_json,t.status AS task_status,t.requires_approval,
        t.capability_id,t.capability_version
      FROM core_v3_plans p JOIN core_v3_plan_tasks t
        ON t.provider=p.provider AND t.message_id=p.message_id AND t.actor_id=p.actor_id
      WHERE t.status IN ('PLANNED','AWAITING_APPROVAL')
        AND p.status NOT IN ('COMPLETED','FAILED_FINAL')`;
    const bindings=[];
    if (scope.actorId != null) {
      if (!safeId(scope.actorId)) throw new Error("CORE3_RUNNABLE_TASK_ACTOR_INVALID");
      query += " AND p.actor_id=?";
      bindings.push(await actorKey(scope.actorId,identitySecret));
    }
    if (scope.provider != null || scope.eventId != null) {
      if (!PROVIDERS.has(scope.provider) || !safeId(scope.eventId)) {
        throw new Error("CORE3_RUNNABLE_TASK_EVENT_SCOPE_INVALID");
      }
      query += " AND p.provider=? AND p.message_id=?";
      bindings.push(scope.provider,scope.eventId);
    }
    query += " ORDER BY p.created_at ASC,t.task_order ASC LIMIT ?";
    bindings.push(limit);
    const rows = await db.prepare(query).bind(...bindings).all();
    const runnable = [];
    for (const row of rows.results || []) {
      if (!row.plan_json?.startsWith("enc:v1:") || !row.task_json?.startsWith("enc:v1:")) continue;
      const plan = await decryptInboundPayload(row.plan_json,encryptionSecret);
      const task = await decryptInboundPayload(row.task_json,encryptionSecret);
      if (!plan || !task || plan.provider!==row.provider || plan.eventId!==row.message_id ||
          await sealPlan(plan).then(value=>value.hash)!==row.plan_hash ||
          await actorKey(plan.actorId,identitySecret)!==row.actor_id ||
          task.taskId!==row.task_id || await sha256Hex(task)!==row.task_hash ||
          task.capability?.id!==row.capability_id || task.capability?.version!==row.capability_version ||
          !Array.isArray(task.dependsOn)) continue;
      let dependenciesComplete=true;
      for (const dependencyId of task.dependsOn) {
        const dependency=await db.prepare(`SELECT status FROM core_v3_plan_tasks
          WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? LIMIT 1`)
          .bind(row.provider,row.message_id,dependencyId,row.actor_id).first();
        if (dependency?.status!=="COMPLETED") { dependenciesComplete=false;break; }
      }
      if (!dependenciesComplete) continue;
      let approval=null;
      if (Number(row.requires_approval)===1) {
        approval=await db.prepare(`SELECT approval_id,status,task_hash,expires_at
          FROM core_v3_approvals WHERE actor_id=? AND provider=? AND message_id=?
            AND task_id=? ORDER BY created_at DESC,approval_id DESC LIMIT 1`)
          .bind(row.actor_id,row.provider,row.message_id,row.task_id).first();
        if (approval && approval.task_hash!==row.task_hash) continue;
        if (approval && Number(approval.expires_at)<=now()) {
          if (approval.status==="PENDING") {
            const timestamp=now();
            await db.prepare(`UPDATE core_v3_approvals SET status='EXPIRED',updated_at=?
              WHERE actor_id=? AND approval_id=? AND status='PENDING' AND expires_at<=?`)
              .bind(timestamp,row.actor_id,approval.approval_id,timestamp).run();
          }
          approval={...approval,status:"EXPIRED"};
        }
      }
      runnable.push({
        provider:row.provider,eventId:row.message_id,actorId:plan.actorId,
        taskId:row.task_id,task,taskHash:row.task_hash,
        capabilityId:row.capability_id,capabilityVersion:row.capability_version,
        requiresApproval:Number(row.requires_approval)===1,
        approvalId:approval?.approval_id || null,
        approvalStatus:approval?.status || "NONE",
        taskStatus:row.task_status
      });
    }
    return runnable;
  }

  async function listPreparedOperations(limit = 20, scope = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 25 || !isRecord(scope)) {
      throw new Error("CORE3_OPERATION_DISPATCH_LIMIT_INVALID");
    }
    let query = `SELECT o.provider,o.message_id,o.actor_id,o.task_id,o.operation_key,
        o.task_hash,o.approval_id,o.capability_id,o.capability_version,
        p.plan_hash,p.plan_json,t.task_json,t.status AS task_status,t.requires_approval
      FROM core_v3_operations o
      JOIN core_v3_plans p ON p.provider=o.provider AND p.message_id=o.message_id
      JOIN core_v3_plan_tasks t ON t.provider=o.provider AND t.message_id=o.message_id
        AND t.task_id=o.task_id AND t.actor_id=o.actor_id
      WHERE o.status='PREPARED' AND t.status='READY'`;
    const bindings=[];
    if (scope.actorId != null) {
      if (!safeId(scope.actorId)) throw new Error("CORE3_DISPATCH_ACTOR_INVALID");
      query += " AND o.actor_id=?";
      bindings.push(await actorKey(scope.actorId,identitySecret));
    }
    if (scope.provider != null || scope.eventId != null) {
      if (!PROVIDERS.has(scope.provider) || !safeId(scope.eventId)) throw new Error("CORE3_DISPATCH_EVENT_SCOPE_INVALID");
      query += " AND o.provider=? AND o.message_id=?";
      bindings.push(scope.provider,scope.eventId);
    }
    query += " ORDER BY o.created_at ASC LIMIT ?";
    bindings.push(limit);
    const rows = await db.prepare(query).bind(...bindings).all();
    const ready = [];
    for (const row of rows.results || []) {
      if (typeof row.plan_json !== "string" || !row.plan_json.startsWith("enc:v1:") ||
          typeof row.task_json !== "string" || !row.task_json.startsWith("enc:v1:")) continue;
      const plan = await decryptInboundPayload(row.plan_json,encryptionSecret);
      const task = await decryptInboundPayload(row.task_json,encryptionSecret);
      if (!plan || !task || plan.provider !== row.provider || plan.eventId !== row.message_id ||
          await sealPlan(plan).then(value => value.hash) !== row.plan_hash ||
          await actorKey(plan.actorId,identitySecret) !== row.actor_id ||
          task.taskId !== row.task_id || await sha256Hex(task) !== row.task_hash ||
          task.capability?.id !== row.capability_id || task.capability?.version !== row.capability_version) {
        continue;
      }
      ready.push({
        provider: row.provider, eventId: row.message_id, actorId: plan.actorId,
        taskId: row.task_id, operationKey: row.operation_key
      });
    }
    return ready;
  }

  async function promoteExpiredExecutionLeases(scope = {}) {
    if (!isRecord(scope) || !safeId(scope.actorId)) {
      throw new Error("CORE3_RECOVERY_ACTOR_SCOPE_REQUIRED");
    }
    if (scope.provider != null || scope.eventId != null) {
      if (!PROVIDERS.has(scope.provider) || !safeId(scope.eventId)) {
        throw new Error("CORE3_RECOVERY_EVENT_SCOPE_INVALID");
      }
    }
    const timestamp=now();
    const actorDigest=await actorKey(scope.actorId,identitySecret);
    const eventFilter=scope.provider != null ? " AND provider=? AND message_id=?" : "";
    const eventBindings=scope.provider != null ? [scope.provider,scope.eventId] : [];
    const results=await db.batch([
      db.prepare(`UPDATE core_v3_operations SET status='RECOVERY_REQUIRED',
        lease_token=NULL,lease_expires_at=NULL,last_error_code='EXECUTION_LEASE_EXPIRED',updated_at=?
        WHERE status='EXECUTING' AND lease_expires_at IS NOT NULL AND lease_expires_at<=?
          AND actor_id=?${eventFilter}`)
        .bind(timestamp,timestamp,actorDigest,...eventBindings),
      db.prepare(`UPDATE core_v3_plan_tasks SET status='RECOVERY_REQUIRED',updated_at=?
        WHERE status='EXECUTING' AND actor_id=? AND EXISTS (
          SELECT 1 FROM core_v3_operations o
          WHERE o.provider=core_v3_plan_tasks.provider AND o.message_id=core_v3_plan_tasks.message_id
            AND o.task_id=core_v3_plan_tasks.task_id AND o.actor_id=core_v3_plan_tasks.actor_id
            AND o.task_hash=core_v3_plan_tasks.task_hash AND o.status='RECOVERY_REQUIRED'
            AND o.last_error_code='EXECUTION_LEASE_EXPIRED'${scope.provider != null ? " AND o.provider=? AND o.message_id=?" : ""}
        )${eventFilter.replaceAll("provider","provider").replaceAll("message_id","message_id")}`)
        .bind(timestamp,actorDigest,...eventBindings,...(scope.provider != null ? eventBindings : [])),
      db.prepare(`UPDATE core_v3_plans SET status='RECOVERY_REQUIRED',updated_at=?
        WHERE status IN ('PLANNED','AWAITING_APPROVAL','READY','EXECUTING') AND actor_id=?
          AND EXISTS (
            SELECT 1 FROM core_v3_plan_tasks t
            WHERE t.provider=core_v3_plans.provider AND t.message_id=core_v3_plans.message_id
              AND t.actor_id=core_v3_plans.actor_id AND t.status='RECOVERY_REQUIRED'
          )${eventFilter}`).bind(timestamp,actorDigest,...eventBindings)
    ]);
    return {promoted:Number(results?.[0]?.meta?.changes||0)};
  }

  async function listRecoveryRequiredOperations(limit = 20, scope = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 25 || !isRecord(scope)) {
      throw new Error("CORE3_OPERATION_RECOVERY_LIMIT_INVALID");
    }
    let query=`SELECT o.provider,o.message_id,o.actor_id,o.task_id,o.operation_key,
        o.task_hash,o.capability_id,o.capability_version,p.plan_hash,p.plan_json,t.task_json
      FROM core_v3_operations o
      JOIN core_v3_plans p ON p.provider=o.provider AND p.message_id=o.message_id
      JOIN core_v3_plan_tasks t ON t.provider=o.provider AND t.message_id=o.message_id
        AND t.task_id=o.task_id AND t.actor_id=o.actor_id
      WHERE o.status='RECOVERY_REQUIRED'`;
    const bindings=[];
    if (scope.actorId!=null) {
      if (!safeId(scope.actorId)) throw new Error("CORE3_RECOVERY_ACTOR_INVALID");
      query+=" AND o.actor_id=?";
      bindings.push(await actorKey(scope.actorId,identitySecret));
    }
    if (scope.provider!=null || scope.eventId!=null) {
      if (!PROVIDERS.has(scope.provider) || !safeId(scope.eventId)) {
        throw new Error("CORE3_RECOVERY_EVENT_SCOPE_INVALID");
      }
      query+=" AND o.provider=? AND o.message_id=?";
      bindings.push(scope.provider,scope.eventId);
    }
    query+=" ORDER BY o.updated_at ASC LIMIT ?";
    bindings.push(limit);
    const rows = await db.prepare(query).bind(...bindings).all();
    const pending = [];
    for (const row of rows.results || []) {
      if (typeof row.plan_json !== "string" || !row.plan_json.startsWith("enc:v1:") ||
          typeof row.task_json !== "string" || !row.task_json.startsWith("enc:v1:")) continue;
      const plan = await decryptInboundPayload(row.plan_json,encryptionSecret);
      const task = await decryptInboundPayload(row.task_json,encryptionSecret);
      if (!plan || !task || plan.provider !== row.provider || plan.eventId !== row.message_id ||
          await sealPlan(plan).then(value => value.hash) !== row.plan_hash ||
          await actorKey(plan.actorId,identitySecret) !== row.actor_id ||
          task.taskId !== row.task_id || await sha256Hex(task) !== row.task_hash ||
          task.capability?.id !== row.capability_id || task.capability?.version !== row.capability_version) continue;
      pending.push({
        provider:row.provider,eventId:row.message_id,actorId:plan.actorId,
        taskId:row.task_id,operationKey:row.operation_key
      });
    }
    return pending;
  }

  async function reconcileCompletedOperation({ provider,eventId,actorId,operationKey,result,providerReference=null }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        !/^[a-f0-9]{64}$/.test(String(operationKey || "")) || !isRecord(result)) {
      throw new Error("CORE3_RECONCILED_COMPLETION_INVALID");
    }
    if (providerReference != null && (typeof providerReference !== "string" || providerReference.length > 256)) {
      throw new Error("CORE3_PROVIDER_REFERENCE_INVALID");
    }
    const actorDigest = await actorKey(actorId,identitySecret);
    const operation = await db.prepare(`SELECT task_id,task_hash FROM core_v3_operations
      WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=? AND status='RECOVERY_REQUIRED' LIMIT 1`)
      .bind(operationKey,provider,eventId,actorDigest).first();
    if (!operation) throw new Error("CORE3_RECOVERY_OPERATION_NOT_FOUND");
    const encryptedResult = await encryptInboundPayload(result,encryptionSecret);
    if (!encryptedResult) throw new Error("CORE3_RECOVERY_RESULT_ENCRYPTION_FAILED");
    const timestamp = now();
    const updated = await db.prepare(`UPDATE core_v3_operations SET status='COMPLETED',
      result_json=?,provider_reference=?,last_error_code=NULL,completed_at=?,updated_at=?
      WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=? AND status='RECOVERY_REQUIRED'`)
      .bind(encryptedResult,providerReference,timestamp,timestamp,operationKey,provider,eventId,actorDigest).run();
    if (Number(updated?.meta?.changes || 0) !== 1) throw new Error("CORE3_RECOVERY_COMPLETION_CONFLICT");
    const taskUpdated = await db.prepare(`UPDATE core_v3_plan_tasks SET status='COMPLETED',updated_at=?
      WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? AND task_hash=? AND status='RECOVERY_REQUIRED'`)
      .bind(timestamp,provider,eventId,operation.task_id,actorDigest,operation.task_hash).run();
    if (Number(taskUpdated?.meta?.changes || 0) !== 1) {
      await db.prepare(`UPDATE core_v3_plans SET status='RECOVERY_REQUIRED',updated_at=?
        WHERE provider=? AND message_id=? AND actor_id=?`).bind(timestamp,provider,eventId,actorDigest).run();
      return { status:"COMPLETED",taskState:"RECOVERY_REQUIRED" };
    }
    const remaining = await db.prepare(`SELECT COUNT(*) AS count FROM core_v3_plan_tasks
      WHERE provider=? AND message_id=? AND actor_id=? AND status<>'COMPLETED'`)
      .bind(provider,eventId,actorDigest).first();
    await db.prepare(`UPDATE core_v3_plans SET status=?,updated_at=?
      WHERE provider=? AND message_id=? AND actor_id=?`)
      .bind(Number(remaining?.count || 0)===0 ? "COMPLETED" : "EXECUTING",
        timestamp,provider,eventId,actorDigest).run();
    return { status:"COMPLETED",taskState:"COMPLETED" };
  }

  async function requeueOperationAfterConfirmedNoEffect({ provider,eventId,actorId,operationKey }) {
    if (!PROVIDERS.has(provider) || !safeId(eventId) || !safeId(actorId) ||
        !/^[a-f0-9]{64}$/.test(String(operationKey || ""))) {
      throw new Error("CORE3_REQUEUE_IDENTITY_INVALID");
    }
    const actorDigest = await actorKey(actorId,identitySecret);
    const operation = await db.prepare(`SELECT task_id,task_hash,approval_id FROM core_v3_operations
      WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=? AND status='RECOVERY_REQUIRED' LIMIT 1`)
      .bind(operationKey,provider,eventId,actorDigest).first();
    if (!operation) throw new Error("CORE3_RECOVERY_OPERATION_NOT_FOUND");
    const task = await db.prepare(`SELECT requires_approval FROM core_v3_plan_tasks
      WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? AND task_hash=? AND status='RECOVERY_REQUIRED' LIMIT 1`)
      .bind(provider,eventId,operation.task_id,actorDigest,operation.task_hash).first();
    if (!task) throw new Error("CORE3_RECOVERY_TASK_NOT_FOUND");
    // Any execution attempt consumes its approval. Even after a confirmed
    // no-effect result, consequential work must receive a fresh approval.
    const approvalValid = Number(task.requires_approval) === 0;
    const nextTaskStatus = approvalValid ? "READY" : "AWAITING_APPROVAL";
    const timestamp = now();
    const updated = await db.prepare(`UPDATE core_v3_operations SET status='PREPARED',
      approval_id=?,lease_token=NULL,lease_expires_at=NULL,result_json=NULL,
      last_error_code='RECONCILED_NOT_EXECUTED',updated_at=?
      WHERE operation_key=? AND provider=? AND message_id=? AND actor_id=? AND status='RECOVERY_REQUIRED'`)
      .bind(approvalValid ? operation.approval_id : null,timestamp,operationKey,provider,eventId,actorDigest).run();
    if (Number(updated?.meta?.changes || 0) !== 1) throw new Error("CORE3_REQUEUE_CONFLICT");
    await db.prepare(`UPDATE core_v3_plan_tasks SET status=?,updated_at=?
      WHERE provider=? AND message_id=? AND task_id=? AND actor_id=? AND task_hash=? AND status='RECOVERY_REQUIRED'`)
      .bind(nextTaskStatus,timestamp,provider,eventId,operation.task_id,actorDigest,operation.task_hash).run();
    await db.prepare(`UPDATE core_v3_plans SET status=CASE
        WHEN EXISTS (SELECT 1 FROM core_v3_plan_tasks t
          WHERE t.provider=core_v3_plans.provider AND t.message_id=core_v3_plans.message_id
            AND t.actor_id=core_v3_plans.actor_id AND t.status='EXECUTING')
          THEN 'EXECUTING'
        WHEN ?='READY' THEN 'PLANNED' ELSE 'AWAITING_APPROVAL' END,updated_at=?
      WHERE provider=? AND message_id=? AND actor_id=? AND status='RECOVERY_REQUIRED'`)
      .bind(nextTaskStatus,timestamp,provider,eventId,actorDigest).run();
    return { status:"PREPARED",taskStatus:nextTaskStatus };
  }

  async function recordClarification(event, outcome) {
    await assertOwned(event);
    const status = String(outcome?.code || "");
    const mapped = status === "HELP" ? "HELP"
      : status === "JOURNEY_ANSWER_REQUIRES_VERSIONED_ADVANCE" ? "JOURNEY_ADVANCE_PENDING"
      : "NEEDS_CLARIFICATION";
    if (!OUTCOME_STATUS.has(mapped)) throw new Error("CORE3_INVALID_OUTCOME_STATUS");
    const timestamp = now();
    const actorDigest = await actorKey(event.actorId,identitySecret);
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

  return Object.freeze({ assertOwned, loadPlan, savePlan, createApproval, consumeApproval, consumeApprovalFromButton, revokeApproval, markTaskReady, createOperation, claimOperation, completeOperation, markOperationUncertain, loadOperation, loadOperationForTask, listPreparedOperations, promoteExpiredExecutionLeases, listRecoveryRequiredOperations, reconcileCompletedOperation, requeueOperationAfterConfirmedNoEffect, recordClarification });
}
