import { encryptInboundPayload, decryptInboundPayload } from "../whatsapp/inboundPayloadCrypto.js";

const STATUSES = new Set(["ACTIVE","PARKED","COMPLETED","CANCELLED"]);
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const safeId = value => typeof value === "string" && value.trim().length > 0 && value.length <= 256;

async function actorKey(actorId, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(actorId)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

function validQuestion(question) {
  return isRecord(question) && safeId(question.id) &&
    typeof question.prompt === "string" && question.prompt.trim().length > 0 &&
    question.prompt.length <= 2000 && isRecord(question.answerSchema);
}

function validateAnswer(schema, value) {
  if (!isRecord(schema)) return false;
  if (Array.isArray(schema.enum)) return schema.enum.some(item =>
    typeof item === typeof value && JSON.stringify(item) === JSON.stringify(value));
  switch (schema.type) {
    case "string":
      return typeof value === "string" &&
        value.length >= (Number.isInteger(schema.minLength) ? schema.minLength : 0) &&
        value.length <= (Number.isInteger(schema.maxLength) ? schema.maxLength : 12000);
    case "number":
      return typeof value === "number" && Number.isFinite(value) &&
        (schema.integer !== true || Number.isInteger(value)) &&
        (typeof schema.minimum !== "number" || value >= schema.minimum) &&
        (typeof schema.maximum !== "number" || value <= schema.maximum);
    case "boolean":
      return typeof value === "boolean";
    default:
      return false;
  }
}

function validateRecord(record) {
  if (!isRecord(record) || record.schemaVersion !== 3 ||
      !safeId(record.actorId) || !safeId(record.journeyId) || !safeId(record.taskId) ||
      !STATUSES.has(record.status) || !Number.isSafeInteger(record.version) || record.version < 1 ||
      !Number.isSafeInteger(record.createdAt) || !Number.isSafeInteger(record.updatedAt)) {
    throw new Error("CORE3_JOURNEY_RECORD_INVALID");
  }
  if (record.status === "ACTIVE" && !validQuestion(record.question)) {
    throw new Error("CORE3_ACTIVE_JOURNEY_QUESTION_INVALID");
  }
  if (record.status !== "ACTIVE" && record.question != null && !validQuestion(record.question)) {
    throw new Error("CORE3_JOURNEY_QUESTION_INVALID");
  }
  if (record.answers != null && !isRecord(record.answers)) throw new Error("CORE3_JOURNEY_ANSWERS_INVALID");
  if (record.lastAdvance != null && (!isRecord(record.lastAdvance) ||
      !safeId(record.lastAdvance.inboundEventId) || !/^[a-f0-9]{64}$/.test(record.lastAdvance.answerHash) ||
      !Number.isSafeInteger(record.lastAdvance.version) || record.lastAdvance.version < 2 ||
      (record.lastAdvance.response != null && (typeof record.lastAdvance.response !== "string" || record.lastAdvance.response.length > 2000)))) {
    throw new Error("CORE3_JOURNEY_LAST_ADVANCE_INVALID");
  }
}

export function createCore3D1JourneyStore(db, { encryptionSecret, identitySecret, now = () => Date.now() } = {}) {
  if (!db?.prepare || typeof db.batch !== "function") throw new Error("CORE3_JOURNEY_D1_UNAVAILABLE");
  if (typeof encryptionSecret !== "string" || encryptionSecret.length < 32) {
    throw new Error("CORE3_JOURNEY_ENCRYPTION_KEY_REQUIRED");
  }
  if (typeof identitySecret !== "string" || identitySecret.length < 32) {
    throw new Error("CORE3_IDENTITY_HMAC_KEY_REQUIRED");
  }

  async function decodeRow(row, actorId) {
    if (!row) return null;
    const digest = await actorKey(actorId,identitySecret);
    if (row.actor_id !== digest || typeof row.journey_json !== "string" ||
        !row.journey_json.startsWith("enc:v1:")) throw new Error("CORE3_JOURNEY_ROW_INVALID");
    const record = await decryptInboundPayload(row.journey_json, encryptionSecret);
    if (!record) throw new Error("CORE3_JOURNEY_DECRYPTION_FAILED");
    validateRecord(record);
    if (record.actorId !== actorId || record.journeyId !== row.journey_id ||
        record.taskId !== row.task_id || record.status !== row.status ||
        record.version !== Number(row.version) ||
        (record.question?.id ?? null) !== (row.question_id ?? null)) {
      throw new Error("CORE3_JOURNEY_ROW_CONTENT_MISMATCH");
    }
    return record;
  }

  async function load(actorId) {
    if (!safeId(actorId)) throw new Error("CORE3_JOURNEY_ACTOR_REQUIRED");
    const digest = await actorKey(actorId,identitySecret);
    const row = await db.prepare(`SELECT actor_id,journey_id,task_id,status,version,question_id,journey_json
      FROM core_v3_journeys WHERE actor_id=? AND status='ACTIVE'
      ORDER BY updated_at DESC LIMIT 1`).bind(digest).first();
    const record = await decodeRow(row, actorId);
    if (!record) return null;
    return Object.freeze({
      journeyId: record.journeyId,
      taskId: record.taskId,
      questionId: record.question.id,
      stateVersion: record.version,
      question: record.question.prompt,
      answerContract: record.question.answerSchema,
      answerSchema: Object.freeze({ validate: value => validateAnswer(record.question.answerSchema, value) })
    });
  }

  async function get(actorId, journeyId) {
    if (!safeId(actorId) || !safeId(journeyId)) throw new Error("CORE3_JOURNEY_LOOKUP_INVALID");
    const digest = await actorKey(actorId,identitySecret);
    const row = await db.prepare(`SELECT actor_id,journey_id,task_id,status,version,question_id,journey_json
      FROM core_v3_journeys WHERE actor_id=? AND journey_id=? LIMIT 1`)
      .bind(digest,journeyId).first();
    return decodeRow(row, actorId);
  }

  async function create(record) {
    validateRecord(record);
    if (record.version !== 1 || !["ACTIVE","PARKED"].includes(record.status)) {
      throw new Error("CORE3_JOURNEY_INITIAL_STATE_INVALID");
    }
    const digest = await actorKey(record.actorId,identitySecret);
    const encrypted = await encryptInboundPayload(record, encryptionSecret);
    if (typeof encrypted !== "string" || !encrypted.startsWith("enc:v1:")) {
      throw new Error("CORE3_JOURNEY_ENCRYPTION_FAILED");
    }
    const result = await db.prepare(`INSERT OR IGNORE INTO core_v3_journeys
      (actor_id,journey_id,task_id,status,version,question_id,journey_json,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)`)
      .bind(digest,record.journeyId,record.taskId,record.status,record.version,
        record.question?.id ?? null,encrypted,record.createdAt,record.updatedAt).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async function advance({ actorId, journeyId, questionId, expectedVersion, answer, nextQuestion = null, nextData = undefined, complete = false, inboundEventId = null, response = null }) {
    if (!safeId(actorId) || !safeId(journeyId) || !safeId(questionId) ||
        (inboundEventId != null && !safeId(inboundEventId)) ||
        (response != null && (typeof response !== "string" || response.length > 2000)) ||
        !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
        (complete !== true && complete !== false) ||
        (nextData !== undefined && !isRecord(nextData)) ||
        (complete && nextQuestion != null) || (!complete && !validQuestion(nextQuestion))) {
      throw new Error("CORE3_JOURNEY_ADVANCE_INPUT_INVALID");
    }
    const current = await get(actorId, journeyId);
    if (!current) throw new Error("CORE3_JOURNEY_VERSION_OR_QUESTION_CONFLICT");
    const answerHash = await (async () => {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(answer)));
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    })();
    if (inboundEventId != null && current.lastAdvance?.inboundEventId === inboundEventId) {
      if (current.lastAdvance.answerHash !== answerHash) throw new Error("CORE3_JOURNEY_EVENT_IDEMPOTENCY_CONFLICT");
      return { status: current.status, version: current.version, questionId: current.question?.id ?? null,
        response: current.lastAdvance.response ?? null, replay: true };
    }
    if (current.status !== "ACTIVE" || current.version !== expectedVersion ||
        current.question?.id !== questionId) throw new Error("CORE3_JOURNEY_VERSION_OR_QUESTION_CONFLICT");
    if (!validateAnswer(current.question.answerSchema, answer)) {
      throw new Error("CORE3_JOURNEY_ANSWER_SCHEMA_REJECTED");
    }
    const timestamp = now();
    const next = {
      ...current,
      status: complete ? "COMPLETED" : "ACTIVE",
      version: expectedVersion + 1,
      question: complete ? null : nextQuestion,
      answers: { ...(current.answers || {}), [questionId]: answer },
      ...(nextData !== undefined ? { data: nextData } : {}),
      ...(inboundEventId != null ? { lastAdvance: { inboundEventId, answerHash, version: expectedVersion + 1, response } } : {}),
      updatedAt: timestamp
    };
    validateRecord(next);
    const digest = await actorKey(actorId,identitySecret);
    const encrypted = await encryptInboundPayload(next, encryptionSecret);
    if (typeof encrypted !== "string" || !encrypted.startsWith("enc:v1:")) {
      throw new Error("CORE3_JOURNEY_ENCRYPTION_FAILED");
    }
    const result = await db.prepare(`UPDATE core_v3_journeys
      SET status=?,version=?,question_id=?,journey_json=?,updated_at=?
      WHERE actor_id=? AND journey_id=? AND status='ACTIVE' AND version=? AND question_id=?`)
      .bind(next.status,next.version,next.question?.id ?? null,encrypted,timestamp,
        digest,journeyId,expectedVersion,questionId).run();
    if (Number(result?.meta?.changes || 0) !== 1) throw new Error("CORE3_JOURNEY_CONCURRENT_ADVANCE");
    return { status: next.status, version: next.version, questionId: next.question?.id ?? null };
  }

  async function findAdvance(actorId, inboundEventId) {
    if (!safeId(actorId) || !safeId(inboundEventId)) throw new Error("CORE3_JOURNEY_REPLAY_LOOKUP_INVALID");
    const digest = await actorKey(actorId,identitySecret);
    const result = await db.prepare(`SELECT actor_id,journey_id,task_id,status,version,question_id,journey_json
      FROM core_v3_journeys WHERE actor_id=? ORDER BY updated_at DESC LIMIT 50`)
      .bind(digest).all();
    const rows = Array.isArray(result?.results) ? result.results : [];
    for (const row of rows) {
      const record = await decodeRow(row,actorId);
      if (record?.lastAdvance?.inboundEventId === inboundEventId) {
        return {
          status: record.status === "COMPLETED" ? "JOURNEY_COMPLETED" : "JOURNEY_ADVANCED",
          journeyId: record.journeyId, version: record.version,
          questionId: record.question?.id ?? null,
          response: record.lastAdvance.response ?? null, replay: true
        };
      }
    }
    return null;
  }

  async function setStatus({ actorId, journeyId, expectedVersion, status }) {
    if (!safeId(actorId) || !safeId(journeyId) || !Number.isSafeInteger(expectedVersion) ||
        !["PARKED","CANCELLED"].includes(status)) throw new Error("CORE3_JOURNEY_STATUS_CHANGE_INVALID");
    const current = await get(actorId, journeyId);
    if (!current || current.status !== "ACTIVE" || current.version !== expectedVersion) {
      throw new Error("CORE3_JOURNEY_VERSION_CONFLICT");
    }
    const next = { ...current, status, version: expectedVersion + 1, updatedAt: now() };
    const digest = await actorKey(actorId,identitySecret);
    const encrypted = await encryptInboundPayload(next, encryptionSecret);
    if (!encrypted) throw new Error("CORE3_JOURNEY_ENCRYPTION_FAILED");
    const result = await db.prepare(`UPDATE core_v3_journeys
      SET status=?,version=?,journey_json=?,updated_at=?
      WHERE actor_id=? AND journey_id=? AND status='ACTIVE' AND version=?`)
      .bind(status,next.version,encrypted,next.updatedAt,digest,journeyId,expectedVersion).run();
    if (Number(result?.meta?.changes || 0) !== 1) throw new Error("CORE3_JOURNEY_CONCURRENT_STATUS_CHANGE");
    return { status, version: next.version };
  }

  async function resume({ actorId, journeyId, expectedVersion }) {
    if (!safeId(actorId) || !safeId(journeyId) || !Number.isSafeInteger(expectedVersion)) {
      throw new Error("CORE3_JOURNEY_RESUME_INPUT_INVALID");
    }
    const current = await get(actorId,journeyId);
    if (!current || current.status !== "PARKED" || current.version !== expectedVersion) {
      throw new Error("CORE3_JOURNEY_RESUME_VERSION_CONFLICT");
    }
    if (!validQuestion(current.question)) throw new Error("CORE3_PARKED_JOURNEY_QUESTION_INVALID");
    const next = { ...current,status:"ACTIVE",version:expectedVersion+1,updatedAt:now() };
    const digest = await actorKey(actorId,identitySecret);
    const encrypted = await encryptInboundPayload(next,encryptionSecret);
    if (!encrypted) throw new Error("CORE3_JOURNEY_ENCRYPTION_FAILED");
    const result = await db.prepare(`UPDATE core_v3_journeys
      SET status='ACTIVE',version=?,journey_json=?,updated_at=?
      WHERE actor_id=? AND journey_id=? AND status='PARKED' AND version=?`)
      .bind(next.version,encrypted,next.updatedAt,digest,journeyId,expectedVersion).run();
    if (Number(result?.meta?.changes || 0) !== 1) throw new Error("CORE3_JOURNEY_CONCURRENT_RESUME");
    return { status:"ACTIVE",version:next.version,questionId:next.question.id };
  }

  return Object.freeze({ create, load, get, advance, findAdvance, setStatus, resume });
}
