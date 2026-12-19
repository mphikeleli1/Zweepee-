const MAX_TASKS = 8;
const MAX_PLAN_BYTES = 256 * 1024;
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

export async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function stableJson(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("NON_FINITE_PLAN_NUMBER");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (!isRecord(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new Error("NON_SERIALIZABLE_PLAN_VALUE");
  }
  const keys = Object.keys(value).sort();
  if (keys.some(key => ["__proto__", "prototype", "constructor"].includes(key))) {
    throw new Error("UNSAFE_PLAN_PROPERTY");
  }
  return "{" + keys.map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
}

export function validateTaskGraph(tasks) {
  if (!Array.isArray(tasks) || tasks.length < 1 || tasks.length > MAX_TASKS) throw new Error("INVALID_TASK_GRAPH_SIZE");
  const ids = new Set();
  for (const task of tasks) {
    if (!isRecord(task) || typeof task.taskId !== "string" || !task.taskId.trim() || ids.has(task.taskId)) {
      throw new Error("INVALID_OR_DUPLICATE_PLAN_TASK");
    }
    ids.add(task.taskId);
    if (!Array.isArray(task.dependsOn) || task.dependsOn.some(id => typeof id !== "string" || !id.trim())) {
      throw new Error("INVALID_TASK_DEPENDENCIES");
    }
  }
  for (const task of tasks) {
    if (task.dependsOn.includes(task.taskId) || task.dependsOn.some(id => !ids.has(id))) throw new Error("UNKNOWN_OR_SELF_TASK_DEPENDENCY");
  }
  const visiting = new Set();
  const visited = new Set();
  const byId = new Map(tasks.map(task => [task.taskId, task]));
  const visit = id => {
    if (visiting.has(id)) throw new Error("CYCLIC_TASK_DEPENDENCY");
    if (visited.has(id)) return;
    visiting.add(id);
    for (const dependency of byId.get(id).dependsOn) visit(dependency);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of ids) visit(id);
  return true;
}

export async function sealPlan(plan) {
  const canonical = stableJson(plan);
  if (new TextEncoder().encode(canonical).byteLength > MAX_PLAN_BYTES) throw new Error("PLAN_TOO_LARGE");
  return Object.freeze({ canonical, hash: await sha256Hex(canonical) });
}
