// Test-only adapter. Never bind this repository in a deployed Worker.
export function createInMemoryTaskRepository() {
  const records = new Map();
  return Object.freeze({
    async create(task) {
      if (records.has(task.taskId)) return false;
      records.set(task.taskId, structuredClone(task));
      return true;
    },
    async get(actorId, taskId) {
      const task = records.get(taskId);
      return task?.actorId === actorId ? structuredClone(task) : null;
    },
    async count() {
      return records.size;
    }
  });
}
