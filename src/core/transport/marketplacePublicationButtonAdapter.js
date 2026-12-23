/**
 * Deterministic, actor-bound Marketplace publication approval button.
 * A button carries only the opaque approval reference; all bindings are
 * recovered from the isolated Core approval and listing records.
 */
const PREFIX = 'core:v1:marketplace-publish:';
const fail = (code, extra = {}) => ({ok:false,code,...extra});

function readApprovalId(buttonId) {
  if (typeof buttonId !== 'string' || !buttonId.startsWith(PREFIX)) return null;
  const id = buttonId.slice(PREFIX.length);
  return /^mplpub-[A-Za-z0-9._:-]{3,140}-[1-9][0-9]*$/.test(id) ? id : null;
}

export function createMarketplacePublicationButtonAdapter({ approveMarketplacePublication } = {}) {
  if (typeof approveMarketplacePublication !== 'function') {
    throw new TypeError('Marketplace publication approval handler is required');
  }
  async function run({envelope,actorId,now} = {}) {
    if (envelope?.content?.type !== 'BUTTON') return fail('MARKETPLACE_PUBLICATION_BUTTON_EVENT_REQUIRED');
    if (!['GREEN_API','META_WEBHOOK'].includes(envelope.provider) ||
        typeof envelope.eventId !== 'string' || !/^\\d{7,15}$/.test(envelope.authenticatedRecipientPhone || '')) {
      return fail('AUTHENTICATED_MARKETPLACE_APPROVAL_CONTEXT_REQUIRED');
    }
    const approvalId = readApprovalId(envelope.content.buttonId);
    if (!approvalId) return fail('MARKETPLACE_PUBLICATION_BUTTON_REFERENCE_INVALID');
    return approveMarketplacePublication({actorId,approvalId,now});
  }
  return Object.freeze({
    handle: run,
    reconcile: run
  });
}
