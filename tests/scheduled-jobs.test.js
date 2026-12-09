import test from 'node:test';
import assert from 'node:assert/strict';
import { runScheduledTask } from '../src/lib/scheduledJobs.js';

function fakeDb() {
  const writes = [];
  return {
    writes,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() { writes.push({ sql, values }); return { success: true }; }
          };
        }
      };
    }
  };
}

test('scheduled task records durable success and returns its result', async () => {
  const db = fakeDb();
  const result = await runScheduledTask({
    db, runId: 'cron-1', taskName: 'feed', scheduledAt: 100,
    work: async () => ({ imported: 3 })
  });
  assert.deepEqual(result, { success: true, result: { imported: 3 } });
  assert.equal(db.writes.length, 2);
  assert.match(db.writes[0].sql, /INSERT INTO scheduled_job_runs/);
  assert.match(db.writes[1].sql, /status='SUCCEEDED'/);
});

test('scheduled task records failure and does not throw into sibling tasks', async () => {
  const db = fakeDb();
  let siblingRan = false;
  const failed = await runScheduledTask({
    db, runId: 'cron-2', taskName: 'broken-feed', scheduledAt: 200,
    work: async () => { throw new Error('provider unavailable'); }
  });
  const sibling = await runScheduledTask({
    db, runId: 'cron-2', taskName: 'healthy-feed', scheduledAt: 200,
    work: async () => { siblingRan = true; return 'ok'; }
  });
  assert.equal(failed.success, false);
  assert.match(failed.error, /provider unavailable/);
  assert.equal(sibling.success, true);
  assert.equal(siblingRan, true);
  assert.equal(db.writes.length, 4);
  assert.match(db.writes[1].sql, /status='FAILED'/);
});
