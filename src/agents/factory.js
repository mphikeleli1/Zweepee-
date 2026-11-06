import { BusinessAgent } from './businessAgent.js';
import { THIRTY_EIGHT_RULE_BOOKS } from './rulebookCatalog.js';

export class RuleBookDataLoader {
  static createRuleBookDeclaration(code, name, options = {}) {
    return Object.freeze({
      code,
      name,
      render_shape: options.render_shape || 'FLOW_STEPPER',
      is_purchase_rule_book: options.is_purchase_rule_book || false,
      depth_layer_under: options.depth_layer_under || [],
      serves: options.serves || 'All users',
      problem: options.problem || '',
      core_functions: options.core_functions || [],
      price_fetchers: options.price_fetchers || [],
      boundary: options.boundary || 'mrAI prepares, routes, evidences. Registered professional certifies/advises.',
      monetisation: options.monetisation || 'free or flat preparation fee',
      line: options.line || '',
      evidence_chain: options.evidence_chain || [],
      escalation_ladder: options.escalation_ladder || [],
      regulators: options.regulators || [],
      binding_threshold: options.binding_threshold || 'user_approval',
      failure_mode: options.failure_mode || 'gap_declaration',
      memory_scope: options.memory_scope || [],
      metrics: options.metrics || [],
      handoff_triggers: options.handoff_triggers || [],
      consent_class: options.consent_class || 'per_purpose',
      retention: options.retention || '7_years',
      data_sources_freshness: options.data_sources_freshness || 'daily',
      kill_switch: options.kill_switch || 'per_user',
      audit_surface: options.audit_surface || [],
      currency: options.currency || 'ZAR',
      language_scope: options.language_scope || ['en', 'zu', 'xh', 'af'],
      accessibility_scope: options.accessibility_scope || ['voice', 'text'],
      dependencies: options.dependencies || [],
      version: '1.0.0',
      // Seven Approved Defaults from Step 1
      cost_ceiling: options.cost_ceiling !== undefined ? options.cost_ceiling : 500000, // 500000 cents (R5,000)
      rate_limit: options.rate_limit || { per_hour: 100, per_day: 1000, per_week: 5000 },
      exclusion_list: options.exclusion_list || [],
      cross_vertical_restrictions: options.cross_vertical_restrictions || 'per_consent',
      test_suite: options.test_suite || 'required',
      observability_target: options.observability_target || 'founder_dashboard',
      effective_date: options.effective_date || new Date().toISOString().split('T')[0]
    });
  }
}

export class AgentFactory {
  constructor(db, kv = null) {
    this.db = db;
    this.kv = kv;
    this.drafts = new Map();
    this.ruleBooks = new Map();
  }

  registerRuleBook(code, declaration) {
    this.ruleBooks.set(code, declaration);
  }

  getRuleBook(code) {
    return this.ruleBooks.get(code) || THIRTY_EIGHT_RULE_BOOKS[code];
  }

  getAllRuleBooks() {
    const combined = new Map(Object.entries(THIRTY_EIGHT_RULE_BOOKS));
    for (const [code, decl] of this.ruleBooks.entries()) {
      combined.set(code, decl);
    }
    return combined;
  }

  getThirtyEightRuleBooks() {
    const step2ThirtyEightCodes = [
      'HEALTH_TRIAGE', 'HEALTH_REFERENCE', 'HEALTH_ADMIN', 'HEALTH_PATIENT_PREP', 'HEALTH_COMPLIANCE',
      'PROFESSION_DOCTOR', 'PROFESSION_LAWYER', 'PROFESSION_ACCOUNTANT', 'PROFESSION_ENGINEER',
      'PROFESSION_ARCHITECT', 'PROFESSION_PHARMACIST', 'PROFESSION_INSURANCE_BROKER', 'PROFESSION_TAX_PRACTITIONER',
      'PROFESSION_PSYCHOLOGIST', 'PROFESSION_VETERINARIAN', 'PROFESSION_DENTIST', 'PROFESSION_PHYSIOTHERAPIST',
      'PROFESSION_QUANTITY_SURVEYOR', 'PROFESSION_LAND_SURVEYOR', 'PROFESSION_AUDITOR',
      'SME_BACK_OFFICE', 'PROFESSIONAL_BACK_OFFICE', 'TENDERS_FUNCTION', 'MARKETING_ENGINE', 'FIND_MY_BUSINESS_ONLINE',
      'BIRTH_TO_DEATH_FRAME', 'TRADITIONAL_LEADERSHIP', 'MEN_SERVICES', 'WOMEN_SERVICES', 'KASI_VERTICAL',
      'CONTENT_ENGINE', 'CREATOR_BACK_OFFICE', 'CHANNEL_FOR_LOYALTY', 'GENERATE_AI_MEDIA',
      'CONVENIENCE_LAYER', 'STICKINESS_LAYER', 'COMPLIANCE_CALENDAR_STANDALONE', 'GRANT_APPLICATIONS'
    ];
    const map = new Map();
    for (const code of step2ThirtyEightCodes) {
      if (THIRTY_EIGHT_RULE_BOOKS[code]) {
        map.set(code, THIRTY_EIGHT_RULE_BOOKS[code]);
      }
    }
    return map;
  }

  createDraft(ownerUserId, businessName, category) {
    const agent = new BusinessAgent({
      ownerUserId,
      name: businessName,
      category,
      status: 'DRAFT'
    });

    this.drafts.set(agent.id, {
      agent,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });

    return agent;
  }

