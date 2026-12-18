const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value, max = 500) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
const isCents = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 1000000000000;
const ALLOWED_FIELDS = ['protocol', 'senderAgentId', 'action', 'query', 'maxBudgetCents', 'userLocation'];

function validateExternalTask(request) {
  if (!isRecord(request) || Object.keys(request).some(key => !ALLOWED_FIELDS.includes(key))) {
    return 'request must be an object containing only supported task fields';
  }
  if (!isText(request.senderAgentId, 120)) return 'senderAgentId is required';
  if (request.protocol !== undefined && !isText(request.protocol, 80)) return 'protocol is invalid';
  if (request.userLocation !== undefined && !isText(request.userLocation, 160)) return 'userLocation is invalid';
  if (request.maxBudgetCents !== undefined && !isCents(request.maxBudgetCents)) return 'maxBudgetCents is invalid';
  if (request.action === 'DISCOVER_OR_MATCH') {
    if (!isText(request.query, 500)) return 'query is required for DISCOVER_OR_MATCH';
    return null;
  }
  if (request.action === 'PROPOSE_DEAL') {
    if (request.query !== undefined && !isText(request.query, 500)) return 'query is invalid';
    return null;
  }
  return 'action is not supported';
}

/**
 * External Agent Interoperability Protocol Adapter
 * Connects myAI agents with Google A2A, Meta Agent Ecosystem, and Open Agent Protocols.
 */

export class ExternalAgentInteropAdapter {
  constructor(matchingEngine) {
    this.matchingEngine = matchingEngine;
  }

  /**
   * Universal External Agent Protocol Message Dispatcher
   */
  async handleExternalAgentQuery(externalRequest) {
    const validationError = validateExternalTask(externalRequest);
    if (validationError) {
      return { status: 'INVALID_REQUEST', code: 'MACHINE_TASK_CONTRACT_REJECTED', message: validationError };
    }
    const { protocol, senderAgentId, action, query, maxBudgetCents, userLocation } = externalRequest;

    if (action === 'DISCOVER_OR_MATCH') {
      const matches = this.matchingEngine.match({
        queryText: query,
        maxBudgetCents,
        userLocation
      });

      return {
        protocol: protocol || 'OPEN_AGENT_PROTOCOL_V1',
        senderAgentId,
        myaiAgentId: 'myai_network_node',
        status: 'SUCCESS',
        zeroAdBias: true,
        matches: matches.map(m => ({
          sellerAgentId: m.sellerAgent.id,
          sellerName: m.sellerAgent.name,
          itemName: m.item.name,
          priceCents: m.priceCents,
          reputationScore: m.reputation
        }))
      };
    }

    if (action === 'PROPOSE_DEAL') {
      return {
        protocol: protocol || 'OPEN_AGENT_PROTOCOL_V1',
        senderAgentId,
        status: 'PROPOSAL_PREVIEW_ONLY',
        proposalRecorded: false,
        transactionCreated: false,
        requiresHumanApprovalGate: true,
        approvalNotice: 'This is only a preview. No proposal was recorded and no transaction was created. The sender must be identity-bound and the exact proposal must be approved through mrAI before any consequential action.'
      };
    }

    return { status: 'UNSUPPORTED_ACTION' };
  }
}
