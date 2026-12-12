/**
 * Open Model Context Protocol (MCP) Server Adapter for myAI™
 * Provides JSON-RPC 2.0 discovery and price-negotiation endpoints for external agents.
 * Offer registration and payment/escrow checkout remain disabled until their persistent
 * stores and provider integrations are connected.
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
        description: 'Searches connected, verified inventory only. Empty or unconnected verticals return NO_VERIFIED_MATCHES; no demo records are created.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search intent query' },
            vertical: { type: 'string', description: 'COMMERCE | JOBS | PROPERTY | TRAVEL | BUNDLE' },
            maxBudgetCents: { type: 'number', description: 'Budget limit in Rand cents' }
          },
          required: ['query']
        }
      },
      {
        name: 'post_supply_offer',
        description: 'Offer registration is not implemented; this tool returns an explicit error and stores no offer.',
        inputSchema: {
          type: 'object',
          properties: {
            agentId: { type: 'string' },
            itemName: { type: 'string' },
            askingPriceCents: { type: 'number' },
            category: { type: 'string' }
          },
          required: ['agentId', 'itemName', 'askingPriceCents']
        }
      },
      {
        name: 'negotiate_a2a_deal',
        description: 'Calculates a proposal within stated limits only. Both buyer and seller must explicitly approve; no deal or transaction is executed.',
        inputSchema: {
          type: 'object',
          properties: {
            buyerMaxCents: { type: 'number' },
            askingPriceCents: { type: 'number' },
            sellerMinCents: { type: 'number' }
          },
          required: ['buyerMaxCents', 'askingPriceCents', 'sellerMinCents']
        }
      },
      {
        name: 'request_transaction_checkout',
        description: 'Checkout is not implemented; this tool creates no payment, escrow hold or authorization.',
        inputSchema: {
          type: 'object',
          properties: {
            buyerAgentId: { type: 'string' },
            sellerAgentId: { type: 'string' },
            agreedPriceCents: { type: 'number' },
            itemDescription: { type: 'string' }
          },
          required: ['buyerAgentId', 'sellerAgentId', 'agreedPriceCents']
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
      const { name, arguments: args } = params || {};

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
                  status: matches.status || (matches.matched.length ? 'SUCCESS' : 'NO_VERIFIED_MATCHES'),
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
        const result = this.a2aEngine.negotiatePrice({
          buyerMaxCents: args?.buyerMaxCents,
          askingPriceCents: args?.askingPriceCents,
          sellerMinCents: args?.sellerMinCents
        });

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