  collectData(agentId, data) {
    const record = this.drafts.get(agentId);
    if (!record) throw new Error(`Draft agent ${agentId} not found`);

    const agent = record.agent;
    if (data.location) agent.location = { ...agent.location, ...data.location };
    if (data.catalog) agent.catalog = [...agent.catalog, ...data.catalog];
    if (data.policies) agent.policies = { ...agent.policies, ...data.policies };
    if (data.paymentInfo) agent.paymentInfo = { ...agent.paymentInfo, ...data.paymentInfo };

    agent.status = 'COLLECTING';
    record.updatedAt = Date.now();
    return agent;
  }

  validateConfig(agent) {
    agent.status = 'VALIDATING';
    const errors = [];

    if (!agent.name || agent.name.trim().length === 0) errors.push('Business name is required');
    if (!agent.ownerUserId) errors.push('Owner user ID is required');
    if (!agent.catalog || agent.catalog.length === 0) errors.push('Catalog must have at least one product/service');

    if (errors.length > 0) {
      agent.status = 'COLLECTING';
      return { valid: false, errors };
    }

    return { valid: true, errors: [] };
  }

  activate(agentId) {
    const record = this.drafts.get(agentId);
    if (!record) throw new Error(`Draft agent ${agentId} not found`);

    const validation = this.validateConfig(record.agent);
    if (!validation.valid) {
      throw new Error(`Validation failed: ${validation.errors.join(', ')}`);
    }

    record.agent.status = 'ACTIVE';
    record.updatedAt = Date.now();
    return record.agent;
  }

  async cleanupExpiredDrafts(maxAgeMs = 48 * 60 * 60 * 1000) {
    const now = Date.now();
    let cleanedCount = 0;

    for (const [id, record] of this.drafts.entries()) {
      if (record.agent.status !== 'ACTIVE' && (now - record.updatedAt) > maxAgeMs) {
        this.drafts.delete(id);
        cleanedCount++;
      }
    }

    if (this.db) {
      const cutoff = now - maxAgeMs;
      await this.db.prepare(
        `DELETE FROM agents WHERE status != 'ACTIVE' AND updated_at < ?`
      ).bind(cutoff).run();
    }

    return { cleanedCount };
  }
}

// 21. The Cohort Engine
export class CohortEngine {
  constructor(dataMoat = []) {
    this.dataMoat = dataMoat;
  }

  compileCohort({ ruleBookCode, minK = 50, userConsent = false, queryFn = () => true }) {
    if (!userConsent) {
      return {
        compiled: false,
        reason: 'User consent required for Cohort compilation. User is never worse off for declining.'
      };
    }

    const matchingRecords = this.dataMoat.filter(record => record.ruleBookCode === ruleBookCode && queryFn(record));
    if (matchingRecords.length < minK) {
      return {
        compiled: false,
        kAnonymous: false,
        count: matchingRecords.length,
        minKRequired: minK,
        reason: `k-anonymity threshold not met (${matchingRecords.length}/${minK}). Synthesis halted to protect individual privacy.`
      };
    }

    // Strip any identifiers; read from Data Moat only
    const aggregatedInsights = matchingRecords.map(r => ({
      category: r.category,
      pattern: r.pattern,
      outcomeMetric: r.outcomeMetric
    }));

    return {
      compiled: true,
      kAnonymous: true,
      count: matchingRecords.length,
      insights: aggregatedInsights
    };
  }
}

// 22. The Economy Layer
export class EconomyLayer {
  constructor(dataMoat = []) {
    this.dataMoat = dataMoat;
  }

  synthesizeSectorInfrastructure({ sectorCode, userConsent = false }) {
    if (!userConsent) {
      return { active: false, reason: 'Consent required. Reads from Data Moat only, never touches individual Passports.' };
    }
    const sectorEvents = this.dataMoat.filter(e => e.sectorCode === sectorCode);
    return {
      active: true,
      sectorCode,
      infrastructureType: 'SECTOR_INFRASTRUCTURE',
      sampleSize: sectorEvents.length,
      timestamp: Date.now()
    };
  }
}

// 23. The Protocol Layer
export class ProtocolLayer {
  static getProtocolSpecification() {
    return Object.freeze({
      protocol: 'mrAI-Agent-Protocol',
      version: '1.0.0',
      foundation: 'Open Standard (like TCP/IP)',
      containsUserData: false,
      schemas: {
        card: ['COMPLAINT', 'TRIGGER', 'MEMORY', 'TOOLS', 'UNTIL'],
        ruleBook: ['25-standard-fields', '7-approved-defaults', '3-cohort-fields'],
        frame: 'Understand -> Locate -> Prepare -> Track'
      }
    });
  }
}

// 24. The Security Posture Engine
export class SecurityPostureEngine {
  static getSecurityArchitecture() {
    return Object.freeze({
      infrastructure: 'Cloudflare edge Workers + isolated Durable Objects (UserPassportDO) + R2 Vaults',
      boundaries: ['No advice ever', 'No partnerships needed'],
      protectionLevels: ['Worker-level ownership checks', 'Per-Passport rate limits', 'Consent-gated access', 'Prompt injection defence'],
      statement: "mrAI runs on Cloudflare's edge, not on our own servers. Each user's memory lives in their own isolated Durable Object (Passport), encrypted in their own Vault. There is no central database of user memories to breach. Cloudflare provides DDoS, WAF, and bot protection at the edge. Application-level protection — ownership checks, rate limits, consent-gated access, prompt injection defence, and the two boundaries (no advice, no partnerships) — is enforced in every Worker."
    });
  }
}
