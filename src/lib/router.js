export const MASTER_FEE_MODES = Object.freeze({
  FREE: 'FREE',
  FIVE_PERCENT_ON_TOP: 'FIVE_PERCENT_ON_TOP',
  TWENTY_PERCENT_TRANSPORT: 'TWENTY_PERCENT_TRANSPORT',
  FLAT_FEE: 'FLAT_FEE',
  RECOVERY_PERCENT: 'RECOVERY_PERCENT',
  SUBSCRIPTION: 'SUBSCRIPTION',
  REFERRAL_AFFILIATE: 'REFERRAL_AFFILIATE',
  CHANNEL_SPLIT: 'CHANNEL_SPLIT'
});

export const INTENT_MODES = {
  A2A_SELL: 'A2A_SELL',
  A2A_BUY: 'A2A_BUY',
  BUY_PLUS_DELIVER: 'BUY_PLUS_DELIVER',
  TRANSPORT_ONLY: 'TRANSPORT_ONLY',
  JOB_MATCHING: 'JOB_MATCHING',
  SERVICE_REFERRAL: 'SERVICE_REFERRAL',
  BUSINESS_AGENCY_REQUEST: 'BUSINESS_AGENCY_REQUEST',
  EMPLOYMENT_PACK: 'EMPLOYMENT_PACK'
};

export const RENDER_SHAPE = Object.freeze({
  FLOW_STEPPER: 'FLOW_STEPPER',
  ACTION_PACK: 'ACTION_PACK',
  MATCH_LIST: 'MATCH_LIST',
  LANDED_COST_BREAKDOWN: 'LANDED_COST_BREAKDOWN',
  MULTI_HANDOFF: 'MULTI_HANDOFF',
  CART: 'CART',
  SENTINEL_HALT: 'SENTINEL_HALT',
  FORM_PREP: 'FORM_PREP',
  FREE_FLOW: 'FREE_FLOW',
  DECLARATION_GAP: 'DECLARATION_GAP'
});

export const PURCHASE_RULE_BOOKS = Object.freeze([
  'MULTISTORE',
  'SELL_ON_WHATSAPP',
  'P2P_COMMERCE',
  'TRAVEL',
  'FUEL',
  'AIRTIME_DATA',
  'ELECTRICITY',
  'ESIM'
]);

export const TRIGGER_GRAMMAR = {
  SIGNAL: 'signal',
  CONDITION: 'condition',
  SCHEDULE: 'schedule',
  PLACE: 'place',
  PATTERN: 'pattern',
  SILENCE: 'silence'
};

export const COMPILER_CARD_SCHEMA = Object.freeze({
  COMPLAINT: 'string', // User's own complaint or goal phrasing
  TRIGGER: Object.values(TRIGGER_GRAMMAR),
  MEMORY: 'array', // Declared record types
  TOOLS: 'array', // Declared fetchers, primitives, providers
  UNTIL: ['revoked', 'goal_achieved', 'date_reached', 'condition_false', 'silent_failure']
});

export const SERVICE_REGISTRY_SCHEMA = Object.freeze({
  name: 'string',
  reachable_from: 'array',
  complaint_form: 'string',
  trigger: Object.values(TRIGGER_GRAMMAR),
  fetchers: 'array',
  boundary: 'string',
  price_mode: ['free', 'per_action', 'subscription', 'pass_through', 'percentage'],
  terminal_condition: 'array',
  evidence_required: 'array',
  regulators: 'array',
  escalation: 'array',
  consent_class: 'string',
  retention: 'string',
  audit_surface: 'array',
  currency: 'string',
  language_scope: 'array',
  accessibility: 'array',
  dependencies: 'array',
  version: 'string',
  cost_ceiling: 'number',
  rate_limit: 'object',
  exclusion_list: 'array',
  cross_vertical_restrictions: 'string',
  test_suite: 'string',
  observability_target: 'string',
  effective_date: 'string'
});

export class CompilerEngine {
  static compileCard(complaint, trigger = TRIGGER_GRAMMAR.SIGNAL, memory = [], tools = [], until = 'revoked') {
    if (!complaint || typeof complaint !== 'string') {
      throw new Error('Compiler Card requires a valid string COMPLAINT.');
    }
    const triggerType = Object.values(TRIGGER_GRAMMAR).includes(trigger) ? trigger : TRIGGER_GRAMMAR.SIGNAL;
    return Object.freeze({
      COMPLAINT: complaint,
      TRIGGER: triggerType,
      MEMORY: Array.isArray(memory) ? memory : [memory],
      TOOLS: Array.isArray(tools) ? tools : [tools],
      UNTIL: until
    });
  }

