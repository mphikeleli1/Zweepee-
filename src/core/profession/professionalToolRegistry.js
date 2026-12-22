/**
 * Universal registry for in-house and connected professional tools.
 *
 * The registry standardises discovery and dispatch. It does not grant
 * permissions, create provider connections, or elevate tool results into
 * professional approval or sign-off.
 */
const fail = (code) => ({ ok: false, code });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const clean = (value, max = 160) =>
  typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null;

function normaliseNativeDescriptor(item) {
  if (!isRecord(item) || !clean(item.toolId) || !clean(item.name) ||
      !Array.isArray(item.input) || !item.input.every((key) => clean(key, 80))) return null;
  return Object.freeze({
    providerId: 'mrai',
    toolId: item.toolId,
    name: item.name,
    description: clean(item.description, 1000) || '',
    category: clean(item.category, 80) || 'GENERAL',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    input: [...item.input],
    readOnly: true,
    requiresApproval: false,
    sideEffects: false,
    professionalSignOff: false
  });
}

export function createProfessionalToolRegistry({ nativeTools, externalTools } = {}) {
  if (!nativeTools || typeof nativeTools.list !== 'function' ||
      typeof nativeTools.run !== 'function') {
    throw new TypeError('Professional tool registry requires a native tool service');
  }
  if (!externalTools || typeof externalTools.listAvailableTools !== 'function' ||
      typeof externalTools.invoke !== 'function') {
    throw new TypeError('Professional tool registry requires an external tool gateway');
  }

  return Object.freeze({
    async list({ actorId } = {}) {
      const native = nativeTools.list().map(normaliseNativeDescriptor).filter(Boolean);
      const external = await externalTools.listAvailableTools({ actorId });
      return {
        ok: true,
        tools: [
          ...native,
          ...(external.ok && Array.isArray(external.tools) ? external.tools : [])
        ],
        connections: external.ok ? external.connections : [],
        externalDiscoveryStatus: external.ok ? 'COMPLETED' : 'UNAVAILABLE',
        externalDiscoveryError: external.ok ? null : external.code
      };
    },

    async run({ actorId, providerId = 'mrai', toolId, input, approvalReceipt = null } = {}) {
      if (!clean(toolId) || !isRecord(input)) return fail('PROFESSIONAL_TOOL_INPUT_INVALID');
      if (providerId === 'mrai') {
        const descriptor = nativeTools.list()
          .map(normaliseNativeDescriptor)
          .find((item) => item?.toolId === toolId);
        if (!descriptor) return fail('PROFESSIONAL_TOOL_NOT_AVAILABLE');
        const result = nativeTools.run({ toolId, input });
        if (!result?.ok) return result || fail('PROFESSIONAL_TOOL_RESULT_UNCONFIRMED');
        return {
          ...result,
          providerId: 'mrai',
          outcome: 'PROFESSIONAL_NATIVE_TOOL_COMPLETED',
          sideEffects: false,
          professionalSignOff: false
        };
      }
      if (!clean(actorId)) return fail('PROFESSIONAL_TOOL_ACTOR_REQUIRED');
      return externalTools.invoke({ actorId, providerId, toolId, input, approvalReceipt });
    }
  });
}
