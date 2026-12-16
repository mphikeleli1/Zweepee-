export const EXECUTION_STATES = Object.freeze({
  PREPARED: 'PREPARED', APPROVED: 'APPROVED', SUBMITTED: 'SUBMITTED',
  SUCCEEDED: 'SUCCEEDED', FAILED: 'FAILED', UNKNOWN: 'UNKNOWN'
});
export const EXECUTION_DOMAINS = Object.freeze([
  'email', 'calendar', 'documents', 'bookings', 'applications',
  'forms', 'commerce', 'travel', 'other'
]);
function requiredString(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(name + ' is required');
  return value.trim();
}
function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Structured record required');
  return value;
}

/**
 * Adapter contract:
 * prepare(input, context) -> { preview, operation }; MUST have no side effects.
 * execute(operation, context) -> provider submission; MUST use idempotencyKey.
 * verify(submission, context) -> { verified, evidence } from provider state.
 */
export class ConnectorRegistry {
  #connectors = new Map();
  register({ provider, domains, adapter }) {
    provider = requiredString(provider, 'provider');
    if (!Array.isArray(domains) || !domains.length || domains.some(d => !EXECUTION_DOMAINS.includes(d))) {
      throw new TypeError('Valid connector domains required');
    }
    for (const method of ['prepare', 'execute', 'verify']) {
      if (typeof adapter?.[method] !== 'function') throw new TypeError('Adapter must implement ' + method);
    }
    this.#connectors.set(provider, { provider, domains: [...new Set(domains)], adapter });
    return this;
  }
  resolve(provider, domain) {
    const connector = this.#connectors.get(requiredString(provider, 'provider'));
    if (!connector || !connector.domains.includes(domain)) throw new Error('CONNECTOR_NOT_AVAILABLE');
    return connector;
  }
  list() {
    return [...this.#connectors.values()].map(({ provider, domains }) => ({ provider, domains: [...domains] }));
  }
}

/**
 * Store contract: get(id), create(record), compareAndSet(id, expectedState, patch).
 * compareAndSet MUST be atomic in production (D1 transaction or Durable Object).
 */
export class ExecutionService {
  constructor({ registry, store, clock = () => new Date().toISOString(), idFactory }) {
    if (!registry || !store || typeof store.get !== 'function' ||
        typeof store.create !== 'function' || typeof store.compareAndSet !== 'function') {
      throw new TypeError('Connector registry and atomic durable store required');
    }
    this.registry = registry;
    this.store = store;
    this.clock = clock;
    this.idFactory = idFactory || (() => crypto.randomUUID());
  }

  async prepare({ userId, provider, domain, action, input, accountId }) {
    userId = requiredString(userId, 'userId');
    action = requiredString(action, 'action');
    if (!EXECUTION_DOMAINS.includes(domain)) throw new Error('UNSUPPORTED_DOMAIN');
    const connector = this.registry.resolve(provider, domain);
    const prepared = record(await connector.adapter.prepare(record(input), {
      userId, provider, domain, action, accountId
    }));
    const preview = record(prepared.preview);
    if (!prepared.operation || typeof prepared.operation !== 'object') throw new Error('CONNECTOR_PREPARE_MISSING_OPERATION');
    const now = this.clock();
    const item = {
      id: this.idFactory(), userId, provider, domain, action, accountId: accountId || prepared.accountId || input.email || null,
      state: EXECUTION_STATES.PREPARED, previewVersion: 1, preview, operation: prepared.operation,
      createdAt: now, updatedAt: now, submission: null, evidence: null, errorCode: null
    };
    await this.store.create(item);
    return this.#public(item);
  }

