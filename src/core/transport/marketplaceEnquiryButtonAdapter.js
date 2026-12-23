/**
 * Structured Marketplace enquiry initiation.
 * The buyer's actor identity comes from the authenticated Core envelope;
 * the button supplies only the opaque published listing reference.
 */
const PREFIX = 'core:v1:marketplace-enquire:';
const fail = (code) => ({ok:false,code});

function readListingId(buttonId) {
  if (typeof buttonId !== 'string' || !buttonId.startsWith(PREFIX)) return null;
  const id = buttonId.slice(PREFIX.length);
  return /^mpl-[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export function createMarketplaceEnquiryButtonAdapter({ createMarketplaceEnquiry } = {}) {
  if (typeof createMarketplaceEnquiry !== 'function') {
    throw new TypeError('Marketplace enquiry creation handler is required');
  }
  async function run({envelope,actorId,now} = {}) {
    if (envelope?.content?.type !== 'BUTTON') return fail('MARKETPLACE_ENQUIRY_BUTTON_EVENT_REQUIRED');
    if (envelope.provider !== 'GREEN_API' || typeof envelope.eventId !== 'string' ||
        !/^\d{7,15}$/.test(envelope.authenticatedRecipientPhone || '')) {
      return fail('AUTHENTICATED_MARKETPLACE_ENQUIRY_CONTEXT_REQUIRED');
    }
    const listingId = readListingId(envelope.content.buttonId);
    if (!listingId) return fail('MARKETPLACE_ENQUIRY_BUTTON_REFERENCE_INVALID');
    const created = await createMarketplaceEnquiry({
      buyerActorId:actorId,listingId,
      message:'Hi, I am interested in this listing. Is it still available?',
      now
    });
    if (!created?.ok) return created;
    return {
      ok:true,outcome:'MARKETPLACE_ENQUIRY_CREATED',
      enquiry:created.enquiry,replay:created.replay === true,
      notificationRecipientActorId:created.notificationRecipientActorId,
      listingTitle:created.listingTitle
    };
  }
  return Object.freeze({handle:run,reconcile:run});
}
