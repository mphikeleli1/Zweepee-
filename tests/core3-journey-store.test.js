import test from "node:test";
import assert from "node:assert/strict";
import { createCore3D1JourneyStore } from "../src/core3/d1JourneyStore.js";

function fakeDb() {
  const rows = new Map();
  const db = {
    rows,
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes("FROM core_v3_journeys") && sql.includes("status='ACTIVE'")) {
            return [...rows.values()].find(row => row.actor_id === values[0] && row.status === "ACTIVE") || null;
          }
          if (sql.includes("FROM core_v3_journeys") && sql.includes("journey_id=?")) {
            return rows.get(values[0] + ":" + values[1]) || null;
          }
          throw new Error("UNEXPECTED_FIRST_SQL:" + sql);
        },
        async run() {
          if (sql.includes("INSERT OR IGNORE INTO core_v3_journeys")) {
            const [actor_id,journey_id,task_id,status,version,question_id,journey_json,created_at,updated_at] = values;
            const key = actor_id + ":" + journey_id;
            if (rows.has(key) || (status === "ACTIVE" && [...rows.values()].some(row => row.actor_id === actor_id && row.status === "ACTIVE"))) {
              return { meta: { changes: 0 } };
            }
            rows.set(key,{actor_id,journey_id,task_id,status,version,question_id,journey_json,created_at,updated_at});
            return { meta: { changes: 1 } };
          }
          if (sql.includes("UPDATE core_v3_journeys") && sql.includes("question_id=?")) {
            const [status,version,question_id,journey_json,updated_at,actor_id,journey_id,expectedVersion,expectedQuestion] = values;
            const row = rows.get(actor_id + ":" + journey_id);
            if (!row || row.status !== "ACTIVE" || row.version !== expectedVersion || row.question_id !== expectedQuestion) {
              return { meta: { changes: 0 } };
            }
            Object.assign(row,{status,version,question_id,journey_json,updated_at});
            return { meta: { changes: 1 } };
          }
          if (sql.includes("UPDATE core_v3_journeys") && sql.includes("SET status='ACTIVE'")) {
            const [version,journey_json,updated_at,actor_id,journey_id,expectedVersion] = values;
            const row = rows.get(actor_id + ":" + journey_id);
            if (!row || row.status !== "PARKED" || row.version !== expectedVersion ||
                [...rows.values()].some(other => other.actor_id === actor_id && other.status === "ACTIVE")) {
              return { meta: { changes: 0 } };
            }
            Object.assign(row,{status:"ACTIVE",version,journey_json,updated_at});
            return { meta: { changes: 1 } };
          }
          if (sql.includes("UPDATE core_v3_journeys")) {
            const [status,version,journey_json,updated_at,actor_id,journey_id,expectedVersion] = values;
            const row = rows.get(actor_id + ":" + journey_id);
            if (!row || row.status !== "ACTIVE" || row.version !== expectedVersion) return { meta: { changes: 0 } };
            Object.assign(row,{status,version,journey_json,updated_at});
            return { meta: { changes: 1 } };
          }
          throw new Error("UNEXPECTED_RUN_SQL:" + sql);
        },
        async all() {
          if (sql.includes("FROM core_v3_journeys") && sql.includes("ORDER BY updated_at DESC LIMIT ?")) {
            return { results: [...rows.values()].filter(row => row.actor_id === values[0])
              .sort((a,b) => b.updated_at-a.updated_at).slice(0,values[1]) };
          }
          return { results: [] };
        }
      };
    },
    async batch() { return []; }
  };
  return db;
}

const secret = "core3-test-encryption-secret-32-characters";
function journey(actorId = "actor-1") {
  return {
    schemaVersion: 3, actorId, journeyId: "journey-1", taskId: "task-1",
    status: "ACTIVE", version: 1,
    question: { id: "q-1", prompt: "How many?", answerSchema: { type: "number", integer: true, minimum: 1, maximum: 10 } },
    answers: {}, createdAt: 100, updatedAt: 100
  };
}

test("Core 3 journey records are encrypted and load as a versioned question", async () => {
  const db = fakeDb();
  const store = createCore3D1JourneyStore(db,{encryptionSecret:secret,identitySecret:secret,now:()=>200});
  assert.equal(await store.create(journey()),true);
  const row = [...db.rows.values()][0];
  assert.match(row.journey_json,/^enc:v1:/);
  assert.equal(row.journey_json.includes("actor-1"),false);
  const loaded = await store.load("actor-1");
  assert.equal(loaded.journeyId,"journey-1");
  assert.equal(loaded.questionId,"q-1");
  assert.equal(loaded.stateVersion,1);
  assert.equal(loaded.answerSchema.validate(4),true);
  assert.equal(loaded.answerSchema.validate(11),false);
  assert.equal(loaded.answerSchema.validate("4"),false);
});

test("Core 3 advances only the exact active question and increments its version", async () => {
  const db = fakeDb();
  const store = createCore3D1JourneyStore(db,{encryptionSecret:secret,identitySecret:secret,now:()=>300});
  await store.create(journey());
  const result = await store.advance({
    actorId:"actor-1",journeyId:"journey-1",questionId:"q-1",expectedVersion:1,answer:4,
    nextQuestion:{id:"q-2",prompt:"Anything else?",answerSchema:{type:"boolean"}}
  });
  assert.deepEqual(result,{status:"ACTIVE",version:2,questionId:"q-2"});
  const record = await store.get("actor-1","journey-1");
  assert.equal(record.answers["q-1"],4);
  assert.equal(record.question.id,"q-2");
});

