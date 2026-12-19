const ID = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const RISK = new Set(["LOW", "STANDARD", "HIGH", "CRITICAL"]);

function isFunction(value) { return typeof value === "function"; }

/**
 * Immutable allowlist of deterministic domain adapters.
 * A descriptor never receives authority from model-generated names or code.
 */
export class Core3CapabilityRegistry {
  #byId = new Map();
  #byIntent = new Map();

  constructor(descriptors = []) {
    if (!Array.isArray(descriptors)) throw new TypeError("CAPABILITY_DESCRIPTORS_REQUIRED");
    for (const raw of descriptors) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("INVALID_CAPABILITY_DESCRIPTOR");
      const id = String(raw.id || "");
      const version = String(raw.version || "");
      if (!ID.test(id) || !/^\d+\.\d+\.\d+$/.test(version)) throw new TypeError("INVALID_CAPABILITY_ID_OR_VERSION");
      if (this.#byId.has(id)) throw new Error("DUPLICATE_CAPABILITY_ID");
      if (!RISK.has(raw.risk)) throw new TypeError("INVALID_CAPABILITY_RISK");
      if (!isFunction(raw.health)) throw new TypeError("CAPABILITY_HEALTH_CHECK_REQUIRED");
      if (!isFunction(raw.authorize)) throw new TypeError("CAPABILITY_AUTHORIZATION_REQUIRED");
      if (!isFunction(raw.policy)) throw new TypeError("CAPABILITY_POLICY_REQUIRED");
      if (!isFunction(raw.prepare)) throw new TypeError("CAPABILITY_PREPARE_REQUIRED");
      if (raw.prepareSideEffectFree !== true) throw new TypeError("CAPABILITY_PREPARE_MUST_BE_SIDE_EFFECT_FREE");
      if (!isFunction(raw.execute)) throw new TypeError("CAPABILITY_EXECUTE_REQUIRED");
      if (!["PROVIDER_KEY","RECONCILE_BEFORE_RETRY"].includes(raw.idempotencyMode)) {
        throw new TypeError("CAPABILITY_IDEMPOTENCY_CONTRACT_REQUIRED");
      }
      if (raw.idempotencyMode === "RECONCILE_BEFORE_RETRY" && !isFunction(raw.reconcile)) {
        throw new TypeError("CAPABILITY_RECONCILIATION_REQUIRED");
      }
      if (typeof raw.enabled !== "boolean") throw new TypeError("CAPABILITY_ENABLED_FLAG_REQUIRED");
      if (!Array.isArray(raw.intents) || raw.intents.length === 0 ||
          raw.intents.some(intent => typeof intent !== "string" || !/^[A-Z][A-Z0-9_]{0,79}$/.test(intent)) ||
          new Set(raw.intents).size !== raw.intents.length) {
        throw new TypeError("CAPABILITY_INTENT_ALLOWLIST_REQUIRED");
      }
      for (const intent of raw.intents) {
        if (this.#byIntent.has(intent)) throw new Error("INTENT_HAS_MULTIPLE_CAPABILITY_OWNERS:" + intent);
      }
      const descriptor = Object.freeze({
        id, version, intents: Object.freeze([...raw.intents]),
        name: String(raw.name || id).slice(0, 120),
        description: String(raw.description || "").slice(0, 1000),
        inputContract: raw.inputContract && typeof raw.inputContract === "object" ? Object.freeze({ ...raw.inputContract }) : null,
        entityTypes: Object.freeze(Array.isArray(raw.entityTypes) ? [...new Set(raw.entityTypes.filter(x => typeof x === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(x)))] : []),
        risk: raw.risk, requiresApproval: raw.requiresApproval === true,
        prepareSideEffectFree: true, idempotencyMode: raw.idempotencyMode,
        enabled: raw.enabled, health: raw.health, authorize: raw.authorize, policy: raw.policy,
        prepare: raw.prepare, execute: raw.execute,
        reconcile: isFunction(raw.reconcile) ? raw.reconcile : null,
        buildDependencies: isFunction(raw.buildDependencies) ? raw.buildDependencies : null
      });
      this.#byId.set(id, descriptor);
      for (const intent of descriptor.intents) this.#byIntent.set(intent, descriptor);
    }
    Object.freeze(this);
  }

  resolve(intent) {
    if (typeof intent !== "string") return null;
    const descriptor = this.#byIntent.get(intent);
    return descriptor?.enabled ? descriptor : null;
  }

  getById(id) {
    const descriptor = this.#byId.get(id);
    return descriptor?.enabled ? descriptor : null;
  }

  listEnabled() {
    return [...this.#byId.values()].filter(item => item.enabled).map(({ health, authorize, policy, prepare, execute, reconcile, buildDependencies, ...safe }) => safe);
  }
}
