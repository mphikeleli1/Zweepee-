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
    if (consent !== true && (!consent || typeof consent !== 'object' ||
        consent.ok !== true || typeof consent.consentId !== 'string' ||
        !consent.consentId.trim() || consent.consentId.length > 180)) {
      return { ok: false, code: 'PROFESSIONAL_VAULT_CONSENT_NOT_CONFIRMED' };
    }
    const consentId = consent && typeof consent === 'object' ? consent.consentId.trim() : null;
    if (action !== 'LIST' && typeof verifyActionApproval !== 'function') {
      return { ok: false, code: 'PROFESSIONAL_VAULT_APPROVAL_PROVIDER_NOT_CONFIGURED' };
    }
    let approvalId = null;
    if (action !== 'LIST') {
      const approved = await verifyActionApproval({ actorId, action, taskId, itemId, purpose });
      if (approved !== true && (!approved || typeof approved !== 'object' ||
          approved.ok !== true || typeof approved.approvalId !== 'string' ||
          !approved.approvalId.trim() || approved.approvalId.length > 180)) {
        return { ok: false, code: 'PROFESSIONAL_VAULT_ACTION_NOT_APPROVED' };
      }
      approvalId = approved && typeof approved === 'object' ? approved.approvalId.trim() : null;
    }
    return {
      ok: true, actorId, vaultOwnerId, pinVerified: true,
      consentGranted: true, actionApproved: action === 'LIST' ? false : true,
      ...(consentId ? { consentId } : {}),
      ...(approvalId ? { approvalId } : {})
    };
  };
}
