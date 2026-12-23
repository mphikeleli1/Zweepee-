/**
 * Shared validation for Core's typed provider adapters.
 * Domain coordinators keep their own state machines, but provider identity and
 * required operation methods are checked consistently at every boundary.
 */
export function hasProviderAdapterContract(adapter, requiredMethods = [], { requireProviderId = true, identityField = 'providerId' } = {}) {
  if (!adapter || typeof adapter !== 'object' || Array.isArray(adapter) ||
      !Array.isArray(requiredMethods) || requiredMethods.length === 0) return false;
  if (requireProviderId &&
      (typeof adapter[identityField] !== 'string' || !/^[A-Z0-9_-]{2,32}$/.test(adapter[identityField]))) {
    return false;
  }
  return requiredMethods.every((method) =>
    typeof method === 'string' && method.length > 0 && typeof adapter[method] === 'function');
}
