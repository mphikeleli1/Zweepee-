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
   * Retired legacy escrow surface. mrAI never takes custody of customer funds.
   * Payment holds and releases must be performed and confirmed by an authorised
   * payment provider; this compatibility method deliberately creates no state.
   */
  createP2PEscrowHold({ transactionId } = {}) {
    return {
      success: false,
      status: 'PROVIDER_LED_PAYMENT_REQUIRED',
      transactionId: transactionId || null,
      message: 'mrAI does not hold customer funds or operate escrow. Use an authorised payment provider.'
    };
  }

  /** Self-collection PIN release is retired and always fails closed. */
  verifySelfCollectEscrowPin() {
    return {
      success: false,
      status: 'SELF_COLLECTION_RETIRED',
      message: 'Self-collection and face-to-face escrow PIN release are not supported. Use an authorised provider and courier-fulfilled workflow.'
    };
  }

  /**
   * Retired compatibility method. A buyer message cannot release funds held by
   * a payment provider, and this engine must never claim that it has done so.
   */
  buyerReleaseEscrowEarly(transactionId) {
    return {
      success: false,
      status: 'PROVIDER_LED_PAYMENT_REQUIRED',
      transactionId: transactionId || null,
      message: 'mrAI cannot release or transfer customer funds. Check payment status with the authorised payment provider.'
    };
  }

}
