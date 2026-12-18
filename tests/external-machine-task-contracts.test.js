import test from 'node:test';
import assert from 'node:assert/strict';
import { MCPServerAdapter } from '../src/network/mcpServer.js';
import { ExternalAgentInteropAdapter } from '../src/network/interop.js';

test('MCP rejects malformed or expanded tool arguments before calling an adapter', async () => {
  let discoveryCalls = 0;
  const matching = {
    matchMultiDimensional() {
      discoveryCalls += 1;
      return { vertical: 'JOBS', matched: [] };
    }
  };
  const mcp = new MCPServerAdapter(matching, {}, { negotiatePrice: () => ({ agreed: true }) });
  const invalid = [
    { query: 'find a job', unexpected: true },
    { query: 'find a job', vertical: 'MEDICAL' },
    { query: 'find a job', maxBudgetCents: 1.5 },
    { query: '   ' },
    null
  ];
  for (const args of invalid) {
    const result = await mcp.handleJSONRPCRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'discover_supply_demand', arguments: args }
    });
    assert.equal(result.error?.code, -32602);
  }
  assert.equal(discoveryCalls, 0);
});

test('MCP accepts a valid structured discovery task and rejects invalid negotiation bounds', async () => {
  let discoveryCalls = 0;
  let negotiationCalls = 0;
  const mcp = new MCPServerAdapter({
    matchMultiDimensional(input) {
      discoveryCalls += 1;
      assert.equal(input.queryText, '11 cashiers Midrand');
      assert.equal(input.filters.vertical, 'JOBS');
      return { vertical: 'JOBS', matched: [] };
    }
  }, {}, {
    negotiatePrice() {
      negotiationCalls += 1;
      return { agreed: true, agreedPriceCents: 325000 };
    }
  });
  const discovery = await mcp.handleJSONRPCRequest({
    jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'discover_supply_demand', arguments: { query: '11 cashiers Midrand', vertical: 'JOBS', maxBudgetCents: 500000 }, _meta: { progressToken: 1 } }
  });
  assert.equal(discoveryCalls, 1);
  assert.equal(JSON.parse(discovery.result.content[0].text).status, 'SUCCESS');

  const invalidNegotiation = await mcp.handleJSONRPCRequest({
    jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'negotiate_a2a_deal', arguments: { buyerMaxCents: 330000, askingPriceCents: 300000, sellerMinCents: 320000 } }
  });
  assert.equal(invalidNegotiation.error?.code, -32602);
  assert.equal(negotiationCalls, 0);

  const validNegotiation = await mcp.handleJSONRPCRequest({
    jsonrpc: '2.0', id: 4, method: 'tools/call',
    params: { name: 'negotiate_a2a_deal', arguments: { buyerMaxCents: 330000, askingPriceCents: 350000, sellerMinCents: 320000 } }
  });
  assert.equal(negotiationCalls, 1);
  const proposal = JSON.parse(validNegotiation.result.content[0].text);
  assert.equal(proposal.status, 'PRICE_PROPOSAL_ONLY');
  assert.equal(proposal.proposedPriceCents, 325000);
  assert.equal(proposal.withinSuppliedLimits, true);
  assert.equal(proposal.bindingAgreement, false);
  assert.equal(proposal.transactionCreated, false);
  assert.equal(proposal.requiresHumanApprovalGate, true);
});

test('A2A rejects unsupported or malformed machine tasks before matching', async () => {
  let matchCalls = 0;
  const interop = new ExternalAgentInteropAdapter({
    match() {
      matchCalls += 1;
      return [];
    }
  });
  const invalid = [
    null,
    { senderAgentId: 'agent-1', action: 'DISCOVER_OR_MATCH' },
    { senderAgentId: 'agent-1', action: 'DISCOVER_OR_MATCH', query: 'jobs', surprise: true },
    { senderAgentId: 'agent-1', action: 'DISCOVER_OR_MATCH', query: 'jobs', maxBudgetCents: -1 },
    { senderAgentId: 'agent-1', action: 'DELETE_EVERYTHING' }
  ];
  for (const request of invalid) {
    const result = await interop.handleExternalAgentQuery(request);
    assert.equal(result.status, 'INVALID_REQUEST');
    assert.equal(result.code, 'MACHINE_TASK_CONTRACT_REJECTED');
  }
  assert.equal(matchCalls, 0);
});

test('A2A accepts a valid bounded discovery task without treating it as an untyped request', async () => {
  let received;
  const interop = new ExternalAgentInteropAdapter({
    match(input) {
      received = input;
      return [];
    }
  });
  const result = await interop.handleExternalAgentQuery({
    protocol: 'GOOGLE_A2A_V1',
    senderAgentId: 'agent-1',
    action: 'DISCOVER_OR_MATCH',
    query: 'Streetwise Two',
    maxBudgetCents: 25000,
    userLocation: 'Sandton'
  });
  assert.equal(result.status, 'SUCCESS');
  assert.equal(received.queryText, 'Streetwise Two');
  assert.equal(received.maxBudgetCents, 25000);
  assert.equal(received.userLocation, 'Sandton');
});


test('A2A deal proposal is explicitly preview-only and never claims persistence or execution', async () => {
  const interop = new ExternalAgentInteropAdapter({ match: () => [] });
  const result = await interop.handleExternalAgentQuery({
    senderAgentId: 'agent-1',
    action: 'PROPOSE_DEAL',
    query: 'Offer a delivery contract'
  });
  assert.equal(result.status, 'PROPOSAL_PREVIEW_ONLY');
  assert.equal(result.proposalRecorded, false);
  assert.equal(result.transactionCreated, false);
  assert.equal(result.requiresHumanApprovalGate, true);
  assert.match(result.approvalNotice, /only a preview/i);
  assert.match(result.approvalNotice, /signed in to their own mrAI account/i);
});
