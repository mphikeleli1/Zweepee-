/**
 * Seller-only, structured quick replies for a Marketplace enquiry.
 * The durable enquiry record supplies the participant binding; the button
 * cannot nominate a recipient or expose either participant's phone number.
 */
const SELLER_PREFIX = 'core:v1:marketplace-reply:';
const BUYER_PREFIX = 'core:v1:marketplace-buyer-reply:';
const RESPONSES = Object.freeze({
  SELLER:Object.freeze({
    available:'Yes, the item is still available. Are you interested?',
    offer:'What price are you offering?',
    details:'I can provide more details. What would you like to know?'
  }),
  BUYER:Object.freeze({
    interested:'I am interested. What is the next step?',
    offer:'Would you consider a lower price?',
    thanks:'Thanks for the information.'
  })
});
const fail = (code) => ({ok:false,code});

function readSelection(buttonId) {
  if (typeof buttonId !== 'string') return null;
  const role = buttonId.startsWith(SELLER_PREFIX) ? 'SELLER'
    : buttonId.startsWith(BUYER_PREFIX) ? 'BUYER' : null;
  if (!role) return null;
  const prefix = role === 'SELLER' ? SELLER_PREFIX : BUYER_PREFIX;
  const choices = role === 'SELLER' ? 'available|offer|details' : 'interested|offer|thanks';
  const match = buttonId.slice(prefix.length).match(new RegExp('^(men-[0-9a-f-]{36}):('+choices+')

async function idempotencyKey(provider,eventId) {
  const bytes = new TextEncoder().encode(provider+':'+eventId);
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  const hex = Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  return 'mreply-'+hex;
}

export function createMarketplaceEnquiryReplyButtonAdapter({ sendMarketplaceEnquiryMessage } = {}) {
  if (typeof sendMarketplaceEnquiryMessage !== 'function') {
    throw new TypeError('Marketplace enquiry message handler is required');
  }
  async function run({envelope,actorId,now} = {}) {
    if (envelope?.content?.type !== 'BUTTON') return fail('MARKETPLACE_ENQUIRY_REPLY_BUTTON_EVENT_REQUIRED');
    if (envelope.provider !== 'GREEN_API' || typeof envelope.eventId !== 'string' ||
        !/^\d{7,15}$/.test(envelope.authenticatedRecipientPhone || '')) {
      return fail('AUTHENTICATED_MARKETPLACE_SELLER_CONTEXT_REQUIRED');
    }
    const selection = readSelection(envelope.content.buttonId);
    if (!selection) return fail('MARKETPLACE_ENQUIRY_REPLY_BUTTON_INVALID');
    const saved = await sendMarketplaceEnquiryMessage({
      actorId,enquiryId:selection.enquiryId,message:RESPONSES[selection.role][selection.choice],
      idempotencyKey:await idempotencyKey(envelope.provider,envelope.eventId),
      requiredRole:selection.role,now
    });
    if (!saved?.ok) return saved;
    return {
      ok:true,outcome:'MARKETPLACE_ENQUIRY_REPLY_SENT',
      message:saved.message,replay:saved.replay===true,
      notificationRecipientActorId:saved.notificationRecipientActorId,
      notificationRecipientRole:saved.notificationRecipientRole
    };
  }
  return Object.freeze({handle:run,reconcile:run});
}
,'i'));
  return match ? {enquiryId:match[1],choice:match[2].toLowerCase(),role} : null;
}

async function idempotencyKey(provider,eventId) {
  const bytes = new TextEncoder().encode(provider+':'+eventId);
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  const hex = Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  return 'mreply-'+hex;
}

export function createMarketplaceEnquiryReplyButtonAdapter({ sendMarketplaceEnquiryMessage } = {}) {
  if (typeof sendMarketplaceEnquiryMessage !== 'function') {
    throw new TypeError('Marketplace enquiry message handler is required');
  }
  async function run({envelope,actorId,now} = {}) {
    if (envelope?.content?.type !== 'BUTTON') return fail('MARKETPLACE_ENQUIRY_REPLY_BUTTON_EVENT_REQUIRED');
    if (envelope.provider !== 'GREEN_API' || typeof envelope.eventId !== 'string' ||
        !/^\d{7,15}$/.test(envelope.authenticatedRecipientPhone || '')) {
      return fail('AUTHENTICATED_MARKETPLACE_SELLER_CONTEXT_REQUIRED');
    }
    const selection = readSelection(envelope.content.buttonId);
    if (!selection) return fail('MARKETPLACE_ENQUIRY_REPLY_BUTTON_INVALID');
    const saved = await sendMarketplaceEnquiryMessage({
      actorId,enquiryId:selection.enquiryId,message:RESPONSES[selection.choice],
      idempotencyKey:await idempotencyKey(envelope.provider,envelope.eventId),
      requiredRole:'SELLER',now
    });
    if (!saved?.ok) return saved;
    return {
      ok:true,outcome:'MARKETPLACE_ENQUIRY_REPLY_SENT',
      message:saved.message,replay:saved.replay===true,
      notificationRecipientActorId:saved.notificationRecipientActorId
    };
  }
  return Object.freeze({handle:run,reconcile:run});
}
