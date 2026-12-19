/**
 * Explicit per-actor Core 3 rollout gate.
 * No wildcard, prefix, phone suffix or group selector is accepted.
 */
export function isCore3ActorEnabled(actorId, configuredActors) {
  if (typeof actorId !== "string" || !actorId.trim() ||
      typeof configuredActors !== "string" || !configuredActors.trim()) return false;
  const entries = configuredActors.split(",").map(value => value.trim()).filter(Boolean);
  if (!entries.length || entries.includes("*")) return false;
  if (entries.some(value => !/^[A-Za-z0-9_:+.-]{3,256}$/.test(value))) return false;
  return new Set(entries).has(actorId);
}
