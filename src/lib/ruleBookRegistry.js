/**
 * Canonical registry of executable deterministic Rule Book flows.
 * A Rule Book is discoverable only when its actual flow module is registered here.
 * Descriptive/marketing declarations elsewhere are not executable capabilities.
 */
import { NSFAS } from './nsfasRuleBook.js';
import { QUOTE } from './quoteRuleBook.js';
import { TRADES } from './tradesRuleBook.js';
import { HOME_AFFAIRS } from './homeAffairsRuleBook.js';
import { ACCOMMODATION } from './accommodationRuleBook.js';

export const RULEBOOK_FLOW_REGISTRY = Object.freeze({
  NSFAS,
  QUOTE,
  TRADES,
  HOME_AFFAIRS,
  ACCOMMODATION
});

export function getRuleBookFlow(id) {
  return typeof id === 'string' ? RULEBOOK_FLOW_REGISTRY[id] || null : null;
}

export function listRuleBookFlows() {
  return Object.values(RULEBOOK_FLOW_REGISTRY).map((flow) => ({
    id: flow.id,
    executable: true
  }));
}
