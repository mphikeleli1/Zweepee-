import { hasProviderAdapterContract } from '../core/execution/providerAdapterContract.js';
import { getSaPublicServiceExecutionPolicy } from '../lib/saPublicServiceRegistry.js';
import { getSubmissionChannel } from '../commerce/saSubmissionChannels.js';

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
    if (!/^[A-Za-z0-9._:-]{2,100}$/.test(provider)) throw new TypeError('Valid connector provider identity required');
    if (this.#connectors.has(provider)) throw new Error('CONNECTOR_PROVIDER_ALREADY_REGISTERED');
    if (!Array.isArray(domains) || !domains.length || domains.some(d => !EXECUTION_DOMAINS.includes(d))) {
      throw new TypeError('Valid connector domains required');
    }
    if (!hasProviderAdapterContract(adapter, ['prepare', 'execute', 'verify'], { requireProviderId: false })) {
      throw new TypeError('Adapter must implement the shared prepare/execute/verify provider contract');
    }
    this.#connectors.set(provider, { provider, domains: [...new Set(domains)], adapter });
    return this;
  }
  resolve(provider, domain) {
    const connector = this.#connectors.get(requiredString(provider, 'provider'));
    if (!connector || !connector.domains.includes(domain)) throw new Error('CONNECTOR_NOT_AVAILABLE');
    return connector;
  }
  has(provider, domain) {
    if (typeof provider !== 'string' || !provider.trim() || !EXECUTION_DOMAINS.includes(domain)) return false;
    const connector = this.#connectors.get(provider.trim());
    return Boolean(connector && connector.domains.includes(domain));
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
  constructor({ registry, store, clock = () => new Date().toISOString(), idFactory, outcomeObserver = null }) {
    if (!registry || !store || typeof store.get !== 'function' ||
        typeof store.create !== 'function' || typeof store.compareAndSet !== 'function') {
      throw new TypeError('Connector registry and atomic durable store required');
    }
    this.registry = registry;
    this.store = store;
    this.clock = clock;
    this.idFactory = idFactory || (() => crypto.randomUUID());
    this.outcomeObserver = outcomeObserver;
  }


  async prepareLegacy({ actorId, destination, action, payload, summary, expiresAt } = {}) {
    actorId = requiredString(actorId, 'actorId');
    destination = requiredString(destination, 'destination');
    action = requiredString(action, 'action');
    const policy = getSaPublicServiceExecutionPolicy(destination);
    if (!policy?.submissionAction) return { success: false, status: 'DESTINATION_NOT_CONFIGURED' };
    action = policy.submissionAction;
    record(payload);
    if (typeof this.store.prepareLegacyExecution !== 'function') return { success: false, status: 'LEGACY_COMPATIBILITY_STORE_UNAVAILABLE' };
    const now = this.clock();
    const expiry = expiresAt || new Date(Date.parse(now) + 10 * 60 * 1000).toISOString();
    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const payloadHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return this.store.prepareLegacyExecution({
      executionId: 'exec_' + this.idFactory(), actorId, destination, action, payload,
      payloadHash, summary, expiresAt: expiry, now
    });
  }

  async executeApproved(executionId, approval = {}) {
    executionId = requiredString(executionId, 'executionId');
    const actorId = requiredString(approval.actorId, 'actorId');
    if (approval.approved !== true || typeof approval.payloadHash !== 'string' ||
        !Number.isFinite(Date.parse(approval.approvedAt || ''))) {
      return { success: false, status: 'EXPLICIT_APPROVAL_REQUIRED' };
    }
    const row = await this.store.getLegacyExecution?.(executionId, actorId);
    if (!row) return { success: false, status: 'EXECUTION_NOT_FOUND' };
    if (row.status !== 'AWAITING_APPROVAL') return { success: false, status: 'NOT_AWAITING_APPROVAL', currentStatus: row.status };
    if (Date.parse(row.expires_at) <= Date.parse(this.clock())) {
      await this.store.setLegacyExecutionStatus(executionId, 'AWAITING_APPROVAL', 'EXPIRED', this.clock());
      return { success: false, status: 'APPROVAL_EXPIRED' };
    }
    const payload = (() => { try { return JSON.parse(row.payload_json); } catch { return null; } })();
    const digest = payload ? await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload))) : null;
    const actualHash = digest ? [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('') : '';
    if (!payload || actualHash !== row.payload_hash || approval.payloadHash !== row.payload_hash) {
      await this.store.setLegacyExecutionStatus(executionId, 'AWAITING_APPROVAL', 'REJECTED', this.clock());
      return { success: false, status: 'APPROVAL_PAYLOAD_MISMATCH' };
    }
    const policy = getSaPublicServiceExecutionPolicy(row.destination);
    if (!policy?.submissionAction || row.action !== policy.submissionAction) {
      return { success: false, status: 'DESTINATION_ACTION_NOT_AUTHORISED', executed: false, executionId };
    }
    let connector;
    let provider = policy.directProvider;
    try { connector = this.registry.resolve(provider, 'applications').adapter; }
    catch {
      provider = 'sa-government-submissions';
      try { connector = this.registry.resolve(provider, 'applications').adapter; }
      catch { return { success: false, status: 'PROVIDER_NOT_CONNECTED', executed: false, executionId }; }
      if (connector.destinations instanceof Set && !connector.destinations.has(row.destination)) {
        return { success: false, status: 'PROVIDER_NOT_CONNECTED', executed: false, executionId };
      }
    }
    const claimed = await this.store.claimLegacyExecution(executionId, actorId, approval.approvedAt, this.clock());
    if (!claimed) return { success: false, status: 'EXECUTION_ALREADY_CLAIMED' };
    try {
      const operation = { destination: row.destination, action: row.action, payload, actorId };
      const context = { userId: actorId, executionId, idempotencyKey: executionId, action: row.action };
      const submission = await connector.execute(operation, context);
      const verification = await connector.verify(submission, context);
      if (verification?.verified !== true || !verification.evidence?.reference) {
        await this.store.setLegacyExecutionStatus(executionId, 'EXECUTING', 'UNVERIFIED_RESPONSE', this.clock());
        return { success: false, status: 'UNVERIFIED_PROVIDER_RESPONSE', executed: 'UNKNOWN', executionId };
      }
      const evidence = {
        providerReference: verification.evidence.reference,
        confirmedAt: verification.evidence.confirmedAt,
        sourceUrl: verification.evidence.sourceUrl,
        partnerId: verification.evidence.partnerId,
        verification: 'SIGNED_PARTNER_RECEIPT'
      };
      const saved = await this.store.completeLegacyExecution(executionId, evidence.providerReference, evidence, this.clock());
      if (!saved) return { success: false, status: 'EXECUTION_STATE_CONFLICT', executionId };
      try { await this.outcomeObserver?.recordOutcome?.(actorId, {
        action: row.action, destination: row.destination, outcome: 'VERIFIED_COMPLETION',
        providerReference: evidence.providerReference, verified: true, status: 'COMPLETED'
      }); } catch { /* telemetry cannot change provider-confirmed state */ }
      return { success: true, status: 'COMPLETED', executed: true, executionId, providerReference: evidence.providerReference, evidence };
    } catch {
      await this.store.setLegacyExecutionStatus(executionId, 'EXECUTING', 'EXECUTION_UNCERTAIN', this.clock());
      return { success: false, status: 'EXECUTION_UNCERTAIN', executed: 'UNKNOWN', retryAllowed: false, executionId };
    }
  }

  async beginPortalHandoff(executionId, actorId, portalUrl) {
    executionId = requiredString(executionId, 'executionId');
    actorId = requiredString(actorId, 'actorId');
    let url;
    try { url = new URL(portalUrl); } catch { return { success: false, status: 'INVALID_PORTAL_URL' }; }
    const owned = await this.store.getLegacyExecution?.(executionId, actorId);
    const channel = owned ? getSubmissionChannel(owned.destination) : null;
    const allowed = channel?.portalUrls?.some((candidate) => {
      try { const expected = new URL(candidate); return expected.origin === url.origin && expected.pathname === url.pathname; }
      catch { return false; }
    });
    if (!allowed || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      return { success: false, status: 'INVALID_PORTAL_URL' };
    }
    const now = this.clock();
    const expiresAt = new Date(Date.parse(now) + 30 * 24 * 60 * 60 * 1000).toISOString();
    const success = await this.store.beginLegacyPortalHandoff(executionId, actorId, url.toString(), now, expiresAt);
    return success ? { success: true, status: 'AWAITING_USER_PORTAL', executionId, portalUrl: url.toString() } :
      { success: false, status: 'NOT_ELIGIBLE_FOR_PORTAL_HANDOFF' };
  }

  async recordUserReportedSubmission(executionId, actorId, providerReference) {
    const reference = String(providerReference || '').trim();
    if (!reference || reference.length > 160 || /[\\|\r\n<>]/.test(reference)) {
      return { success: false, status: 'INVALID_PROVIDER_REFERENCE' };
    }
    const now = this.clock();
    const success = await this.store.recordLegacyUserReference(executionId, actorId, reference, now);
    return success ? { success: true, status: 'USER_REPORTED_SUBMISSION', providerReference: reference, reportedAt: now } :
      { success: false, status: 'NOT_AWAITING_PORTAL_SUBMISSION' };
  }

  async prepare({ userId, provider, domain, action, input, accountId, actorId, destination, payload, summary, expiresAt }) {
    if (actorId) return this.prepareLegacy({ actorId, destination, action, payload, summary, expiresAt });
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
    if (![EXECUTION_STATES.APPROVED, EXECUTION_STATES.SUBMITTED, EXECUTION_STATES.UNKNOWN].includes(item.state)) return this.#public(item);
    const recoveryState = item.state;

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
    const claimed = await this.store.claimRecovery(executionId, recoveryState, token, claimedAt, leaseUntil);
    if (!claimed) return this.#public(await this.store.get(executionId));

    const context = {
      userId, provider: item.provider, domain: item.domain, action: item.action,
      accountId: item.accountId, executionId, idempotencyKey: executionId
    };
    try {
      let submission = recoveryState === EXECUTION_STATES.SUBMITTED ? item.submission : null;
      if (!submission) {
        const lookup = record(await adapter.lookupByIdempotencyKey(item.operation, context));
        if (lookup.status === 'FOUND' && lookup.submission && typeof lookup.submission === 'object') {
          submission = lookup.submission;
        } else if (lookup.status === 'NOT_FOUND' && lookup.definitive === true &&
            recoveryState !== EXECUTION_STATES.SUBMITTED) {
          // Reuse the original key; provider-side idempotency remains mandatory.
          submission = record(await adapter.execute(item.operation, context));
        } else {
          await this.store.finishRecovery(executionId, recoveryState, token, {
            state: EXECUTION_STATES.UNKNOWN, errorCode: 'PROVIDER_OUTCOME_STILL_UNKNOWN',
            updatedAt: this.clock()
          });
          return this.#public(await this.store.get(executionId));
        }
      }

      const verification = record(await adapter.verify(submission, context));
      const finished = await this.store.finishRecovery(executionId, recoveryState, token, {
        state: verification.verified === true ? EXECUTION_STATES.SUCCEEDED : EXECUTION_STATES.UNKNOWN,
        submission, evidence: verification.evidence || null,
        errorCode: verification.verified === true ? null : 'PROVIDER_CONFIRMATION_NOT_VERIFIED',
        submittedAt: this.clock(),
        verifiedAt: verification.verified === true ? this.clock() : null,
        updatedAt: this.clock()
      });
      if (!finished) return this.#public(await this.store.get(executionId));
    } catch (error) {
      // Release only our own lease. Do not write after releasing it: another
      // worker may acquire the lease immediately and must retain exclusive ownership.
      await this.store.releaseRecovery(executionId, recoveryState, token, this.clock());
    }
    return this.#public(await this.store.get(executionId));
  }

  /**
   * Compatibility callback for pre-Core agent_executions rows.
   * Signature policy and allowed state transitions are owned by Core;
   * the D1 store performs the actor-independent, atomic legacy-row CAS.
   */
  async confirmLegacyProviderEvidence(input = {}, secret) {
    if (!secret || typeof secret !== 'string') return { success: false, status: 'CALLBACK_SECRET_NOT_CONFIGURED' };
    const { executionId, providerId, providerReference, confirmedAt, sourceUrl, sentAt, signature } = input;
    if (![executionId, providerId, providerReference, confirmedAt, sourceUrl, sentAt, signature]
      .every((value) => typeof value === 'string' && value.trim())) {
      return { success: false, status: 'INVALID_CALLBACK' };
    }
    let parsedSourceUrl = null;
    try { parsedSourceUrl = new URL(sourceUrl); } catch { /* invalid callback URL */ }
    const signedFields = [executionId, providerId, providerReference, confirmedAt, sourceUrl, sentAt];
    if (!/^[A-Za-z0-9._:-]{2,160}$/.test(executionId) ||
        !/^[A-Za-z0-9._-]{2,80}$/.test(providerId) ||
        providerReference.length > 160 || /[\\|\n\r<>]/.test(providerReference) ||
        signedFields.some((value) => value.includes('|')) ||
        sourceUrl.length > 2048 || !parsedSourceUrl || parsedSourceUrl.protocol !== 'https:' ||
        Boolean(parsedSourceUrl.username || parsedSourceUrl.password) ||
        !Number.isFinite(Date.parse(confirmedAt)) ||
        !Number.isFinite(Date.parse(sentAt)) ||
        Date.parse(confirmedAt) > Date.parse(sentAt) + 5 * 60 * 1000 ||
        Math.abs(Date.parse(this.clock()) - Date.parse(sentAt)) > 5 * 60 * 1000 ||
        !/^[a-f0-9]{64}$/i.test(signature)) {
      return { success: false, status: 'INVALID_CALLBACK' };
    }
    const signed = [executionId, providerId, providerReference, confirmedAt, sourceUrl, sentAt].join('|');
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
    );
    const signatureBytes = Uint8Array.from(signature.match(/.{2}/g), (pair) => parseInt(pair, 16));
    const verified = await crypto.subtle.verify('HMAC', key, signatureBytes, new TextEncoder().encode(signed));
    if (!verified) return { success: false, status: 'INVALID_CALLBACK_SIGNATURE' };
    if (typeof this.store.confirmLegacyProviderEvidence !== 'function') {
      return { success: false, status: 'LEGACY_COMPATIBILITY_STORE_UNAVAILABLE' };
    }
    const result = await this.store.confirmLegacyProviderEvidence({
      executionId, providerId, providerReference, confirmedAt, sourceUrl
    }, this.clock());
    if (result.success && this.outcomeObserver?.recordOutcome && result.actorId) {
      try {
        await this.outcomeObserver.recordOutcome(result.actorId, {
          action: String(result.action || 'EXECUTION').slice(0, 80),
          destination: String(result.destination || 'UNKNOWN').slice(0, 80),
          outcome: 'VERIFIED_COMPLETION',
          providerReference,
          verified: true,
          status: 'COMPLETED'
        });
      } catch (_) { /* learning telemetry cannot alter provider-confirmed state */ }
    }
    return result;
  }

  async listOperationalReviewQueue() {
    if (typeof this.store.listOperationalReviewQueue !== 'function') {
      throw new Error('EXECUTION_REVIEW_STORE_UNAVAILABLE');
    }
    const staleBefore = new Date(Date.parse(this.clock()) - 5 * 60 * 1000).toISOString();
    return this.store.listOperationalReviewQueue(staleBefore);
  }

  async reconcileLegacyExecution({ executionId, resolution, reviewer, evidenceReference } = {}) {
    executionId = requiredString(executionId, 'executionId');
    reviewer = requiredString(reviewer, 'reviewer');
    evidenceReference = requiredString(evidenceReference, 'evidenceReference');
    if (!['COMPLETED', 'REJECTED'].includes(resolution) ||
        executionId.length > 160 || reviewer.length > 120 || evidenceReference.length > 500 ||
        evidenceReference.includes('\\') || evidenceReference.includes('|') || evidenceReference.includes('\n') ||
        evidenceReference.includes('\r') || evidenceReference.includes('<') || evidenceReference.includes('>')) {
      return { success: false, status: 'INVALID_RECONCILIATION_REQUEST' };
    }
    if (typeof this.store.reconcileLegacyExecution !== 'function') {
      return { success: false, status: 'LEGACY_COMPATIBILITY_STORE_UNAVAILABLE' };
    }
    const now = this.clock();
    const staleCutoff = new Date(Date.parse(now) - 5 * 60 * 1000).toISOString();
    return this.store.reconcileLegacyExecution({
      executionId, resolution, reviewer, evidenceReference, now, staleCutoff
    });
  }

  async reconcileUniversalExecution({ executionId, resolution, reviewer, evidenceReference } = {}) {
    executionId = requiredString(executionId, 'executionId');
    reviewer = requiredString(reviewer, 'reviewer');
    evidenceReference = requiredString(evidenceReference, 'evidenceReference');
    if (!['COMPLETED', 'REJECTED'].includes(resolution) ||
        executionId.length > 160 || reviewer.length > 120 || evidenceReference.length > 500 ||
        /[\\|\n\r<>]/.test(evidenceReference)) {
      return { success: false, status: 'INVALID_RECONCILIATION_REQUEST' };
    }
    if (typeof this.store.reconcileUniversalExecution !== 'function') {
      return { success: false, status: 'UNIVERSAL_RECONCILIATION_STORE_UNAVAILABLE' };
    }
    const now = this.clock();
    return this.store.reconcileUniversalExecution({
      executionId, resolution, reviewer, evidenceReference, now
    });
  }

  async get(input, actorId) {
    if (typeof input === 'string') {
      const row = await this.store.getLegacyExecution?.(requiredString(input, 'executionId'), requiredString(actorId, 'actorId'));
      if (!row) return { success: false, status: 'EXECUTION_NOT_FOUND' };
      return { success: true, execution: row };
    }
    const { executionId, userId } = input || {};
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
  async claimRecovery(id, expectedState, token, now, leaseUntil) {
    const current = this.#records.get(id);
    if (!current || current.state !== expectedState || ![EXECUTION_STATES.APPROVED, EXECUTION_STATES.SUBMITTED, EXECUTION_STATES.UNKNOWN].includes(expectedState)) return false;
    if (current.recoveryToken && current.recoveryLeaseUntil && current.recoveryLeaseUntil > now) return false;
    this.#records.set(id, { ...current, recoveryToken: token, recoveryLeaseUntil: leaseUntil });
    return true;
  }
  async finishRecovery(id, expectedState, token, patch) {
    const current = this.#records.get(id);
    if (!current || current.state !== expectedState || current.recoveryToken !== token) return false;
    const next = { ...current, ...structuredClone(patch), recoveryToken: null, recoveryLeaseUntil: null };
    this.#records.set(id, next);
    return true;
  }
  async releaseRecovery(id, expectedState, token, now) {
    const current = this.#records.get(id);
    if (!current || current.state !== expectedState || current.recoveryToken !== token) return false;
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
