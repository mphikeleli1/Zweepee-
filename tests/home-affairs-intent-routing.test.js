import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOrchestrationRoute } from '../src/intentLayer.js';
import { getRuleBookFlow } from '../src/lib/ruleBookRegistry.js';

test('a visa request resolves to the registered Home Affairs journey', () => {
  const route = resolveOrchestrationRoute('GOV_APPLICATION', 'I need a visa', {});

  assert.equal(route?.dispatch, 'HOME_AFFAIRS_FLOW');
  assert.equal(route?.ruleBookId, 'HOME_AFFAIRS');
  assert.equal(route?.destinationId, 'HOME_AFFAIRS');
  assert.ok(getRuleBookFlow('HOME_AFFAIRS'));
});

test('a Home Affairs single request has a deterministic dispatch handler', () => {
  const route = resolveOrchestrationRoute('GOV_APPLICATION', 'I need a visa', {});

  assert.ok(route?.dispatch);
  assert.notEqual(route.dispatch, 'SESSION_DISPATCH');
  assert.equal(route.availability, 'CONNECTED');
});
