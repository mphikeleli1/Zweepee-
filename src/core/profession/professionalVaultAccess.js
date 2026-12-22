/**
 * Trusted authorizer for professional access to the existing user Vault.
 * PIN proves the Vault is unlocked; separate trusted callbacks must prove
 * consent and the exact action approval. Missing evidence always fails closed.
 */
export function createProfessionalVaultAccessAuthorizer({
  pinGuard,
  verifyConsent,
  verifyActionApproval,
  resolveVaultOwner
} = {}) {
  return async function authorizeProfessionalVaultAccess({
    actorId, action, taskId = null, itemId = null, purpose
  } = {}) {
    if (typeof actorId !== 'string' || !actorId.trim() ||
        !['UPLOAD', 'LIST', 'READ', 'LINK'].includes(action)) {
      return { ok: false, code: 'PROFESSIONAL_VAULT_AUTHORIZATION_INPUT_INVALID' };
    }
    const vaultOwnerId = typeof resolveVaultOwner === 'function'
      ? await resolveVaultOwner({ actorId }) : actorId;
    if (typeof vaultOwnerId !== 'string' || !vaultOwnerId.trim() || vaultOwnerId.length > 160) {
      return { ok: false, code: 'PROFESSIONAL_VAULT_OWNER_UNRESOLVED' };
    }
    if (!pinGuard || typeof pinGuard.isUnlocked !== 'function' ||
        !(await pinGuard.isUnlocked(vaultOwnerId))) {
      return { ok: false, code: 'PROFESSIONAL_VAULT_PIN_REQUIRED' };
    }
    if (typeof verifyConsent !== 'function') {
      return { ok: false, code: 'PROFESSIONAL_VAULT_CONSENT_PROVIDER_NOT_CONFIGURED' };
    }
    const consent = await verifyConsent({ actorId, action, taskId, itemId, purpose });
    if (consent !== true) return { ok: false, code: 'PROFESSIONAL_VAULT_CONSENT_NOT_CONFIRMED' };
    if (action !== 'LIST' && typeof verifyActionApproval !== 'function') {
      return { ok: false, code: 'PROFESSIONAL_VAULT_APPROVAL_PROVIDER_NOT_CONFIGURED' };
    }
    if (action !== 'LIST') {
      const approved = await verifyActionApproval({ actorId, action, taskId, itemId, purpose });
      if (approved !== true) return { ok: false, code: 'PROFESSIONAL_VAULT_ACTION_NOT_APPROVED' };
    }
    return {
      ok: true, actorId, vaultOwnerId, pinVerified: true,
      consentGranted: true, actionApproved: action === 'LIST' ? false : true
    };
  };
}
