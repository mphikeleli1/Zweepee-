/**
 * P2P trust-profile support.
 *
 * mrAI does not hold, escrow, or release customer funds. Payment and delivery
 * must be handled by the authorised payment and courier providers.
 */
export class P2PCommerceEngine {
  constructor(db) {
    this.db = db;
    this.sellerTrustScores = new Map();
  }

  getSellerTrustProfile(sellerId) {
    const profile = this.sellerTrustScores.get(sellerId) || {
      sellerId, completedDeals: 0, disputeCount: 0, trustScore: 100,
      isVerifiedSeller: false, badgeText: '⭐ New Seller'
    };
    if (profile.completedDeals >= 5 && profile.trustScore >= 95) {
      profile.isVerifiedSeller = true;
      profile.badgeText = '🛡️ VERIFIED TRUSTED SELLER (100% Safety Rating)';
    }
    return profile;
  }

  recordCompletedDeal(sellerId) {
    const profile = this.getSellerTrustProfile(sellerId);
    profile.completedDeals += 1;
    profile.trustScore = Math.min(100, Math.round(
      (profile.completedDeals / (profile.completedDeals + profile.disputeCount)) * 100
    ));
    if (profile.completedDeals >= 5 && profile.trustScore >= 95) {
      profile.isVerifiedSeller = true;
      profile.badgeText = '🛡️ VERIFIED TRUSTED SELLER (100% Safety Rating)';
    }
    this.sellerTrustScores.set(sellerId, profile);
    return profile;
  }

  createP2PEscrowHold() {
    return {
      success: false,
      status: 'ESCROW_NOT_SUPPORTED',
      message: 'mrAI does not hold or escrow customer funds. Use the authorised payment provider; no funds have been held.'
    };
  }

  verifySelfCollectEscrowPin() {
    return {
      success: false,
      status: 'SELF_COLLECTION_RETIRED',
      message: 'Self-collection and face-to-face escrow PIN release are not supported. mrAI uses courier-fulfilled Pay & Collect only.'
    };
  }

  buyerReleaseEscrowEarly() {
    return {
      success: false,
      status: 'ESCROW_NOT_SUPPORTED',
      message: 'mrAI does not hold or release customer funds. No funds have been released.'
    };
  }
}
