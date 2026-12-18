/**
 * Deterministic, read-only project work queue projection.
 *
 * This module derives operational views from an already-authorized project
 * aggregate. It does not persist, notify, schedule external events or mutate
 * work items.
 */
const PRIORITY_RANK = Object.freeze({ URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 });
const CLOSED = new Set(['DONE', 'CANCELLED']);

const validNow = (value) => Number.isSafeInteger(value) && value >= 0;

export function buildProjectWorkQueue(project, { now, dueSoonWindowMs = 7 * 24 * 60 * 60 * 1000 } = {}) {
  if (!project || project.schemaVersion !== 1 || !Array.isArray(project.workItems) ||
      !validNow(now) || !Number.isSafeInteger(dueSoonWindowMs) || dueSoonWindowMs < 0) {
    return { ok: false, code: 'PROJECT_WORK_QUEUE_INPUT_INVALID' };
  }

  const items = project.workItems.map((item) => {
    const dependencies = (item.dependsOn || []).map((id) =>
      project.workItems.find((candidate) => candidate.workItemId === id));
    const incompleteDependencies = dependencies.filter((dependency) => !dependency || dependency.status !== 'DONE');
    const open = !CLOSED.has(item.status);
    const overdue = open && Number.isSafeInteger(item.dueAt) && item.dueAt < now;
    const dueSoon = open && Number.isSafeInteger(item.dueAt) &&
      item.dueAt >= now && item.dueAt <= now + dueSoonWindowMs;
    return {
      workItemId: item.workItemId,
      title: item.title,
      type: item.type,
      status: item.status,
      priority: item.priority || 'NORMAL',
      ownerActorId: item.ownerActorId || null,
      dueAt: item.dueAt ?? null,
      dependsOn: [...(item.dependsOn || [])],
      incompleteDependencyIds: (item.dependsOn || []).filter((id) => {
        const dependency = project.workItems.find((candidate) => candidate.workItemId === id);
        return !dependency || dependency.status !== 'DONE';
      }),
      overdue,
      dueSoon,
      blockedByDependencies: incompleteDependencies.length > 0,
      unassigned: open && !item.ownerActorId
    };
  });

  const rank = (item) => [
    item.overdue ? 0 : item.dueSoon ? 1 : item.blockedByDependencies ? 2 : item.unassigned ? 3 : 4,
    PRIORITY_RANK[item.priority] ?? PRIORITY_RANK.NORMAL,
    Number.isSafeInteger(item.dueAt) ? item.dueAt : Number.MAX_SAFE_INTEGER,
    item.title
  ];
  const compare = (a, b) => {
    const left = rank(a), right = rank(b);
    for (let i = 0; i < left.length; i += 1) {
      if (left[i] < right[i]) return -1;
      if (left[i] > right[i]) return 1;
    }
    return 0;
  };
  const openItems = items.filter((item) => !CLOSED.has(item.status));
  const workloadCounts = new Map();
  for (const item of openItems) {
    if (!item.ownerActorId) continue;
    workloadCounts.set(item.ownerActorId, (workloadCounts.get(item.ownerActorId) || 0) + 1);
  }
  // Object.fromEntries avoids treating actor IDs such as "__proto__" as
  // prototype mutation keys while keeping a normal JSON-serialisable result.
  const ownerWorkload = Object.fromEntries(workloadCounts);

  return {
    ok: true,
    projectId: project.projectId,
    projectVersion: project.version,
    generatedAt: now,
    summary: {
      total: items.length,
      open: openItems.length,
      overdue: items.filter((item) => item.overdue).length,
      dueSoon: items.filter((item) => item.dueSoon).length,
      blocked: items.filter((item) => item.status === 'BLOCKED' || item.blockedByDependencies).length,
      unassigned: items.filter((item) => item.unassigned).length
    },
    ownerWorkload,
    items: items.sort(compare)
  };
}
