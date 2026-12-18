const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isCents = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 1000000000000;
const isText = (value, max = 500) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
const hasOnlyKeys = (value, allowed) => isRecord(value) && Object.keys(value).every(key => allowed.includes(key));

function validateToolCall(name, args) {
  if (!isRecord(args)) return 'arguments must be an object';
  const contracts = {
    discover_supply_demand: {
      allowed: ['query', 'vertical', 'maxBudgetCents'],
      required: ['query'],
      validate: value => isText(value.query, 500) &&
        (value.vertical === undefined || ['COMMERCE', 'JOBS', 'PROPERTY', 'TRAVEL', 'BUNDLE'].includes(value.vertical)) &&
        (value.maxBudgetCents === undefined || isCents(value.maxBudgetCents))
    },
    post_supply_offer: {
      allowed: ['agentId', 'itemName', 'askingPriceCents', 'category'],
      required: ['agentId', 'itemName', 'askingPriceCents'],
      validate: value => isText(value.agentId, 120) && isText(value.itemName, 200) &&
        isCents(value.askingPriceCents) &&
        (value.category === undefined || isText(value.category, 80))
    },
    negotiate_a2a_deal: {
      allowed: ['buyerMaxCents', 'askingPriceCents', 'sellerMinCents'],
      required: ['buyerMaxCents', 'askingPriceCents', 'sellerMinCents'],
      validate: value => isCents(value.buyerMaxCents) && isCents(value.askingPriceCents) &&
        isCents(value.sellerMinCents) && value.sellerMinCents <= value.askingPriceCents
    },
    request_transaction_checkout: {
      allowed: ['buyerAgentId', 'sellerAgentId', 'agreedPriceCents', 'itemDescription'],
      required: ['buyerAgentId', 'sellerAgentId', 'agreedPriceCents'],
      validate: value => isText(value.buyerAgentId, 120) && isText(value.sellerAgentId, 120) &&
        isCents(value.agreedPriceCents) &&
        (value.itemDescription === undefined || isText(value.itemDescription, 200))
    }
  };
  const contract = contracts[name];
  if (!contract) return null;
  if (!hasOnlyKeys(args, contract.allowed)) return 'arguments contain unsupported fields';
  if (contract.required.some(key => args[key] === undefined)) return 'required arguments are missing';
  if (!contract.validate(args)) return 'arguments do not satisfy the tool contract';
  return null;
}

/**
 * Open Model Context Protocol (MCP) Server Adapter for myAI™
 * Provides JSON-RPC 2.0 endpoints for external AI agents (Meta AI, Claude/Anthropic, OpenAI, Google A2A, Mastra)
 * to discover supply/demand, negotiate A2A deals, and trigger secure Paystack escrow checkouts.
 */

export class MCPServerAdapter {
  constructor(matchingEngine, p2pEngine, a2aEngine) {
    this.matchingEngine = matchingEngine;
    this.p2pEngine = p2pEngine;
    this.a2aEngine = a2aEngine;
  }

