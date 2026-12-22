import { resolveSouthAfricanTradeAuthority } from './southAfricanTradeAuthorityRegistry.js';

const clean = (value, max = 200) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function fail(code, extra = {}) {
  return { ok: false, code, ...extra };
}

/**
 * Composes external verifiers into the provider contract consumed by
 * tradesProviderVerificationService. This module never performs verification
 * itself and never treats uploaded evidence or self-declared claims as proof.
 *
 * Each connector must be separately authorised and return an issuer/provider
 * attestation bound to the exact provider actor and profile version.
 */
export function createTradesAuthorityVerificationProvider({
  reviewerAuthorityProvider,
  identityVerifier,
  identityAccountBindingVerifier,
  businessVerifier,
  authorityConnectors = {},
  attestationIssuer,
  now = () => Date.now()
} = {}) {
  const configured =
    typeof reviewerAuthorityProvider?.authorizeTradesReviewer === 'function' &&
    typeof identityVerifier?.verifyProviderIdentity === 'function' &&
    typeof identityAccountBindingVerifier?.verifyIdentityToActorBinding === 'function' &&
    typeof businessVerifier?.verifyProviderBusiness === 'function' &&
    typeof attestationIssuer?.issueTradesProviderAttestation === 'function';

  return Object.freeze({
    configured,

    async authorizeTradesReviewer(input) {
      if (!configured) return fail('TRADES_TRUST_PROVIDERS_NOT_CONFIGURED');
      try {
        const result = await reviewerAuthorityProvider.authorizeTradesReviewer(input);
        if (!record(result) || result.authorized !== true ||
            result.reviewerActorId !== input?.reviewerActorId ||
            !clean(result.attestationId) || !Number.isFinite(result.validUntil) ||
            result.validUntil <= now()) {
          return fail('TRADES_REVIEWER_AUTHORITY_NOT_CONFIRMED');
        }
        return result;
      } catch (_) {
        return fail('TRADES_REVIEWER_AUTHORITY_UNAVAILABLE');
      }
    },

    async verifyTradesProviderCredentials(input) {
      if (!configured) return fail('TRADES_TRUST_PROVIDERS_NOT_CONFIGURED');
      const { providerActorId, profileVersion, businessName, trade, specialisations = [], credentialClaims = [], authorityCredentials = [] } = input || {};
      if (!clean(providerActorId, 128) || !Number.isSafeInteger(profileVersion) || profileVersion < 1 ||
          !clean(businessName, 200) || !clean(trade, 120) || !Array.isArray(specialisations) ||
          !Array.isArray(credentialClaims) || !Array.isArray(authorityCredentials)) return fail('TRADES_VERIFICATION_INPUT_INVALID');

      const authority = resolveSouthAfricanTradeAuthority(trade);
      if (!authority.supported) return fail(authority.code, { trade });

      const connector = authorityConnectors[authority.authority.id];
      if (!connector || typeof connector.verifyCredential !== 'function') {
        return fail('TRADE_AUTHORITY_CONNECTOR_NOT_CONFIGURED', {
          authorityId: authority.authority.id,
          authorityName: authority.authority.name,
          verificationRoute: authority.authority.verificationRoute,
          officialRegisterUrl: authority.authority.officialRegisterUrl
        });
      }

      let identity;
      let binding;
      let business;
      let credential;
      try {
        [identity, binding, business] = await Promise.all([
          identityVerifier.verifyProviderIdentity({ providerActorId, profileVersion }),
          identityAccountBindingVerifier.verifyIdentityToActorBinding({ providerActorId, profileVersion }),
          businessVerifier.verifyProviderBusiness({ providerActorId, profileVersion, businessName })
        ]);
      } catch (_) {
        return fail('TRADES_IDENTITY_OR_BUSINESS_CHECK_UNAVAILABLE');
      }
      if (!record(identity) || identity.verified !== true ||
          identity.providerActorId !== providerActorId || identity.profileVersion !== profileVersion ||
          !clean(identity.attestationId) || !clean(identity.evidenceReference) ||
          !Number.isFinite(identity.validUntil) || identity.validUntil <= now()) {
        return fail('TRADES_IDENTITY_NOT_VERIFIED');
      }
      if (!record(binding) || binding.verified !== true ||
          binding.providerActorId !== providerActorId || binding.profileVersion !== profileVersion ||
          !clean(binding.attestationId) || !clean(binding.evidenceReference) ||
          !Number.isFinite(binding.validUntil) || binding.validUntil <= now()) {
        return fail('TRADES_IDENTITY_ACCOUNT_NOT_BOUND');
      }
      if (!record(business) || business.verified !== true ||
          business.providerActorId !== providerActorId || business.profileVersion !== profileVersion ||
          !clean(business.attestationId) || !clean(business.evidenceReference) ||
          !Number.isFinite(business.validUntil) || business.validUntil <= now()) {
        return fail('TRADES_BUSINESS_NOT_VERIFIED');
      }

      try {
        credential = await connector.verifyCredential({
          providerActorId,
          profileVersion,
          trade,
          specialisations,
          credentialClaims,
          authorityCredentials,
          authority: authority.authority
        });
      } catch (_) {
        return fail('TRADE_AUTHORITY_CHECK_UNAVAILABLE', { authorityId: authority.authority.id });
      }
      if (!record(credential) || credential.verified !== true ||
          credential.credentialsCurrent !== true ||
          credential.issuerConfirmed !== true || credential.scopeMatch !== true ||
          !Number.isFinite(credential.checkedAt) || credential.checkedAt > now() ||
          credential.providerActorId !== providerActorId ||
          credential.profileVersion !== profileVersion ||
          credential.authorityId !== authority.authority.id ||
          !Array.isArray(credential.evidenceReferences) || credential.evidenceReferences.length === 0 ||
          credential.evidenceReferences.some((ref) => !clean(ref, 300)) ||
          !clean(credential.attestationId) || !clean(credential.authorityReference, 300) ||
          !Number.isFinite(credential.validUntil) ||
          credential.validUntil <= now()) {
        return fail('TRADE_CREDENTIAL_NOT_CURRENT_OR_NOT_AUTHORITY_CONFIRMED', {
          authorityId: authority.authority.id
        });
      }

      let attestation;
      try {
        attestation = await attestationIssuer.issueTradesProviderAttestation({
          providerActorId,
          profileVersion,
          jurisdiction: 'ZA',
          trade,
          authorityId: authority.authority.id,
          identityAttestationId: identity.attestationId,
          accountBindingAttestationId: binding.attestationId,
          businessAttestationId: business.attestationId,
          credentialAttestationId: credential.attestationId,
          authorityReference: credential.authorityReference,
          authorityCheckedAt: credential.checkedAt,
          verifiedScopes: credential.verifiedScopes || [],
          evidenceReferences: [
            identity.evidenceReference,
            binding.evidenceReference,
            business.evidenceReference,
            ...credential.evidenceReferences
          ],
          validUntil: Math.min(identity.validUntil, binding.validUntil, business.validUntil, credential.validUntil)
        });
      } catch (_) {
        return fail('TRADES_COMPOSITE_ATTESTATION_UNAVAILABLE');
      }

      if (!record(attestation) || attestation.verified !== true ||
          attestation.providerActorId !== providerActorId ||
          attestation.profileVersion !== profileVersion ||
          !clean(attestation.attestationId) || !Number.isFinite(attestation.validUntil) ||
          attestation.validUntil <= now() || attestation.validUntil > Math.min(identity.validUntil, binding.validUntil, business.validUntil, credential.validUntil) ||
          !Array.isArray(attestation.evidenceReferences) || attestation.evidenceReferences.length < 4 ||
          attestation.evidenceReferences.some((ref) => !clean(ref, 300))) {
        return fail('TRADES_COMPOSITE_ATTESTATION_INVALID');
      }

      return {
        verified: true,
        identityVerified: true,
        identityAccountBindingVerified: true,
        businessVerified: true,
        credentialsCurrent: true,
        issuerConfirmed: true,
        scopeMatch: true,
        authorityId: authority.authority.id,
        authorityReference: credential.authorityReference,
        authorityCheckedAt: credential.checkedAt,
        providerActorId,
        profileVersion,
        verificationProvider: 'EXTERNAL_IDENTITY_BUSINESS_AND_TRADE_AUTHORITIES',
        attestationId: attestation.attestationId,
        evidenceReferences: attestation.evidenceReferences,
        validUntil: attestation.validUntil
      };
    }
  });
}
