import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectRecord } from '../src/core/projects/projectDomain.js';
import { buildProjectScheduleCalendar } from '../src/core/projects/projectScheduleCalendar.js';

const base = () => createProjectRecord({
  projectId: 'calendar-project', workspaceId: 'workspace-1', ownerActorId: 'owner-1',
  profileId: 'construction_project_practice', name: 'Clinic project',
  objective: 'Coordinate delivery', now: 100
}).project;

test('project calendar projects due dates in the requested local timezone without changing stored timestamps', () => {
  const dueAt = Date.parse('2026-12-18T22:30:00.000Z');
  const project = {
    ...base(),
    version: 4,
    workItems: [
      { workItemId: 'tomorrow', title: 'Site inspection', status: 'IN_PROGRESS',
        priority: 'HIGH', ownerActorId: 'worker-1', dueAt },
      { workItemId: 'done', title: 'Closed item', status: 'DONE',
        priority: 'NORMAL', ownerActorId: 'worker-1', dueAt },
      { workItemId: 'no-date', title: 'Unscheduled work', status: 'NOT_STARTED',
        priority: 'NORMAL', ownerActorId: null, dueAt: null }
    ]
  };
  const calendar = buildProjectScheduleCalendar(project, {
    now: dueAt - 1000, timeZone: 'Africa/Johannesburg'
  });
  assert.equal(calendar.ok, true);
  assert.equal(calendar.timeZone, 'Africa/Johannesburg');
  assert.equal(calendar.entries.length, 1);
  assert.equal(calendar.entries[0].dateKey, '2026-12-19');
  assert.equal(calendar.entries[0].dueAt, dueAt);
  assert.equal(calendar.entries[0].overdue, false);
  assert.deepEqual(calendar.summary, {
    scheduledDueDates: 1, overdue: 0, unscheduledOpenWork: 1
  });
  assert.equal(project.workItems[0].dueAt, dueAt);
});

test('project calendar supports date windows and flags overdue work', () => {
  const project = {
    ...base(),
    workItems: [
      { workItemId: 'past', title: 'Late report', status: 'BLOCKED', dueAt: 1000 },
      { workItemId: 'future', title: 'Future report', status: 'NOT_STARTED', dueAt: 3000 }
    ]
  };
  const calendar = buildProjectScheduleCalendar(project, {
    now: 2000, windowStartAt: 0, windowEndAt: 2000
  });
  assert.equal(calendar.entries.length, 1);
  assert.equal(calendar.entries[0].workItemId, 'past');
  assert.equal(calendar.entries[0].overdue, true);
  assert.equal(calendar.summary.overdue, 1);
});

test('project calendar rejects invalid timezone and date range', () => {
  assert.equal(buildProjectScheduleCalendar(base(), { now: 100, timeZone: 'Mars/Olympus' }).code,
    'PROJECT_SCHEDULE_TIME_ZONE_INVALID');
  assert.equal(buildProjectScheduleCalendar(base(), { now: 100, windowStartAt: 200, windowEndAt: 100 }).code,
    'PROJECT_SCHEDULE_CALENDAR_INPUT_INVALID');
});