  /**
   * Returns standard MCP Tool Definitions (`tools/list`)
   */
  getToolDefinitions() {
    return [
      {
        name: 'discover_supply_demand',
        description: 'Exposes myAI zero-ad-bias matching engine to external agents across Jobs, Property, Travel, and Commerce.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', minLength: 1, maxLength: 500, description: 'Search intent query' },
            vertical: { type: 'string', enum: ['COMMERCE', 'JOBS', 'PROPERTY', 'TRAVEL', 'BUNDLE'] },
            maxBudgetCents: { type: 'integer', minimum: 0, maximum: 1000000000000, description: 'Budget limit in Rand cents' }
          },
          required: ['query'],
          additionalProperties: false
        }
      },
      {
        name: 'post_supply_offer',
        description: 'Reserved tool. Offer registration is not implemented; calls create no offer.',
        inputSchema: {
          type: 'object',
          properties: {
            agentId: { type: 'string', minLength: 1, maxLength: 120 },
            itemName: { type: 'string', minLength: 1, maxLength: 200 },
            askingPriceCents: { type: 'integer', minimum: 0, maximum: 1000000000000 },
            category: { type: 'string', minLength: 1, maxLength: 80 }
          },
          required: ['agentId', 'itemName', 'askingPriceCents'],
          additionalProperties: false
        }
      },
      {
        name: 'negotiate_a2a_deal',
        description: 'Calculates a non-binding price proposal within supplied limits; no party agreement or transaction is created.',
        inputSchema: {
          type: 'object',
          properties: {
            buyerMaxCents: { type: 'integer', minimum: 0, maximum: 1000000000000 },
            askingPriceCents: { type: 'integer', minimum: 0, maximum: 1000000000000 },
            sellerMinCents: { type: 'integer', minimum: 0, maximum: 1000000000000 }
          },
          required: ['buyerMaxCents', 'askingPriceCents', 'sellerMinCents'],
          additionalProperties: false
        }
      },
      {
        name: 'request_transaction_checkout',
        description: 'Reserved tool. Checkout is not implemented; calls create no transaction.',
        inputSchema: {
          type: 'object',
          properties: {
            buyerAgentId: { type: 'string', minLength: 1, maxLength: 120 },
            sellerAgentId: { type: 'string', minLength: 1, maxLength: 120 },
            agreedPriceCents: { type: 'integer', minimum: 0, maximum: 1000000000000 },
            itemDescription: { type: 'string', minLength: 1, maxLength: 200 }
          },
          required: ['buyerAgentId', 'sellerAgentId', 'agreedPriceCents'],
          additionalProperties: false
        }
      }
    ];
  }

  /**
   * Handles incoming MCP JSON-RPC 2.0 requests
   */
  async handleJSONRPCRequest(rpcBody) {
    const { jsonrpc, id, method, params } = rpcBody || {};

    if (jsonrpc !== '2.0') {
      return { jsonrpc: '2.0', id: id || null, error: { code: -32600, message: 'Invalid Request: jsonrpc must be "2.0"' } };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: this.getToolDefinitions()
        }
      };
    }

    if (method === 'tools/call') {
      if (!isRecord(params) || !hasOnlyKeys(params, ['name', 'arguments', '_meta']) ||
          (params?._meta !== undefined && !isRecord(params._meta)) ||
          typeof params.name !== 'string' || !params.name.trim()) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params: tool name and arguments are required.' } };
      }
      const { name, arguments: args } = params;
      const validationError = validateToolCall(name, args);
      if (validationError) {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params: ' + validationError + '.' } };
      }

      if (name === 'discover_supply_demand') {
        const matches = this.matchingEngine.matchMultiDimensional({
          queryText: args?.query,
          filters: { vertical: args?.vertical, maxBudgetCents: args?.maxBudgetCents }
        });

        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  status: 'SUCCESS',
                  networkNode: 'myai_v25_open_node',
                  zeroAdBias: true,
                  vertical: matches.vertical,
                  matchedCount: matches.matched.length,
                  results: matches.matched
                })
              }
            ]
          }
        };
      }

      if (name === 'post_supply_offer') {
        return {
          jsonrpc: '2.0', id,
          error: { code: -32004, message: 'OFFER_REGISTRATION_NOT_IMPLEMENTED: no persistent offer store is configured; no offer was created.' }
        };
      }

      if (name === 'negotiate_a2a_deal') {
        const calculation = this.a2aEngine.negotiatePrice({
          buyerMaxCents: args?.buyerMaxCents,
          askingPriceCents: args?.askingPriceCents,
          sellerMinCents: args?.sellerMinCents
        });
        const result = {
          status: 'PRICE_PROPOSAL_ONLY',
          proposedPriceCents: calculation?.agreedPriceCents ?? calculation?.bestCounterCents ?? null,
          withinSuppliedLimits: calculation?.agreed === true,
          bindingAgreement: false,
          transactionCreated: false,
          requiresHumanApprovalGate: true,
          notice: calculation?.notice || 'A non-binding price calculation was produced. No agreement or transaction was created.'
        };

        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(result)
              }
            ]
          }
        };
      }

      if (name === 'request_transaction_checkout') {
        return { jsonrpc: '2.0', id, error: { code: -32005, message: 'CHECKOUT_NOT_IMPLEMENTED: no payment or escrow transaction was created.' } };
      }

      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: Tool ${name} is unknown.` } };
    }

    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Procedure ${method} not found.` } };
  }
}
