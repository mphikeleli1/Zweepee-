/**
 * Deterministic Critical Path Method (CPM) schedule calculator.
 *
 * This calculates elapsed calendar-day plans only. It does not infer working
 * calendars, holidays, resource levelling, or professional/safety constraints.
 * Inputs must be validated typed records; no natural-language interpretation.
 */
const DAY_MS = 86_400_000;
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

export function calculateProjectSchedule({ workItems, projectStartAt } = {}) {
  if (!Array.isArray(workItems) || workItems.length === 0 ||
      !Number.isSafeInteger(projectStartAt) || projectStartAt < 0) {
    return fail('PROJECT_SCHEDULE_INPUT_INVALID');
  }

  const byId = new Map();
  for (const item of workItems) {
    if (!item || typeof item.workItemId !== 'string' ||
        !/^[A-Za-z0-9:_-]{1,128}$/.test(item.workItemId) ||
        byId.has(item.workItemId) ||
        !Number.isSafeInteger(item.durationDays) || item.durationDays < 1 ||
        item.durationDays > 36500 ||
        !Array.isArray(item.dependsOn || []) ||
        (item.dependsOn || []).some((id) => typeof id !== 'string' || !/^[A-Za-z0-9:_-]{1,128}$/.test(id))) {
      return fail('PROJECT_SCHEDULE_WORK_ITEM_INVALID');
    }
    byId.set(item.workItemId, { ...item, dependsOn: [...new Set(item.dependsOn || [])] });
  }

  for (const item of byId.values()) {
    if (item.dependsOn.includes(item.workItemId)) return fail('PROJECT_SCHEDULE_DEPENDENCY_CYCLE');
    if (item.dependsOn.some((id) => !byId.has(id))) {
      return fail('PROJECT_SCHEDULE_DEPENDENCY_UNKNOWN', { workItemId: item.workItemId });
    }
  }

  const successors = new Map([...byId.keys()].map((id) => [id, []]));
  const indegree = new Map([...byId.keys()].map((id) => [id, 0]));
  for (const item of byId.values()) {
    indegree.set(item.workItemId, item.dependsOn.length);
    for (const predecessorId of item.dependsOn) successors.get(predecessorId).push(item.workItemId);
  }
  for (const list of successors.values()) list.sort();

  const ready = [...byId.keys()].filter((id) => indegree.get(id) === 0).sort();
  const order = [];
  while (ready.length) {
    const id = ready.shift();
    order.push(id);
    for (const nextId of successors.get(id)) {
      indegree.set(nextId, indegree.get(nextId) - 1);
      if (indegree.get(nextId) === 0) {
        ready.push(nextId);
        ready.sort();
      }
    }
  }
  if (order.length !== byId.size) return fail('PROJECT_SCHEDULE_DEPENDENCY_CYCLE');

  const earliest = new Map();
  for (const id of order) {
    const item = byId.get(id);
    const startDay = item.dependsOn.reduce((latest, predecessorId) =>
      Math.max(latest, earliest.get(predecessorId).finishDay), 0);
    earliest.set(id, { startDay, finishDay: startDay + item.durationDays });
  }
  const projectDurationDays = Math.max(...[...earliest.values()].map((entry) => entry.finishDay));

  const latest = new Map();
  for (const id of [...order].reverse()) {
    const item = byId.get(id);
    const nextStarts = successors.get(id).map((successorId) => latest.get(successorId).startDay);
    const finishDay = nextStarts.length ? Math.min(...nextStarts) : projectDurationDays;
    latest.set(id, { startDay: finishDay - item.durationDays, finishDay });
  }

  const schedule = order.map((id) => {
    const early = earliest.get(id);
    const late = latest.get(id);
    const totalFloatDays = late.startDay - early.startDay;
    return {
      workItemId: id,
      earliestStartAt: projectStartAt + early.startDay * DAY_MS,
      earliestFinishAt: projectStartAt + early.finishDay * DAY_MS,
      latestStartAt: projectStartAt + late.startDay * DAY_MS,
      latestFinishAt: projectStartAt + late.finishDay * DAY_MS,
      totalFloatDays,
      critical: totalFloatDays === 0
    };
  });

  return {
    ok: true,
    method: 'CRITICAL_PATH_METHOD',
    calendar: 'ELAPSED_CALENDAR_DAYS',
    projectStartAt,
    projectFinishAt: projectStartAt + projectDurationDays * DAY_MS,
    projectDurationDays,
    criticalPath: schedule.filter((entry) => entry.critical).map((entry) => entry.workItemId),
    schedule
  };
}