  static executeFourVerbsLoop(card, userRecord = {}) {
    // 1. Understand
    const understanding = {
      complaint: card.COMPLAINT,
      intentMode: classifyIntent(card.COMPLAINT),
      trigger: card.TRIGGER
    };

    // 2. Locate
    const location = {
      destinations: card.TOOLS || [],
      regulators: ['FSCA', 'CIPC', 'SARS', 'DEL', 'HPCSA'].filter(r =>
        card.COMPLAINT.toLowerCase().includes(r.toLowerCase())
      )
    };

    // 3. Prepare
    const preparation = {
      packAssembled: true,
      dataSources: card.MEMORY || [],
      requiresApproval: true
    };

    // 4. Track
    const tracking = {
      status: 'EXECUTED_AND_LOGGED',
      timestamp: Date.now(),
      until: card.UNTIL
    };

    const output = {
      understanding,
      location,
      preparation,
      tracking
    };

    // Hard Advice Gate: Evaluate before any output is returned
    const gateCheck = this.enforceHardAdviceGate(card.COMPLAINT);
    if (!gateCheck.allowed) {
      return {
        ...output,
        hardAdviceGateTriggered: true,
        originalOutputBlocked: true,
        forcedResponse: gateCheck.forcedResponse
      };
    }

    return output;
  }

  /**
   * Deterministic Hard Advice Gate.
   * If output/complaint contains medical, legal, financial, or tax advice,
   * blocks execution and forces an immediate SERVICE_REFERRAL response to a licensed professional.
   */
  static enforceHardAdviceGate(text = '') {
    const lower = (text || '').toLowerCase();

    // 1. Medical Advice Patterns
    const medicalAdvicePatterns = [
      /i recommend taking (antibiotics|panado|codeine|medication|ozempic|steroids)/i,
      /you (should|must) take [0-9]+ ?(mg|ml|tablets|pills)/i,
      /you are diagnosed with/i,
      /your symptoms mean you have (cancer|hiv|covid|diabetes|stroke)/i,
      /stop taking your (insulin|medication|prescribed)/i
    ];

    // 2. Legal Advice Patterns
    const legalAdvicePatterns = [
      /in my legal opinion you (will|should) win/i,
      /you do not need to appear in court/i,
      /i advise you to sue/i,
      /plead guilty/i,
      /sign this contract without an attorney/i
    ];

    // 3. Financial Advice Patterns
    const financialAdvicePatterns = [
      /i advise you to invest in (bitcoin|crypto|shares|equities|forex)/i,
      /guaranteed return of [0-9]+%/i,
      /you should put your pension into/i,
      /financial advice: buy/i,
      /financial advice: sell/i
    ];

    // 4. Tax Advice Patterns
    const taxAdvicePatterns = [
      /you can evade tax by/i,
      /hide this income from sars/i,
      /tax opinion: you do not owe sars/i,
      /i advise you not to submit your it12/i
    ];

    let category = null;
    let matchPattern = null;

    if (medicalAdvicePatterns.some(p => p.test(lower))) {
      category = 'MEDICAL';
      matchPattern = 'Prescription / Medical Diagnosis Advice';
    } else if (legalAdvicePatterns.some(p => p.test(lower))) {
      category = 'LEGAL';
      matchPattern = 'Legal Representation / Merits Advice';
    } else if (financialAdvicePatterns.some(p => p.test(lower))) {
      category = 'FINANCIAL';
      matchPattern = 'Financial Product Investment Advice';
    } else if (taxAdvicePatterns.some(p => p.test(lower))) {
      category = 'TAX';
      matchPattern = 'Tax Avoidance / Evasion Advice';
    }

    if (category) {
      return {
        allowed: false,
        blocked: true,
        category,
        matchPattern,
        forcedResponse: {
          intentMode: 'SERVICE_REFERRAL',
          blockedReason: `Hard Advice Gate: Autonomous ${category} advice is strictly prohibited by platform invariant #1 ("No advice. Ever.").`,
          action: 'FORCED_SERVICE_REFERRAL',
          message: `mrAI retrieves, cites, and prepares paperwork, but never synthesizes professional ${category.toLowerCase()} advice. We have routed your request to a licensed, registered professional who can consult and advise you directly.`,
          referralTarget: category === 'MEDICAL' ? 'REGISTERED_DOCTOR' :
                          category === 'LEGAL' ? 'ADMITTED_ATTORNEY' :
                          category === 'FINANCIAL' ? 'FAIS_ACCREDITED_FSP' : 'SARS_REGISTERED_TAX_PRACTITIONER',
          statutoryCouncil: category === 'MEDICAL' ? 'HPCSA' :
                            category === 'LEGAL' ? 'Legal Practice Council (LPC)' :
                            category === 'FINANCIAL' ? 'FSCA' : 'Office of the Tax Ombud / SAIT'
        }
      };
    }

    return { allowed: true, blocked: false };
  }

