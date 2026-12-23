import { hasProviderAdapterContract } from '../execution/providerAdapterContract.js';

/**
 * Actor-scoped gateway for external professional tools.
 *
 * Providers own OAuth/API credentials and connection lifecycle. Core owns the
 * tool allowlist, actor binding and permission/approval gate. No provider is
 * considered connected merely because it is registered here.
 */

const fail = (code) => ({ ok: false, code });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const clean = (value, max = 120) =>
  typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null;

function safeDescriptor(providerId, descriptor) {
  if (!isRecord(descriptor) || !clean(descriptor.toolId, 160) ||
      !clean(descriptor.name, 180) ||
      typeof descriptor.readOnly !== 'boolean' ||
      typeof descriptor.requiresApproval !== 'boolean') return null;
  return Object.freeze({
    providerId,
    toolId: descriptor.toolId,
    name: descriptor.name,
    description: clean(descriptor.description, 1000) || '',
    readOnly: descriptor.readOnly,
    requiresApproval: descriptor.requiresApproval,
    category: clean(descriptor.category, 80) || 'GENERAL',
    kind: 'CONNECTED_EXTERNAL',
    availability: 'CONNECTION_CHECKED'
  });
}

export function createProfessionalExternalToolGateway({
  providers = {}, authorizeAction = null
} = {}) {
  if (!isRecord(providers)) throw new TypeError('External professional tool providers must be a map');
  for (const [providerId, provider] of Object.entries(providers)) {
    if (!clean(providerId, 100) ||
        !hasProviderAdapterContract(provider, ['getConnectionStatus', 'listTools', 'invoke'], { requireProviderId: false })) {
      throw new TypeError('External professional tool provider contract is incomplete: ' + providerId);
    }
  }

  return Object.freeze({
    async listAvailableTools({ actorId } = {}) {
      if (!clean(actorId, 160)) return fail('PROFESSIONAL_TOOL_ACTOR_REQUIRED');
      const available = [];
      const connectionStates = [];
      for (const [providerId, provider] of Object.entries(providers)) {
        let status;
        try {
          status = await provider.getConnectionStatus({ actorId });
        } catch (_) {
          connectionStates.push({ providerId, status: 'STATUS_UNAVAILABLE' });
          continue;
        }
        if (!isRecord(status) || status.connected !== true) {
          connectionStates.push({
            providerId,
            status: isRecord(status) && clean(status.status, 80) ? status.status : 'NOT_CONNECTED'
          });
          continue;
        }
        let tools;
        try {
          tools = await provider.listTools({ actorId });
        } catch (_) {
          connectionStates.push({ providerId, status: 'TOOL_LIST_UNAVAILABLE' });
          continue;
        }
        if (!Array.isArray(tools)) {
          connectionStates.push({ providerId, status: 'INVALID_TOOL_LIST' });
          continue;
        }
        for (const item of tools) {
          const descriptor = safeDescriptor(providerId, item);
          if (descriptor) available.push(descriptor);
        }
        connectionStates.push({ providerId, status: 'CONNECTED', toolCount: available.filter((x) => x.providerId === providerId).length });
      }
      return { ok: true, tools: available, connections: connectionStates };
    },

    async invoke({ actorId, providerId, toolId, input, approvalReceipt = null } = {}) {
      if (!clean(actorId, 160) || !clean(providerId, 100) ||
          !clean(toolId, 160) || !isRecord(input)) {
        return fail('PROFESSIONAL_EXTERNAL_TOOL_INPUT_INVALID');
      }
      const provider = providers[providerId];
      if (!provider) return fail('PROFESSIONAL_EXTERNAL_TOOL_PROVIDER_NOT_CONFIGURED');

      let status;
      try {
        status = await provider.getConnectionStatus({ actorId });
      } catch (_) {
        return fail('PROFESSIONAL_EXTERNAL_TOOL_CONNECTION_CHECK_FAILED');
      }
      if (!isRecord(status) || status.connected !== true) {
        return fail('PROFESSIONAL_EXTERNAL_TOOL_NOT_CONNECTED');
      }

      let listed;
      try {
        listed = await provider.listTools({ actorId });
      } catch (_) {
        return fail('PROFESSIONAL_EXTERNAL_TOOL_LIST_UNAVAILABLE');
      }
      const descriptor = Array.isArray(listed)
        ? listed.map((item) => safeDescriptor(providerId, item)).find((item) => item?.toolId === toolId)
        : null;
      if (!descriptor) return fail('PROFESSIONAL_EXTERNAL_TOOL_NOT_AVAILABLE');

      if (typeof authorizeAction !== 'function') {
        return fail('PROFESSIONAL_EXTERNAL_TOOL_AUTHORIZATION_NOT_CONFIGURED');
      }
      let authorization;
      try {
        authorization = await authorizeAction({
          actorId, providerId, toolId, input,
          readOnly: descriptor.readOnly,
          requiresApproval: descriptor.requiresApproval,
          approvalReceipt
        });
      } catch (_) {
        return fail('PROFESSIONAL_EXTERNAL_TOOL_AUTHORIZATION_FAILED');
      }
      if (!isRecord(authorization) || authorization.ok !== true ||
          authorization.actorId !== actorId ||
          authorization.providerId !== providerId ||
          authorization.toolId !== toolId ||
          !clean(authorization.authorizationReceipt, 240) ||
          (descriptor.requiresApproval && authorization.approvalGranted !== true)) {
        return fail('PROFESSIONAL_EXTERNAL_TOOL_PERMISSION_OR_APPROVAL_REQUIRED');
      }

      let result;
      try {
        result = await provider.invoke({
          actorId, toolId, input,
          authorizationReceipt: authorization.authorizationReceipt,
          approvalReceipt: descriptor.requiresApproval ? approvalReceipt : null
        });
      } catch (_) {
        return fail('PROFESSIONAL_EXTERNAL_TOOL_EXECUTION_FAILED');
      }
      if (!isRecord(result) || result.ok !== true) {
        return fail('PROFESSIONAL_EXTERNAL_TOOL_RESULT_UNCONFIRMED');
      }
      return {
        ok: true, providerId, toolId,
        outcome: 'PROFESSIONAL_EXTERNAL_TOOL_EXECUTED',
        result: result.data ?? null,
        providerReceipt: clean(result.receipt, 240),
        authorizationReceipt: authorization.authorizationReceipt,
        approvalGranted: descriptor.requiresApproval && authorization.approvalGranted === true
      };
    }
  });
}
