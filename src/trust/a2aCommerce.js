/**
 * A2A price-proposal calculator.
 * This module creates proposals only; it does not record approvals, execute deals,
 * initiate payments or hold funds.
 */

export class A2ACommerceEngine {
  constructor() {
    this.negotiationSessions = new Map();
  }

  /**
   * Calculate a price proposal within the supplied limits.
   * A proposal is never an agreement; both parties must approve it separately.
   */
  negotiatePrice({ buyerMaxCents, askingPriceCents, sellerMinCents }) {
    const prices = [buyerMaxCents, askingPriceCents, sellerMinCents];
    if (prices.some((value) => !Number.isSafeInteger(value) || value < 0) ||
        sellerMinCents > askingPriceCents) {
      return {
        agreed: false,
        status: 'INVALID_PRICE_INPUT',
        executed: false,
        notice: 'The price inputs are invalid. No proposal or transaction was created.'
      };
    }

    if (buyerMaxCents < sellerMinCents) {
      return {
        agreed: false,
        status: 'OUTSIDE_LIMITS',
        proposedPriceCents: null,
        requiresBuyerApproval: false,
        requiresSellerApproval: false,
        executed: false,
        notice: 'The buyer limit is below the seller minimum. No proposal or transaction was created.'
      };
    }

    const proposedPriceCents = buyerMaxCents >= askingPriceCents
      ? askingPriceCents
      : Math.round((buyerMaxCents + sellerMinCents) / 2);

    return {
      agreed: false,
      status: 'PROPOSAL_ONLY',
      proposedPriceCents,
      requiresBuyerApproval: true,
      requiresSellerApproval: true,
      executed: false,
      notice: 'A price proposal is available within the stated limits. Both buyer and seller must explicitly approve this exact proposal before any transaction can proceed.'
    };
  }

  /**
   * Generates 1-Tap Counter Offer WhatsApp Screen
   */
  renderCounterOfferScreen({ transactionId, currentPriceCents, counterPriceCents, itemName }) {
    const text = `🤝 *A2A Negotiation Offer*\n` +
      `───────────────\n\n` +
      `Item: *${itemName}*\n` +
      `Asking Price: *R${(currentPriceCents / 100).toFixed(2)}*\n` +
      `Counter Offer: *R${(counterPriceCents / 100).toFixed(2)}*\n\n` +
      `───────────────\n\n` +
      `This is a proposal only, not an agreement. Both buyer and seller must explicitly approve this exact price. No payment, delivery or transaction is authorised by this screen.\n\n` +
      `Tap below to respond to the proposal.`;

    return {
      type: 'A2A_COUNTER_OFFER_SCREEN',
      text,
      buttons: [
        { type: 'reply', reply: { id: `accept_counter_${transactionId}`, title: `👍 Approve proposal R${(counterPriceCents / 100).toFixed(2)}` } },
        { type: 'reply', reply: { id: `decline_counter_${transactionId}`, title: '❌ Decline Proposal' } }
      ],
      requiresBuyerApproval: true,
      requiresSellerApproval: true,
      transactionAuthorized: false
    };
  }
}
