import test from 'node:test';
import assert from 'node:assert/strict';
import { runProjectReminderReconciliationPage } from '../src/core/projects/projectReminderScheduler.js';

function fakeDb(ids = [], initialCursor = null) {
  const state = { ids, cursor: initialCursor, updatedAt: 0, reads: 0 };
  const db = {
    state,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              state.reads += 1;
              if (/SELECT last_project_id/.test(sql)) return { last_project_id: state.cursor };
              return null;
            },
            async all() {
              state.reads += 1;
              if (/FROM core_v2_projects/.test(sql)) {
                const [cursor, , limit] = values;
                return { results: state.ids.filter((id) => cursor === null || id > cursor)
                  .slice(0, limit).map((project_id) => ({ project_id })) };
              }
              return { results: [] };
            },
            async run() {
              if (/SET last_project_id=NULL/.test(sql)) {
                if (state.cursor !== values[1]) return { meta: { changes: 0 } };
                state.cursor = null; state.updatedAt = values[0];
                return { meta: { changes: 1 } };
              }
              if (/SET last_project_id=\?/.test(sql)) {
                if (state.cursor !== values[2]) return { meta: { changes: 0 } };
                state.cursor = values[0]; state.updatedAt = values[1];
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            }
          };
        }
      };
    },
    async batch() { return []; }
  };
  return db;
}

test('scheduler processes a bounded page and advances its durable cursor', async () => {
  const db = fakeDb(['project-a', 'project-b', 'project-c']);
  const seen = [];
  const service = {
    async reconcileProjectReminders({ projectId }) {
      seen.push(projectId);
      return { ok: true, planned: 2 };
    }
  };
  const result = await runProjectReminderReconciliationPage({
    db, service, systemActorId: 'system-actor', now: 100, pageSize: 2
  });
  assert.deepEqual(seen, ['project-a', 'project-b']);
  assert.equal(result.ok, true);
  assert.equal(result.processed, 2);
  assert.equal(result.planned, 4);
  assert.equal(result.cycleComplete, false);
  assert.equal(db.state.cursor, 'project-b');
});

test('scheduler resumes after the cursor and resets after a completed cycle', async () => {
  const db = fakeDb(['project-a', 'project-b', 'project-c'], 'project-b');
  const seen = [];
  const service = { async reconcileProjectReminders({ projectId }) {
    seen.push(projectId); return { ok: true, planned: 1 };
  } };
  const page = await runProjectReminderReconciliationPage({
    db, service, systemActorId: 'system-actor', now: 200, pageSize: 2
  });
  assert.deepEqual(seen, ['project-c']);
  assert.equal(page.cycleComplete, true);
  assert.equal(db.state.cursor, 'project-c');
  const reset = await runProjectReminderReconciliationPage({
    db, service, systemActorId: 'system-actor', now: 300, pageSize: 2
  });
  assert.equal(reset.cycleComplete, true);
  assert.equal(db.state.cursor, null);
});

test('scheduler does not advance the cursor after a project reconciliation failure', async () => {
  const db = fakeDb(['project-a', 'project-b']);
  let calls = 0;
  const service = { async reconcileProjectReminders() {
    calls += 1;
    return calls === 1 ? { ok: true, planned: 1 } : { ok: false, code: 'D1_UNAVAILABLE' };
  } };
  const result = await runProjectReminderReconciliationPage({
    db, service, systemActorId: 'system-actor', now: 400, pageSize: 2
  });
  assert.equal(result.ok, false);
  assert.equal(result.failedProjectId, 'project-b');
  assert.equal(result.processed, 1);
  assert.equal(db.state.cursor, null);
});

test('scheduler rejects invalid system identity and page limits before database reads', async () => {
  const db = fakeDb(['project-a']);
  const result = await runProjectReminderReconciliationPage({
    db, service: { reconcileProjectReminders: async () => ({ ok: true }) },
    systemActorId: '', now: 100, pageSize: 1000
  });
  assert.equal(result.code, 'PROJECT_REMINDER_SCHEDULER_INPUT_INVALID');
  assert.equal(db.state.reads, 0);
});
