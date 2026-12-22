/**
 * Provider-neutral resolver composition for typed media custody.
 * Provider registries retain their own opaque references and secrets; Core
 * receives only the common resolve() contract.
 */
export function createProviderMediaResolver({ greenApiResolver = null, metaResolver = null } = {}) {
  const resolvers = new Map([
    ['GREEN_API', greenApiResolver],
    ['META_WEBHOOK', metaResolver]
  ]);
  for (const [provider, resolver] of resolvers) {
    if (resolver !== null && typeof resolver.resolve !== 'function') {
      throw new TypeError('MEDIA_PROVIDER_RESOLVER_INVALID:' + provider);
    }
  }
  return Object.freeze({
    async resolve(input = {}) {
      const resolver = resolvers.get(input.provider);
      if (!resolver) return { ok: false, code: 'MEDIA_PROVIDER_NOT_CONFIGURED' };
      try { return await resolver.resolve(input); }
      catch (_) { return { ok: false, code: 'MEDIA_PROVIDER_RESOLUTION_FAILED' }; }
    },
    clear() {
      for (const resolver of resolvers.values()) {
        try { resolver?.clear?.(); } catch {}
      }
    }
  });
}
