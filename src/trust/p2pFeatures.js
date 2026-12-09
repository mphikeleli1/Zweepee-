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
      trustScore: 100, // Percentage 0-100%
      isVerifiedSeller: false,
      badgeText: '⭐ New Seller'
    };

    if (profile.completedDeals >= 5 && profile.trustScore >= 95) {
      profile.isVerifiedSeller = true;
      profile.badgeText = '🛡️ VERIFIED TRUSTED SELLER (100% Safety Rating)';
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
      profile.isVerifiedSeller = true;
      profile.badgeText = '🛡️ VERIFIED TRUSTED SELLER (100% Safety Rating)';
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
      noticeText: `🛡️ *Paystack Pure Escrow Active:* Your payment of R${(amountCents / 100).toFixed(2)} is held safely in escrow.\n\n` +
        `📍 *Safe Meeting Location:* Meet at a safe public spot (Police Station or Shopping Mall).\n` +
        `🚚 *Delivery:* This transaction must use an approved courier. Self-collection and face-to-face cash/PIN handover are not supported.\n\n` +
        `🔐 Escrow release follows the recorded transaction workflow and verified delivery evidence.`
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
      message: 'Self-collection and face-to-face escrow PIN release are not supported. mrAI uses courier-fulfilled Pay & Collect only.'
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
        message: 'Escrow transaction record not found.'
      };
    }

    if (hold.buyerId !== buyerId) {
      return {
        success: false,
        message: 'Unauthorized: Only the buyer can release escrow funds early.'
      };
    }

    hold.status = 'ESCROW_RELEASED_EARLY_BY_BUYER';
    hold.releasedAt = Date.now();
    this.recordCompletedDeal(hold.sellerId);

    return {
      success: true,
      transactionId,
      status: hold.status,
      message: `🎉 *Escrow Funds Released!* You have approved early release of R${(hold.amountCents / 100).toFixed(2)} to seller (${hold.sellerId}). Thank you for confirming!`
    };
  }
}
