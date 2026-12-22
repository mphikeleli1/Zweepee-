import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfessionalExternalToolGateway } from '../src/core/profession/professionalExternalToolGateway.js';
import { createProfessionalToolRegistry } from '../src/core/profession/professionalToolRegistry.js';

const fixture = ({ readOnly = true, requiresApproval = false, authorize = undefined } = {}) => {
  const calls = [];
  const provider = {
    async getConnectionStatus({ actorId }) {
      return { connected: actorId === 'actor-1', status: actorId === 'actor-1' ? 'CONNECTED' : 'NOT_CONNECTED' };
    },
    async listTools() {
      return [{ toolId: 'calendar.list', name: 'List calendar events', description: 'Read events',
        readOnly, requiresApproval, category: 'CALENDAR' }];
    },
    async invoke(input) {
      calls.push(input);
      return { ok: true, data: { events: [{ id: 'event-1' }] }, receipt: 'provider-receipt-1' };
    }
  };
  const gateway = createProfessionalExternalToolGateway({
    providers: { calendar: provider },
    authorizeAction: authorize === undefined ? (async ({ actorId, providerId, toolId }) => ({
      ok: true, actorId, providerId, toolId, authorizationReceipt: 'auth-receipt-1',
      approvalGranted: false
    })) : authorize
  });
  const nativeTools = {
    list: () => [],
    run: () => ({ ok: false, code: 'NOT_NATIVE' })
  };
  return { gateway, registry: createProfessionalToolRegistry({ nativeTools, externalTools: gateway }), calls };
};

test('external tool discovery is actor-scoped and exposes only connected tools', async () => {
  const { registry } = fixture();
  const connected = await registry.list({ actorId: 'actor-1' });
  assert.equal(connected.ok, true);
  assert.equal(connected.tools.length, 1);
  assert.equal(connected.tools[0].providerId, 'calendar');
  const other = await registry.list({ actorId: 'actor-2' });
  assert.equal(other.ok, true);
  assert.equal(other.tools.length, 0);
});

test('read-only external tools require server-side authorization and return provider receipts', async () => {
  const { registry, calls } = fixture();
  const result = await registry.run({
    actorId: 'actor-1', providerId: 'calendar', toolId: 'calendar.list',
    input: { from: '2026-12-22', to: '2026-12-23' }
  });
  assert.equal(result.ok, true);
  assert.equal(result.providerReceipt, 'provider-receipt-1');
  assert.equal(result.authorizationReceipt, 'auth-receipt-1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].actorId, 'actor-1');
});

test('external write tools cannot proceed without trusted approval', async () => {
  const { registry, calls } = fixture({ readOnly: false, requiresApproval: true });
  const result = await registry.run({
    actorId: 'actor-1', providerId: 'calendar', toolId: 'calendar.list',
    input: { operation: 'delete' }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PROFESSIONAL_EXTERNAL_TOOL_PERMISSION_OR_APPROVAL_REQUIRED');
  assert.equal(calls.length, 0);
});

test('external tools fail closed when server-side authorization is unavailable', async () => {
  const { registry, calls } = fixture({ authorize: null });
  const result = await registry.run({
    actorId: 'actor-1', providerId: 'calendar', toolId: 'calendar.list', input: {}
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PROFESSIONAL_EXTERNAL_TOOL_AUTHORIZATION_NOT_CONFIGURED');
  assert.equal(calls.length, 0);
});
