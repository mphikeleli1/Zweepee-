/**
 * Seller-owned status controls for published Marketplace listings.
 * The authenticated actor and D1 ownership check bind the status change.
 */
const PREFIX = 'core:v1:marketplace-listing:';
const fail = (code) => ({ok:false,code});

export function createMarketplaceListingStatusButtonAdapter({ setMarketplaceListingStatus } = {}) {
  if (typeof setMarketplaceListingStatus !== 'function') {
    throw new TypeError('Marketplace listing status handler is required');
  }
  async function run({envelope,actorId,now} = {}) {
    if (envelope?.content?.type !== 'BUTTON') return fail('MARKETPLACE_LISTING_STATUS_BUTTON_REQUIRED');
    if (envelope.provider !== 'GREEN_API' || typeof envelope.eventId !== 'string' ||
        !/^\d{7,15}$/.test(envelope.authenticatedRecipientPhone || '')) {
      return fail('AUTHENTICATED_MARKETPLACE_SELLER_CONTEXT_REQUIRED');
    }
    const buttonId = envelope.content.buttonId;
    if (typeof buttonId !== 'string' || !buttonId.startsWith(PREFIX)) {
      return fail('MARKETPLACE_LISTING_STATUS_BUTTON_INVALID');
    }
    const match = buttonId.slice(PREFIX.length).match(/^(mpl-[0-9a-f-]{36}):(withdrawn|sold)$/i);
    if (!match) return fail('MARKETPLACE_LISTING_STATUS_BUTTON_INVALID');
    const status = match[2].toUpperCase() === 'SOLD' ? 'SOLD' : 'WITHDRAWN';
    const saved = await setMarketplaceListingStatus({actorId,listingId:match[1],status,now});
    if (!saved?.ok) return saved;
    return {
      ok:true,outcome:'MARKETPLACE_LISTING_STATUS_UPDATED',
      listing:{listingId:saved.listing.listing_id,status:saved.listing.status,version:saved.listing.version}
    };
  }
  return Object.freeze({handle:run,reconcile:run});
}
