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
  generalTradeVerifier = null,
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
      const { providerActorId, profileVersion, businessName, trade,
        specialisations = [], credentialClaims = [], authorityCredentials = [] } = input || {};
      if (!clean(providerActorId, 128) || !Number.isSafeInteger(profileVersion) || profileVersion < 1 ||
          !clean(businessName, 200) || !clean(trade, 120) || !Array.isArray(specialisations) ||
          !Array.isArray(credentialClaims) || !Array.isArray(authorityCredentials)) {
        return fail('TRADES_VERIFICATION_INPUT_INVALID');
      }

      // Statutorily regulated trades must use their named authority connector.
      // Other trades can use a contracted verification partner; mrAI itself
      // never verifies credentials or substitutes its own judgement.
      const authority = resolveSouthAfricanTradeAuthority(trade);
      if (!authority.supported && authority.requiresStatutoryAuthorityReview) {
        return fail('TRADE_STATUTORY_AUTHORITY_MAPPING_REQUIRED', {
          authorityKeys: authority.authorityKeys || []
        });
      }
      const statutoryAuthority = authority.supported ? authority.authority : null;
      const connector = statutoryAuthority ? authorityConnectors[statutoryAuthority.id] : null;
      const usesContractedPartner = !statutoryAuthority;
      if (statutoryAuthority && typeof connector?.verifyCredential !== 'function') {
        return fail('TRADE_AUTHORITY_CONNECTOR_NOT_CONFIGURED', {
          authorityId: statutoryAuthority.id, authorityName: statutoryAuthority.name,
          verificationRoute: statutoryAuthority.verificationRoute,
          officialRegisterUrl: statutoryAuthority.officialRegisterUrl
        });
      }
      if (usesContractedPartner && typeof generalTradeVerifier?.verifyTradeProvider !== 'function') {
        return fail('TRADES_GENERAL_VERIFICATION_PARTNER_NOT_CONFIGURED', {
          trade, verificationRoute: 'CONTRACTED_VERIFICATION_PARTNER'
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
        credential = statutoryAuthority
          ? await connector.verifyCredential({
              providerActorId, profileVersion, trade, specialisations,
              credentialClaims, authorityCredentials, authority: statutoryAuthority
            })
          : await generalTradeVerifier.verifyTradeProvider({
              providerActorId, profileVersion, jurisdiction: 'ZA', trade,
              specialisations, credentialClaims, authorityCredentials,
              verificationRoute: 'CONTRACTED_VERIFICATION_PARTNER',
              requireStatutoryAuthorityScreening: true
            });
      } catch (_) {
        return fail(statutoryAuthority ? 'TRADE_AUTHORITY_CHECK_UNAVAILABLE'
          : 'TRADES_GENERAL_VERIFICATION_PARTNER_UNAVAILABLE', {
          authorityId: statutoryAuthority?.id || null
        });
      }

      const verifierId = statutoryAuthority?.id || clean(credential?.verificationPartnerId, 160);
      const declaredScopes = [trade, ...specialisations]
        .map((scope) => clean(scope, 160)?.toLocaleLowerCase()).filter(Boolean);
      const verifiedScopes = Array.isArray(credential?.verifiedScopes)
        ? credential.verifiedScopes.map((scope) => clean(scope, 160)) : [];
      const exactVerifiedScopeMatch = verifiedScopes.length > 0 && verifiedScopes.length <= 30 &&
        verifiedScopes.every(Boolean) &&
        verifiedScopes.some((scope) => declaredScopes.includes(scope.toLocaleLowerCase()));
      if (!exactVerifiedScopeMatch) {
        return fail('TRADES_VERIFICATION_SCOPE_NOT_EXACTLY_CONFIRMED', {
          authorityId: statutoryAuthority?.id || null,
          verificationRoute: usesContractedPartner ? 'CONTRACTED_VERIFICATION_PARTNER' : statutoryAuthority.verificationRoute
        });
      }
      if (!record(credential) || credential.verified !== true ||
          credential.credentialsCurrent !== true || credential.issuerConfirmed !== true ||
          credential.scopeMatch !== true ||
          !Number.isFinite(credential.checkedAt) || credential.checkedAt > now() ||
          credential.providerActorId !== providerActorId ||
          credential.profileVersion !== profileVersion || !verifierId ||
          (statutoryAuthority && credential.authorityId !== statutoryAuthority.id) ||
          (usesContractedPartner && credential.verificationPartnerId !== verifierId) ||
          (usesContractedPartner && credential.statutoryAuthorityStatus !== 'NON_STATUTORY') ||
          !Array.isArray(credential.evidenceReferences) || credential.evidenceReferences.length === 0 ||
          credential.evidenceReferences.some((ref) => !clean(ref, 300)) ||
          !clean(credential.attestationId) || !clean(credential.authorityReference, 300) ||
          !Number.isFinite(credential.validUntil) || credential.validUntil <= now()) {
        return fail(statutoryAuthority ? 'TRADE_CREDENTIAL_NOT_CURRENT_OR_NOT_AUTHORITY_CONFIRMED'
          : 'TRADES_PARTNER_VERIFICATION_NOT_CONFIRMED', {
          authorityId: statutoryAuthority?.id || null,
          verificationRoute: usesContractedPartner ? 'CONTRACTED_VERIFICATION_PARTNER' : statutoryAuthority.verificationRoute
        });
      }

      let attestation;
      try {
        attestation = await attestationIssuer.issueTradesProviderAttestation({
          providerActorId, profileVersion, jurisdiction: 'ZA', trade,
          authorityId: verifierId,
          verificationRoute: usesContractedPartner ? 'CONTRACTED_VERIFICATION_PARTNER' : statutoryAuthority.verificationRoute,
          statutoryAuthorityStatus: usesContractedPartner ? credential.statutoryAuthorityStatus : 'STATUTORY_AUTHORITY_CONFIRMED',
          identityAttestationId: identity.attestationId,
          accountBindingAttestationId: binding.attestationId,
          businessAttestationId: business.attestationId,
          credentialAttestationId: credential.attestationId,
          authorityReference: credential.authorityReference,
          authorityCheckedAt: credential.checkedAt,
          verifiedScopes,
          evidenceReferences: [
            identity.evidenceReference, binding.evidenceReference,
            business.evidenceReference, ...credential.evidenceReferences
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
          attestation.validUntil <= now() ||
          attestation.validUntil > Math.min(identity.validUntil, binding.validUntil, business.validUntil, credential.validUntil) ||
          !Array.isArray(attestation.evidenceReferences) || attestation.evidenceReferences.length < 4 ||
          attestation.evidenceReferences.some((ref) => !clean(ref, 300))) {
        return fail('TRADES_COMPOSITE_ATTESTATION_INVALID');
      }

      return {
        verified: true, identityVerified: true, identityAccountBindingVerified: true,
        businessVerified: true, credentialsCurrent: true, issuerConfirmed: true,
        scopeMatch: true, authorityId: verifierId,
        verificationRoute: usesContractedPartner ? 'CONTRACTED_VERIFICATION_PARTNER' : statutoryAuthority.verificationRoute,
        statutoryAuthorityStatus: usesContractedPartner ? credential.statutoryAuthorityStatus : 'STATUTORY_AUTHORITY_CONFIRMED',
        authorityReference: credential.authorityReference,
        authorityCheckedAt: credential.checkedAt, verifiedScopes, providerActorId, profileVersion,
        verificationProvider: usesContractedPartner
          ? 'EXTERNAL_IDENTITY_BUSINESS_AND_CONTRACTED_TRADE_VERIFICATION'
          : 'EXTERNAL_IDENTITY_BUSINESS_AND_TRADE_AUTHORITIES',
        attestationId: attestation.attestationId,
        evidenceReferences: attestation.evidenceReferences,
        validUntil: attestation.validUntil
      };
    }
  });
}
