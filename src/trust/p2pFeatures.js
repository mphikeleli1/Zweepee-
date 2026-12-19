/**
 * Legacy P2P compatibility boundary.
 * TradeSafe is the only escrow/funds custodian for mrAI Marketplace.
 * Seller reputation must be derived from durable, completed transaction evidence.
 */
export class P2PCommerceEngine {
  constructor(db = null) {
    this.db = db;
  }

  getSellerTrustProfile(sellerId) {
    return {
      sellerId: typeof sellerId === 'string' ? sellerId : null,
      completedDeals: null,
      disputeCount: null,
      trustScore: null,
      isVerifiedSeller: false,
      badgeText: 'New seller — transaction history not yet established'
    };
  }

  recordCompletedDeal() {
    return {
      success: false,
      status: 'PERSISTED_TRANSACTION_EVIDENCE_REQUIRED',
      message: 'Seller reputation changes only after a completed TradeSafe transaction is reconciled.'
    };
  }

  createP2PEscrowHold({ transactionId } = {}) {
    return {
      success: false,
      status: 'TRADESAFE_REQUIRED',
      transactionId: transactionId || null,
      message: 'TradeSafe is the sole escrow provider. mrAI never holds or releases customer funds.'
    };
  }

  verifySelfCollectEscrowPin() {
    return {
      success: false,
      status: 'SELF_COLLECTION_RETIRED',
      message: 'Personal collection is not supported. All marketplace goods use approved courier delivery and TradeSafe escrow.'
    };
  }

  buyerReleaseEscrowEarly(transactionId) {
    return {
      success: false,
      status: 'TRADESAFE_REQUIRED',
      transactionId: transactionId || null,
      message: 'Only TradeSafe can accept delivery, resolve a dispute or release escrow funds.'
    };
  }
}
