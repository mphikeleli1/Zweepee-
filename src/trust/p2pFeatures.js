/**
 * Strategic P2P Commerce Features Engine
 * Powers safe, frictionless Peer-to-Peer commerce in South Africa.
 */

export class P2PCommerceEngine {
  constructor(db) {
    this.db = db;
    this.sellerTrustScores = new Map();
    this.escrowHolds = new Map();
  }

  /**
   * Get or initialize seller trust score and badges
   */
  getSellerTrustProfile(sellerId) {
    const profile = this.sellerTrustScores.get(sellerId) || {
      sellerId,
      completedDeals: 0,
      disputeCount: 0,
      trustScore: 100, // Internal transaction-history score; not an identity check.
      isVerifiedSeller: false,
      hasStrongTransactionHistory: false,
      badgeText: '⭐ New Seller'
    };

    if (profile.completedDeals >= 5 && profile.trustScore >= 95) {
      profile.hasStrongTransactionHistory = true;
      profile.badgeText = 'Seller with a strong transaction history';
    }

    return profile;
  }

  /**
   * Record completed P2P transaction to boost seller trust
   */
  recordCompletedDeal(sellerId) {
    const profile = this.getSellerTrustProfile(sellerId);
    profile.completedDeals += 1;
    profile.trustScore = Math.min(100, Math.round((profile.completedDeals / (profile.completedDeals + profile.disputeCount)) * 100));

    if (profile.completedDeals >= 5 && profile.trustScore >= 95) {
      profile.hasStrongTransactionHistory = true;
      profile.badgeText = 'Seller with a strong transaction history';
    }

    this.sellerTrustScores.set(sellerId, profile);
    return profile;
  }

  /**
   * Calculate 24-Hour Inspection Window Escrow Hold & 6-Digit Escrow Unlock PIN
   */
  createP2PEscrowHold({ transactionId, buyerId, sellerId, amountCents }) {
    const holdHours = 24;
    const releaseTimestamp = Date.now() + (holdHours * 60 * 60 * 1000);
    const hold = {
      transactionId,
      buyerId,
      sellerId,
      amountCents,
      status: 'ESCROW_HELD',
      releaseTimestamp,
      inspectionWindowHours: holdHours,
      noticeText: `🛡️ *Payment protection is active:* Your payment of R${(amountCents / 100).toFixed(2)} is being held safely until delivery is confirmed.\n\n` +
        `📍 *Stay safe:* If you need to meet, choose a busy public place, such as a police station or shopping centre.\n` +
        `🚚 *Delivery:* An approved courier must deliver this order. You cannot collect it in person or hand over cash or a payment code.\n\n` +
        `🔐 The payment is released only after the delivery has been confirmed.`
    };

    this.escrowHolds.set(transactionId, hold);
    return hold;
  }

  /**
   * Validates 6-Digit Escrow Release PIN entered by Seller face-to-face
   */
  verifySelfCollectEscrowPin() {
    return {
      success: false,
      status: 'SELF_COLLECTION_RETIRED',
      message: 'You cannot collect this order in person or release payment by sharing a code. mrAI supports courier delivery only.'
    };
  }

  /**
   * Allows buyer to override the 24-hour inspection hold immediately if satisfied with goods.
   */
  buyerReleaseEscrowEarly(transactionId, buyerId) {
    const hold = this.escrowHolds.get(transactionId);
    if (!hold) {
      return {
        success: false,
        message: "I couldn't find the payment record for this order."
      };
    }

    if (hold.buyerId !== buyerId) {
      return {
        success: false,
        message: 'Only the buyer can approve an early payment release.'
      };
    }

    hold.status = 'ESCROW_RELEASED_EARLY_BY_BUYER';
    hold.releasedAt = Date.now();
    this.recordCompletedDeal(hold.sellerId);

    return {
      success: true,
      transactionId,
      status: hold.status,
      message: `🎉 *Payment released!* You approved early release of R${(hold.amountCents / 100).toFixed(2)} to the seller. Thank you for confirming!`
    };
  }
}