test("Core 3 rejects stale, wrong-question and invalid-schema journey answers", async () => {
  const db = fakeDb();
  const store = createCore3D1JourneyStore(db,{encryptionSecret:secret,identitySecret:secret,now:()=>400});
  await store.create(journey());
  await assert.rejects(() => store.advance({
    actorId:"actor-1",journeyId:"journey-1",questionId:"q-old",expectedVersion:1,answer:4,
    nextQuestion:{id:"q-2",prompt:"Next",answerSchema:{type:"boolean"}}
  }),/VERSION_OR_QUESTION_CONFLICT/);
  await assert.rejects(() => store.advance({
    actorId:"actor-1",journeyId:"journey-1",questionId:"q-1",expectedVersion:1,answer:99,
    nextQuestion:{id:"q-2",prompt:"Next",answerSchema:{type:"boolean"}}
  }),/ANSWER_SCHEMA_REJECTED/);
  assert.equal((await store.load("actor-1")).stateVersion,1);
});

test("Core 3 prevents a second active journey for the same actor", async () => {
  const db = fakeDb();
  const store = createCore3D1JourneyStore(db,{encryptionSecret:secret,identitySecret:secret});
  assert.equal(await store.create(journey()),true);
  assert.equal(await store.create({...journey(),"journeyId":"journey-2"}),false);
});

test("Core 3 parks and resumes a journey only with the exact current version", async () => {
  const db = fakeDb();
  const store = createCore3D1JourneyStore(db,{encryptionSecret:secret,identitySecret:secret,now:()=>500});
  await store.create(journey());
  const parked = await store.setStatus({actorId:"actor-1",journeyId:"journey-1",expectedVersion:1,status:"PARKED"});
  assert.deepEqual(parked,{status:"PARKED",version:2});
  const resumed = await store.resume({actorId:"actor-1",journeyId:"journey-1",expectedVersion:2});
  assert.deepEqual(resumed,{status:"ACTIVE",version:3,questionId:"q-1"});
  await assert.rejects(() => store.resume({actorId:"actor-1",journeyId:"journey-1",expectedVersion:2}),/RESUME_VERSION_CONFLICT/);
});
test("Core 3 journey advancement replays the same inbound event without advancing twice", async () => {
  const db = fakeDb();
  const store = createCore3D1JourneyStore(db,{encryptionSecret:secret,identitySecret:secret,now:()=>600});
  await store.create(journey());
  const input = {
    actorId:"actor-1",journeyId:"journey-1",questionId:"q-1",expectedVersion:1,
    answer:4,inboundEventId:"inbound-answer-1",
    nextQuestion:{id:"q-2",prompt:"Anything else?",answerSchema:{type:"boolean"}}
  };
  const first = await store.advance(input);
  const replay = await store.advance(input);
  assert.deepEqual(first,{status:"ACTIVE",version:2,questionId:"q-2"});
  assert.deepEqual(replay,{status:"ACTIVE",version:2,questionId:"q-2",response:null,replay:true});
  const record = await store.get("actor-1","journey-1");
  assert.equal(record.version,2);
  assert.equal(record.answers["q-1"],4);
});


test("Core 3 persists deterministic adapter state in the same version-fenced journey advance", async () => {
  const db = fakeDb();
  const store = createCore3D1JourneyStore(db,{encryptionSecret:secret,identitySecret:secret,now:()=>650});
  await store.create(journey());
  const nextData = { adapter:"employment-onboarding-v1", onboardingState:{ step:"AWAITING_INTENT", data:{ name:"Busani" } } };
  await store.advance({
    actorId:"actor-1",journeyId:"journey-1",questionId:"q-1",expectedVersion:1,answer:4,
    inboundEventId:"inbound-state-1",nextData,
    nextQuestion:{id:"q-2",prompt:"What role are you seeking?",answerSchema:{type:"string",maxLength:120}}
  });
  const record = await store.get("actor-1","journey-1");
  assert.deepEqual(record.data,nextData);
  assert.equal(record.version,2);
});

test("Core 3 rejects reuse of an inbound event ID with a different answer", async () => {
  const db = fakeDb();
  const store = createCore3D1JourneyStore(db,{encryptionSecret:secret,identitySecret:secret,now:()=>700});
  await store.create(journey());
  const input = {
    actorId:"actor-1",journeyId:"journey-1",questionId:"q-1",expectedVersion:1,
    answer:4,inboundEventId:"inbound-answer-2",
    nextQuestion:{id:"q-2",prompt:"Anything else?",answerSchema:{type:"boolean"}}
  };
  await store.advance(input);
  await assert.rejects(() => store.advance({...input,answer:5}),/EVENT_IDEMPOTENCY_CONFLICT/);
  assert.equal((await store.get("actor-1","journey-1")).version,2);
});


test("Core 3 can recover the exact response for an already-advanced inbound event", async () => {
  const db = fakeDb();
  const store = createCore3D1JourneyStore(db,{encryptionSecret:secret,identitySecret:secret,now:()=>800});
  await store.create(journey());
  await store.advance({
    actorId:"actor-1",journeyId:"journey-1",questionId:"q-1",expectedVersion:1,answer:4,
    inboundEventId:"inbound-reply-recovery",
    response:"Where are you based?",
    nextQuestion:{id:"q-2",prompt:"Where are you based?",answerSchema:{type:"string",maxLength:120}}
  });
  const recovered = await store.findAdvance("actor-1","inbound-reply-recovery");
  assert.deepEqual(recovered,{
    status:"JOURNEY_ADVANCED",journeyId:"journey-1",version:2,
    questionId:"q-2",response:"Where are you based?",replay:true
  });
  assert.equal(await store.findAdvance("actor-1","not-the-event"),null);
});
