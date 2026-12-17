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
  version: 'string'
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

    // 4. Track honestly. This compiler helper only prepares metadata; it does
    // not persist a journey, contact a provider, or execute an external action.
    const tracking = {
      status: 'PREPARATION_READY_NOT_EXECUTED',
      tracked: false,
      externalActionExecuted: false,
      requiresApproval: true,
      timestamp: Date.now(),
      until: card.UNTIL
    };

    return {
      understanding,
      location,
      preparation,
      tracking
    };
  }
}

/**
 * Compatibility helper for explicit, already-authorised intent metadata only.
 * Natural-language intent discovery belongs exclusively to Core 2.0.
 */
export function classifyIntent(_messageText, metadata = {}) {
  return metadata.explicitIntent || null;
}
