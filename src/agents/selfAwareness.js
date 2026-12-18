/**
 * Deterministic agent self-model.
 *
 * This is operational self-awareness (identity, capabilities, current state,
 * uncertainty and outcome review), not a claim of subjective consciousness.
 * It never invents capabilities or treats attempted actions as completed.
 */
const VERSION = 1;
const MAX_EVENTS = 40;
const CAPABILITIES = Object.freeze({
  understand: { status: 'AVAILABLE', description: 'Understand what you want and choose the right way to help.' },
  prepare: { status: 'AVAILABLE', description: 'Prepare documents, forms and application details.' },
  remember: { status: 'AVAILABLE', description: 'Save supported details and your progress when saving is available.' },
  track: { status: 'PARTIAL', description: 'Track your saved requests and updates from connected services.' },
  submit: { status: 'CONDITIONAL', description: 'Send something only when the service is connected and you have approved that exact action.' },
  browseExternalPortals: { status: 'NOT_UNIVERSAL', description: 'Whether mrAI can use a website depends on the service. If it cannot, mrAI will guide you to finish there.' },
  guaranteeOutcomes: { status: 'UNAVAILABLE', description: 'mrAI cannot promise a job, approval, refund or decision made by another organisation.' }
});

const safeClone = (value) => JSON.parse(JSON.stringify(value ?? {}));
const activeJourneyOf = (session = {}) =>
  session.heavyweightJourney || session.pendingOrchestration || session.flow ||
  session.jobOnboardingActive || null;

export class AgentSelfAwareness {
  constructor(db, { clock = () => Date.now() } = {}) {
    this.db = db;
    this.clock = clock;
  }

  describeSelf(session = {}) {
    const activeJourney = activeJourneyOf(session);
    const uncertain = Boolean(
      session.lastExecutionStatus === 'EXECUTION_UNCERTAIN' ||
      session.lastSubmissionStatus === 'SUBMISSION_UNCERTAIN'
    );
    return {
      version: VERSION,
      identity: {
        name: 'mrAI',
        role: 'WhatsApp-native personal execution assistant',
        operatingPrinciple: 'mrAI understands what you ask, then follows clear rules and uses connected services to carry it out.',
        boundary: 'Assistant, not a licensed professional or decision-maker.'
      },
      capabilities: safeClone(CAPABILITIES),
      currentState: {
        journeyActive: Boolean(activeJourney),
        journeyType: activeJourney?.destinationId || activeJourney?.destination ||
          (session.jobOnboardingActive ? 'EMPLOYMENT_ONBOARDING' : null),
        journeyStep: Number.isInteger(activeJourney?.stepIndex) ? activeJourney.stepIndex : null,
        orchestrationStatus: session.pendingOrchestration?.status || null,
        lastCompletedJourney: session.lastCompletedHeavyweightJourney?.destinationId || null
      },
      uncertainty: {
        providerOutcomeUncertain: uncertain,
        rule: 'If a service has not confirmed what happened, say so and check before trying again.'
      },
      updatedAt: this.clock()
    };
  }

  reflect({ before = {}, after = {}, outcome = 'OBSERVED', evidence = null } = {}) {
    const status = String(outcome || 'OBSERVED').toUpperCase();
    const verified = status === 'COMPLETED' && Boolean(
      evidence && typeof evidence.providerReference === 'string' &&
      evidence.providerReference.trim() && evidence.verified === true
    );
    return {
      outcome: verified ? 'VERIFIED_COMPLETION' :
        status === 'COMPLETED' ? 'COMPLETION_NOT_VERIFIED' : status,
      stateChanged: JSON.stringify(before) !== JSON.stringify(after),
      evidenceReference: verified ? evidence.providerReference : null,
      learning: verified
        ? 'Record the verified outcome as evidence; do not generalise beyond this destination and action.'
        : 'Do not learn success from an attempted action, user assumption, timeout or unverified response.',
      reviewedAt: this.clock()
    };
  }

  async load(actorId) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', model: null };
    const row = await this.db.prepare(
      'SELECT model_json, updated_at FROM mrai_self_model WHERE actor_id=?'
    ).bind(String(actorId)).first();
    let model = {};
    try { model = row?.model_json ? JSON.parse(row.model_json) : {}; } catch { model = {}; }
    return { success: true, status: row ? 'LOADED' : 'EMPTY', model };
  }

  async save(actorId, model) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    if (!actorId || !model || typeof model !== 'object' || Array.isArray(model)) {
      return { success: false, status: 'INVALID_SELF_MODEL' };
    }
    const now = this.clock();
    const safeModel = {
      version: VERSION,
      identity: model.identity || {},
      capabilities: model.capabilities || safeClone(CAPABILITIES),
      currentState: model.currentState || {},
      uncertainty: model.uncertainty || {},
      reflections: Array.isArray(model.reflections) ? model.reflections.slice(-MAX_EVENTS) : [],
      updatedAt: now
    };
    await this.db.prepare(`
      INSERT INTO mrai_self_model (actor_id, model_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(actor_id) DO UPDATE SET
        model_json=excluded.model_json, updated_at=excluded.updated_at
    `).bind(String(actorId), JSON.stringify(safeModel), now).run();
    return { success: true, status: 'SAVED', model: safeModel };
  }

  async checkpoint(actorId, session = {}) {
    const prior = await this.load(actorId);
    if (!prior.success) return prior;
    const snapshot = this.describeSelf(session);
    const reflections = Array.isArray(prior.model.reflections) ? prior.model.reflections : [];
    const model = { ...snapshot, reflections };
    const saved = await this.save(actorId, model);
    return saved.success ? { ...saved, snapshot } : saved;
  }

  async recordOutcome(actorId, { action, destination, outcome, providerReference = null, verified = false, status = null } = {}) {
    const reviewed = this.reflect({
      outcome: outcome === 'VERIFIED_COMPLETION' ? 'COMPLETED' : outcome,
      evidence: { verified: verified === true, providerReference }
    });
    const safeReflection = {
      action: String(action || 'APPLICATION_SUBMISSION').slice(0, 80),
      destination: String(destination || 'EMPLOYMENT').slice(0, 80),
      status: String(status || outcome || 'UNKNOWN').slice(0, 80),
      outcome: reviewed.outcome,
      evidenceReference: reviewed.evidenceReference,
      learning: reviewed.learning,
      reviewedAt: reviewed.reviewedAt
    };
    return this.recordReflection(actorId, safeReflection);
  }

  async recordReflection(actorId, reflection) {
    const prior = await this.load(actorId);
    if (!prior.success) return prior;
    const model = {
      ...this.describeSelf({}),
      ...prior.model,
      reflections: [
        ...(Array.isArray(prior.model.reflections) ? prior.model.reflections : []),
        { ...reflection, recordedAt: this.clock() }
      ].slice(-MAX_EVENTS)
    };
    return this.save(actorId, model);
  }
}

export { CAPABILITIES as MRAI_SELF_CAPABILITIES };
