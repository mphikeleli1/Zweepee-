import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROFESSIONAL_TOOL_CATALOG,
  getProfessionalToolRecommendations,
  buildProfessionalToolConnectionProposal,
  createProfessionalConnectorRegistry
} from '../src/core/integrations/professionalToolRegistry.js';
import { PROFESSIONAL_OPERATING_PROFILES } from '../src/core/planning/professionalOperatingProfiles.js';

test('every professional operating profile can discover optional professional tools', () => {
  assert.ok(PROFESSIONAL_TOOL_CATALOG.length >= 10);
  for (const profile of PROFESSIONAL_OPERATING_PROFILES) {
    const result = getProfessionalToolRecommendations(profile.id);
    assert.equal(result.ok, true, profile.id);
    assert.ok(result.tools.length > 0, profile.id);
    assert.ok(result.tools.every((tool) => tool.implementationStatus === 'DISCOVERY_REQUIRED'), profile.id);
  }
});

test('tool connection proposals require explicit selection and never claim a live connection', () => {
  const proposal = buildProfessionalToolConnectionProposal({
    profileId: 'geology_geoscience_practice',
    selectedToolIds: ['arcgis', 'qgis']
  });
  assert.equal(proposal.ok, true);
  assert.equal(proposal.mode, 'PROPOSAL_ONLY');
  assert.equal(proposal.externalActionsPerformed, false);
  assert.ok(proposal.selected.every((item) => item.status === 'NOT_CONNECTED'));
  assert.equal(buildProfessionalToolConnectionProposal({
    profileId: 'geology_geoscience_practice', selectedToolIds: ['sage_accounting']
  }).code, 'TOOL_NOT_RECOMMENDED_FOR_PROFILE');
  assert.equal(buildProfessionalToolConnectionProposal({
    profileId: 'geology_geoscience_practice', selectedToolIds: ['arcgis', 'arcgis']
  }).code, 'INVALID_TOOL_SELECTION');
});

test('connector registry fails closed when no real adapter is registered', () => {
  const registry = createProfessionalConnectorRegistry();
  assert.equal(registry.resolveAction({
    actorId: 'actor-1', connectorId: 'arcgis', actionId: 'maps.read',
    resourceId: 'project-1', grantedPermissions: ['maps.read']
  }).code, 'CONNECTOR_ADAPTER_NOT_IMPLEMENTED');
});

test('connector reads require actor-bound connection and exact user-granted permission', () => {
  const adapter = { execute: async () => ({ ok: true }) };
  const connections = { arcgis: {
    actorId: 'actor-1', status: 'CONNECTED', grantedPermissions: ['maps.read']
  } };
  const registry = createProfessionalConnectorRegistry({ adapters: { arcgis: adapter }, connections });
  const allowed = registry.resolveAction({
    actorId: 'actor-1', connectorId: 'arcgis', actionId: 'maps.read',
    resourceId: 'project-1', grantedPermissions: ['maps.read']
  });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.adapter, adapter);
  assert.equal(registry.resolveAction({
    actorId: 'actor-2', connectorId: 'arcgis', actionId: 'maps.read',
    resourceId: 'project-1', grantedPermissions: ['maps.read']
  }).code, 'CONNECTOR_NOT_CONNECTED_FOR_ACTOR');
  assert.equal(registry.resolveAction({
    actorId: 'actor-1', connectorId: 'arcgis', actionId: 'maps.read',
    resourceId: 'project-1', grantedPermissions: []
  }).code, 'CONNECTOR_PERMISSION_NOT_GRANTED');
});

test('connector writes require approval bound to actor, connector, action and resource', () => {
  const adapter = { execute: async () => ({ ok: true }) };
  const connections = { arcgis: {
    actorId: 'actor-1', status: 'CONNECTED', grantedPermissions: ['layers.publish']
  } };
  const registry = createProfessionalConnectorRegistry({ adapters: { arcgis: adapter }, connections });
  const base = {
    actorId: 'actor-1', connectorId: 'arcgis', actionId: 'layers.publish',
    resourceId: 'project-1', grantedPermissions: ['layers.publish']
  };
  assert.equal(registry.resolveAction(base).code, 'CONNECTOR_ACTION_APPROVAL_REQUIRED');
  const approval = {
    status: 'APPROVED', actorId: 'actor-1', connectorId: 'arcgis',
    actionId: 'layers.publish', resourceId: 'project-1',
    expiresAt: Date.now() + 60_000
  };
  assert.equal(registry.resolveAction({ ...base, approval }).ok, true);
  assert.equal(registry.resolveAction({ ...base, approval: { ...approval, resourceId: 'another-project' } }).code,
    'CONNECTOR_ACTION_APPROVAL_REQUIRED');
  assert.equal(registry.resolveAction({ ...base, approval: { ...approval, actorId: 'actor-2' } }).code,
    'CONNECTOR_ACTION_APPROVAL_REQUIRED');
});

test('invalid connector adapter registrations are rejected', () => {
  assert.throws(() => createProfessionalConnectorRegistry({
    adapters: { unknown_provider: { execute: async () => ({ ok: true }) } }
  }), /Unknown or invalid/);
});
