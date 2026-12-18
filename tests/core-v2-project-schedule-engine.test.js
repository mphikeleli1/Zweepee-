import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateProjectSchedule } from '../src/core/projects/scheduleEngine.js';

const DAY = 86_400_000;

test('calculates deterministic critical path and float for parallel work', () => {
  const result = calculateProjectSchedule({
    projectStartAt: 1_000,
    workItems: [
      { workItemId: 'design', durationDays: 3 },
      { workItemId: 'permit', durationDays: 2 },
      { workItemId: 'build', durationDays: 5, dependsOn: ['design', 'permit'] },
      { workItemId: 'handover', durationDays: 1, dependsOn: ['build'] }
    ]
  });
  assert.equal(result.ok, true);
  assert.equal(result.projectDurationDays, 9);
  assert.deepEqual(result.criticalPath, ['design', 'build', 'handover']);
  const permit = result.schedule.find((item) => item.workItemId === 'permit');
  assert.equal(permit.totalFloatDays, 1);
  assert.equal(permit.critical, false);
  assert.equal(result.projectFinishAt, 1_000 + 9 * DAY);
});

test('rejects missing dependencies, cycles and invalid durations', () => {
  assert.equal(calculateProjectSchedule({
    projectStartAt: 0,
    workItems: [{ workItemId: 'a', durationDays: 1, dependsOn: ['missing'] }]
  }).code, 'PROJECT_SCHEDULE_DEPENDENCY_UNKNOWN');
  assert.equal(calculateProjectSchedule({
    projectStartAt: 0,
    workItems: [
      { workItemId: 'a', durationDays: 1, dependsOn: ['b'] },
      { workItemId: 'b', durationDays: 1, dependsOn: ['a'] }
    ]
  }).code, 'PROJECT_SCHEDULE_DEPENDENCY_CYCLE');
  assert.equal(calculateProjectSchedule({
    projectStartAt: 0,
    workItems: [{ workItemId: 'a', durationDays: 0 }]
  }).code, 'PROJECT_SCHEDULE_WORK_ITEM_INVALID');
});

test('does not mutate source work items and handles independent work streams', () => {
  const source = [
    { workItemId: 'north', durationDays: 2 },
    { workItemId: 'south', durationDays: 4 }
  ];
  const before = structuredClone(source);
  const result = calculateProjectSchedule({ projectStartAt: 10, workItems: source });
  assert.equal(result.ok, true);
  assert.deepEqual(source, before);
  assert.equal(result.projectDurationDays, 4);
  assert.deepEqual(result.criticalPath, ['south']);
});