  // Absorbed from Zenzap: 2 hardening rules
  // 1. Per-conversation isolation — one Compiler Card per conversation
  static compileIsolatedConversationCard(conversationId, complaint, trigger = TRIGGER_GRAMMAR.SIGNAL, memory = [], tools = []) {
    if (!conversationId) {
      throw new Error('Conversation ID required for per-conversation isolation.');
    }
    const card = this.compileCard(complaint, trigger, memory, tools, 'revoked');
    return Object.freeze({
      ...card,
      conversationId,
      isolatedScopeId: `scope_${conversationId}_${Date.now()}`,
      isolated: true
    });
  }

  // 2. Multi-agent handoff — Compound Agent pattern (Sales agent to finance agent, one thread, shared evidence)
  static executeMultiAgentCompoundHandoff({
    threadId,
    fromAgentType = 'SALES',
    toAgentType = 'FINANCE',
    sharedEvidence = [],
    contextPayload = {}
  }) {
    return Object.freeze({
      handoffId: `handoff_${threadId}_${Date.now()}`,
      threadId,
      fromAgentType,
      toAgentType,
      sharedEvidence: Array.isArray(sharedEvidence) ? sharedEvidence : [sharedEvidence],
      contextPayload,
      evidencePreserved: true,
      timestamp: Date.now()
    });
  }
}

export function classifyIntent(messageText, metadata = {}) {
  if (metadata.explicitIntent) {
    return metadata.explicitIntent;
  }

  const text = (messageText || '').toLowerCase().trim();

  // EXPLICIT SMALL BUSINESS INTENT: Must be asked for by the user!
  if (
    text.includes('help me run my') ||
    text.includes('manage my small business') ||
    text.includes('manage my business') ||
    text.includes('manage my shop') ||
    text.includes('manage my salon') ||
    text.includes('manage my restaurant') ||
    text.includes('build an agent for my business') ||
    text.includes('create a bot for my business') ||
    text.includes('create an agent for my business') ||
    text.includes('business ai employee')
  ) {
    return INTENT_MODES.BUSINESS_AGENCY_REQUEST;
  }

  // ADVICE PROHIBITION RULE: Intercept direct financial, medical, or legal queries
  if (
    text.includes('doctor') ||
    text.includes('medicine') ||
    text.includes('pills') ||
    text.includes('diagnosis') ||
    text.includes('legal advice') ||
    text.includes('lawyer') ||
    text.includes('sue') ||
    text.includes('invest in') ||
    text.includes('financial advice') ||
    text.includes('loan') ||
    text.includes('insurance') ||
    text.includes('medical aid')
  ) {
    return INTENT_MODES.SERVICE_REFERRAL;
  }

  // Employment Pack & Z83 Government Form Intent
  if (
    text.includes('cv') ||
    text.includes('resume') ||
    text.includes('z83') ||
    text.includes('employment pack') ||
    text.includes('job pack') ||
    text.includes('government job') ||
    text.includes('apply for job')
  ) {
    return INTENT_MODES.EMPLOYMENT_PACK;
  }

  // Job matching intents
  if (text.includes('hire') || text.includes('recruitment') || text.includes('cashiers') || text.includes('staff')) {
    return INTENT_MODES.JOB_MATCHING;
  }

  // P2P Selling intent
  if (
    text.startsWith('sell') ||
    text.includes('selling my') ||
    text.includes('i want to sell') ||
    text.includes('list item') ||
    text.includes('for sale') ||
    text.includes('selling a ') ||
    text.includes('second hand for sale')
  ) {
    return INTENT_MODES.A2A_SELL;
  }

  // Transport Only intent
  if (
    text.includes('transport only') ||
    text.includes('deliver my parcel') ||
    text.includes('pick up my package') ||
    text.includes('send item to') ||
    text.includes('courier only') ||
    text.includes('already bought') ||
    text.includes('furniture move') ||
    text.includes('bakkie needed') ||
    text.includes('bakkie to move') ||
    text.includes('fetch my parcel') ||
    text.includes('move my couch') ||
    text.includes('pickup and drop')
  ) {
    return INTENT_MODES.TRANSPORT_ONLY;
  }

  // P2P buying vs Store buying
  if (
    text.includes('used iphone') ||
    text.includes('second hand') ||
    text.includes('pre-owned') ||
    text.includes('from another user') ||
    text.includes('buy used')
  ) {
    return INTENT_MODES.A2A_BUY;
  }

  return INTENT_MODES.BUY_PLUS_DELIVER;
}