  async approveAndExecute({ executionId, userId, approval, previewVersion }) {
    executionId = requiredString(executionId, 'executionId');
    userId = requiredString(userId, 'userId');
    if (approval !== true) throw new Error('EXPLICIT_APPROVAL_REQUIRED');
    const item = await this.store.get(executionId);
    if (!item || item.userId !== userId) throw new Error('EXECUTION_NOT_FOUND');
    if (previewVersion !== item.previewVersion) throw new Error('APPROVAL_DOES_NOT_MATCH_PREVIEW');
    if (item.state !== EXECUTION_STATES.PREPARED) return this.#public(item);

    const claimed = await this.store.compareAndSet(executionId, EXECUTION_STATES.PREPARED, {
      state: EXECUTION_STATES.APPROVED, approvedAt: this.clock(), updatedAt: this.clock()
    });
    if (!claimed) return this.#public(await this.store.get(executionId));

    const connector = this.registry.resolve(item.provider, item.domain);
    const context = {
      userId, provider: item.provider, domain: item.domain, action: item.action,
      accountId: item.accountId, executionId, idempotencyKey: executionId
    };
    try {
      const submission = record(await connector.adapter.execute(item.operation, context));
      const moved = await this.store.compareAndSet(executionId, EXECUTION_STATES.APPROVED, {
        state: EXECUTION_STATES.SUBMITTED, submission, submittedAt: this.clock(), updatedAt: this.clock()
      });
      if (!moved) return this.#public(await this.store.get(executionId));
      const verification = record(await connector.adapter.verify(submission, context));
      if (verification.verified === true) {
        await this.store.compareAndSet(executionId, EXECUTION_STATES.SUBMITTED, {
          state: EXECUTION_STATES.SUCCEEDED, evidence: verification.evidence || null,
          verifiedAt: this.clock(), updatedAt: this.clock()
        });
      } else {
        await this.store.compareAndSet(executionId, EXECUTION_STATES.SUBMITTED, {
          state: EXECUTION_STATES.UNKNOWN, errorCode: 'PROVIDER_CONFIRMATION_NOT_VERIFIED',
          evidence: verification.evidence || null, verificationResult: { verified: false },
          updatedAt: this.clock()
        });
      }
    } catch (error) {
      const current = await this.store.get(executionId);
      // Keep provider submission and a safe, machine-readable failure code.
      // Never persist raw Google error text, tokens, or request details.
      const providerCode = typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)
        ? error.code : null;
      if (current?.state === EXECUTION_STATES.APPROVED) {
        await this.store.compareAndSet(executionId, EXECUTION_STATES.APPROVED, {
          state: EXECUTION_STATES.UNKNOWN,
          errorCode: providerCode || 'PROVIDER_EXECUTION_FAILED',
          updatedAt: this.clock()
        });
      } else if (current?.state === EXECUTION_STATES.SUBMITTED) {
        await this.store.compareAndSet(executionId, EXECUTION_STATES.SUBMITTED, {
          state: EXECUTION_STATES.UNKNOWN,
          errorCode: providerCode || 'PROVIDER_VERIFICATION_FAILED',
          evidence: {
            submission: current.submission || null,
            verificationFailed: true
          },
          updatedAt: this.clock()
        });
      }
    }
    return this.#public(await this.store.get(executionId));
  }

  /**
   * Recover an UNKNOWN execution without ever blindly replaying it.
   * A provider must prove the idempotency key was not accepted before the
   * original operation can be resubmitted. Otherwise the record stays UNKNOWN.
   */
  async recoverUnknown({ executionId, userId }) {
    executionId = requiredString(executionId, 'executionId');
    userId = requiredString(userId, 'userId');
    const item = await this.store.get(executionId);
    if (!item || item.userId !== userId) throw new Error('EXECUTION_NOT_FOUND');
    if (item.state !== EXECUTION_STATES.UNKNOWN) return this.#public(item);

    const connector = this.registry.resolve(item.provider, item.domain);
    const adapter = connector.adapter;
    if (typeof adapter.lookupByIdempotencyKey !== 'function' ||
        adapter.supportsIdempotencyKey !== true ||
        typeof this.store.claimRecovery !== 'function' ||
        typeof this.store.finishRecovery !== 'function' ||
        typeof this.store.releaseRecovery !== 'function') {
      return this.#public(item);
    }

    // A lease is owned by a random token. It expires after five minutes so a
    // dead worker cannot strand recovery; all writes require the same token.
    const token = this.idFactory();
    const claimedAt = this.clock();
    const leaseUntil = new Date(Date.parse(claimedAt) + 5 * 60 * 1000).toISOString();
    const claimed = await this.store.claimRecovery(executionId, token, claimedAt, leaseUntil);
    if (!claimed) return this.#public(await this.store.get(executionId));

    const context = {
      userId, provider: item.provider, domain: item.domain, action: item.action,
      accountId: item.accountId, executionId, idempotencyKey: executionId
    };
    try {
      const lookup = record(await adapter.lookupByIdempotencyKey(item.operation, context));
      let submission;
      if (lookup.status === 'FOUND' && lookup.submission && typeof lookup.submission === 'object') {
        submission = lookup.submission;
      } else if (lookup.status === 'NOT_FOUND' && lookup.definitive === true) {
        // Reuse the original key; provider-side idempotency remains mandatory.
        submission = record(await adapter.execute(item.operation, context));
      } else {
        await this.store.finishRecovery(executionId, token, {
          state: EXECUTION_STATES.UNKNOWN, errorCode: 'PROVIDER_OUTCOME_STILL_UNKNOWN',
          updatedAt: this.clock()
        });
        return this.#public(await this.store.get(executionId));
      }

      const verification = record(await adapter.verify(submission, context));
      const finished = await this.store.finishRecovery(executionId, token, {
        state: verification.verified === true ? EXECUTION_STATES.SUCCEEDED : EXECUTION_STATES.UNKNOWN,
        submission, evidence: verification.evidence || null,
        errorCode: verification.verified === true ? null : 'PROVIDER_CONFIRMATION_NOT_VERIFIED',
        submittedAt: this.clock(),
        verifiedAt: verification.verified === true ? this.clock() : null,
        updatedAt: this.clock()
      });
      if (!finished) return this.#public(await this.store.get(executionId));
    } catch (error) {
      const providerCode = typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)
        ? error.code : 'PROVIDER_RECOVERY_FAILED';
      // Release only our own lease. The UNKNOWN record and original key remain.
      await this.store.releaseRecovery(executionId, token, this.clock());
      // Persist a safe code only if this worker still owns the lease.
      const refreshed = await this.store.get(executionId);
      if (refreshed?.state === EXECUTION_STATES.UNKNOWN && !refreshed.recoveryLeaseUntil) {
        await this.store.compareAndSet(executionId, EXECUTION_STATES.UNKNOWN, {
          errorCode: providerCode, updatedAt: this.clock()
        });
      }
    }
    return this.#public(await this.store.get(executionId));
  }

  async get({ executionId, userId }) {
    const item = await this.store.get(requiredString(executionId, 'executionId'));
    if (!item || item.userId !== requiredString(userId, 'userId')) throw new Error('EXECUTION_NOT_FOUND');
    return this.#public(item);
  }

  #public(item) {
    if (!item) return null;
    const { operation, ...visible } = item;
    return visible;
  }
}

/** Test/local-only store. Replace with durable atomic storage before production. */
export class MemoryExecutionStore {
  #records = new Map();
  async get(id) {
    const item = this.#records.get(id);
    return item ? structuredClone(item) : null;
  }
  async create(item) {
    if (this.#records.has(item.id)) throw new Error('EXECUTION_ALREADY_EXISTS');
    this.#records.set(item.id, structuredClone(item));
  }
  async claimRecovery(id, token, now, leaseUntil) {
    const current = this.#records.get(id);
    if (!current || current.state !== EXECUTION_STATES.UNKNOWN) return false;
    if (current.recoveryToken && current.recoveryLeaseUntil && current.recoveryLeaseUntil > now) return false;
    this.#records.set(id, { ...current, recoveryToken: token, recoveryLeaseUntil: leaseUntil });
    return true;
  }
  async finishRecovery(id, token, patch) {
    const current = this.#records.get(id);
    if (!current || current.state !== EXECUTION_STATES.UNKNOWN || current.recoveryToken !== token) return false;
    const next = { ...current, ...structuredClone(patch), recoveryToken: null, recoveryLeaseUntil: null };
    this.#records.set(id, next);
    return true;
  }
  async releaseRecovery(id, token, now) {
    const current = this.#records.get(id);
    if (!current || current.state !== EXECUTION_STATES.UNKNOWN || current.recoveryToken !== token) return false;
    this.#records.set(id, { ...current, recoveryToken: null, recoveryLeaseUntil: null, updatedAt: now });
    return true;
  }
  async compareAndSet(id, expectedState, patch) {
    const current = this.#records.get(id);
    if (!current || current.state !== expectedState) return false;
    this.#records.set(id, { ...current, ...structuredClone(patch) });
    return true;
  }
}
