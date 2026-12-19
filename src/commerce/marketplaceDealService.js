/**
 * Creates the one and only marketplace escrow through TradeSafe.
 * mrAI stores references and workflow evidence; it never holds customer funds.
 *
 * Marketplace economics: TradeSafe deducts the configured commission from the
 * seller's sale proceeds only after successful completion. Courier charges are
 * separate, paid by the buyer, and never funded or subsidised by mrAI.
 */
const validActor = value => typeof value === 'string' && value.trim().length >= 5 && value.length <= 160;
const validMoney = value => Number.isSafeInteger(value) && value > 0 && value <= 1000000000000;
const validTransactionId = value => typeof value === 'string' && /^MPT-[A-Za-z0-9-]{12,80}$/.test(value);

export function createMarketplaceDealService({ transactionStore, tradeSafe, agentTokenId, commissionRateBps, pricingConfig, db, env } = {}) {
  const rawCommissionRate = commissionRateBps ?? pricingConfig?.MARKETPLACE_COMMISSION_BPS ?? env?.MARKETPLACE_COMMISSION_BPS;
  const configuredCommissionRateBps = typeof rawCommissionRate === 'number'
    ? rawCommissionRate
    : typeof rawCommissionRate === 'string' && /^\d+$/.test(rawCommissionRate)
      ? Number(rawCommissionRate) : NaN;
  if (!transactionStore?.getTradeSafeDealPreparation ||
      !transactionStore?.getDealByInboundEvent ||
      !transactionStore?.reserveListingForDeal ||
      !transactionStore?.recordTradeSafeReservation ||
      !transactionStore?.releaseListingReservation ||
      !transactionStore?.createDeal ||
      !tradeSafe?.createTransaction || !tradeSafe?.createCheckoutLink || !tradeSafe?.getTransaction) {
    throw new TypeError('MARKETPLACE_DEAL_SERVICE_DEPENDENCIES_REQUIRED');
  }

  return Object.freeze({
    async createDeal({ listingId,buyerActorId,salePriceCents,quoteId,inspectionDays=3,
      fulfilmentDetails={},inboundEventId=null,transactionId } = {}) {
      if (!validActor(buyerActorId) || typeof listingId !== 'string' ||
          !validMoney(salePriceCents) || typeof quoteId !== 'string' ||
          !Number.isInteger(inspectionDays) || inspectionDays < 1 || inspectionDays > 30 ||
          !validTransactionId(transactionId) ||
          !fulfilmentDetails?.dropoffLocation ||
          !Array.isArray(fulfilmentDetails?.items) || !fulfilmentDetails.items.length) {
        return {ok:false,code:'MARKETPLACE_DEAL_INPUT_INVALID'};
      }
      if (typeof agentTokenId !== 'string' || !agentTokenId.trim()) {
        return {ok:false,code:'TRADESAFE_MARKETPLACE_AGENT_TOKEN_NOT_CONFIGURED'};
      }
      // Configure as integer basis points (200 = 2.00%). No implicit default:
      // an unset or invalid commercial rate must stop checkout, not guess.
      let effectiveCommissionRateBps = configuredCommissionRateBps;
      if (db?.prepare) {
        try {
          const pricingRow = await db.prepare('SELECT value FROM pricing_config WHERE key=? LIMIT 1')
            .bind('MARKETPLACE_COMMISSION_BPS').first();
          effectiveCommissionRateBps = Number(pricingRow?.value);
        } catch {
          return {ok:false,code:'MARKETPLACE_COMMISSION_RATE_NOT_CONFIGURED'};
        }
      }
      if (!Number.isInteger(effectiveCommissionRateBps) || effectiveCommissionRateBps < 0 || effectiveCommissionRateBps > 10000) {
        return {ok:false,code:'MARKETPLACE_COMMISSION_RATE_NOT_CONFIGURED'};
      }
      // The buyer-facing total includes delivery, but TradeSafe checkout currently
      // creates only the seller allocation. Do not create or reserve an escrow
      // until the courier beneficiary split and its release/dispute lifecycle are
      // implemented against TradeSafe's confirmed GraphQL contract.
      return {ok:false,code:'MARKETPLACE_COURIER_ESCROW_SPLIT_NOT_IMPLEMENTED'};
      if (inboundEventId !== null) {
        const prior = await transactionStore.getDealByInboundEvent({buyerActorId,inboundEventId});
        if (prior.ok) return prior;
        if (prior.code !== 'MARKETPLACE_DEAL_NOT_FOUND') return prior;
      }

      const prepared = await transactionStore.getTradeSafeDealPreparation({
        listingId,buyerActorId,salePriceCents,quoteId
      });
      if (!prepared.ok) return prepared;
      if (typeof prepared.listing.pickupAddress !== 'string' || prepared.listing.pickupAddress.trim().length < 8) {
        return {ok:false,code:'MARKETPLACE_SELLER_PICKUP_ADDRESS_UNAVAILABLE'};
      }
      const privateFulfilmentDetails = { ...fulfilmentDetails, pickupLocation:prepared.listing.pickupAddress };
      const reservation = await transactionStore.reserveListingForDeal({
        listingId,buyerActorId,transactionId,ttlMs:7*86400000
      });
      if (!reservation.ok) return reservation;
      if (reservation.replay) {
        const existing=await transactionStore.getTransactionForSystem({transactionId});
        if (existing.ok && reservation.providerTransactionId &&
            existing.transaction.tradesafeTransactionId===reservation.providerTransactionId &&
            existing.transaction.record?.paymentUrl) {
          return {ok:true,transactionId,status:existing.transaction.status,
            salePriceCents:existing.transaction.salePriceCents,
            courierTotalCents:existing.transaction.courierTotalCents,
            paymentUrl:existing.transaction.record.paymentUrl,replay:true};
        }
        return {ok:false,code:'MARKETPLACE_DEAL_SETUP_REQUIRES_RECONCILIATION',
          transactionId,providerTransactionId:reservation.providerTransactionId || null};
      }

      const title = prepared.listing.title.slice(0,160);
      const description = 'mrAI Marketplace sale. Approved courier delivery only. ' +
        'Buyer inspection period: '+inspectionDays+' day(s). ' +
        'Courier delivery is coordinated by mrAI; personal collection is not supported.';
      let providerTransaction;
      try {
        providerTransaction = await tradeSafe.createTransaction({
          title,description,industry:'GENERAL_GOODS_SERVICES',currency:'ZAR',
          workflow:'STANDARD',reference:transactionId,feeAllocation:'SELLER',
          allocations:{create:[{
            title,description:'Sale proceeds payable to seller after buyer acceptance.',
            value:salePriceCents/100,daysToDeliver:7,daysToInspect:inspectionDays
          }]},
          parties:{create:[
            {token:prepared.buyerTokenId,role:'BUYER'},
            {token:prepared.sellerTokenId,role:'SELLER'},
            {token:agentTokenId,role:'AGENT',fee:effectiveCommissionRateBps/100,
              feeType:'PERCENT',feeAllocation:'SELLER'}
          ]}
        });
      } catch {
        // A network timeout may happen after TradeSafe created the transaction.
        // Keep the listing reserved; never risk a second escrow for the same item.
        return {ok:false,code:'TRADESAFE_CREATE_OUTCOME_UNCERTAIN',transactionId,
          listingReserved:true,manualReconciliationRequired:true};
      }

      const providerReferenceSaved = await transactionStore.recordTradeSafeReservation({
        listingId,transactionId,providerTransactionId:providerTransaction.id
      });
      if (!providerReferenceSaved.ok) {
        return {ok:false,code:'TRADESAFE_RESERVATION_RECONCILIATION_REQUIRED',transactionId,
          providerTransactionId:providerTransaction.id,listingReserved:true,manualReconciliationRequired:true};
      }

      let paymentUrl, providerRecord;
      try {
        paymentUrl = await tradeSafe.createCheckoutLink(providerTransaction.id);
        providerRecord = await tradeSafe.getTransaction(providerTransaction.id);
      } catch {
        return {ok:false,code:'TRADESAFE_CHECKOUT_RECONCILIATION_REQUIRED',transactionId,
          providerTransactionId:providerTransaction.id,listingReserved:true,
          manualReconciliationRequired:true};
      }
      const allocations = Array.isArray(providerRecord?.allocations) ? providerRecord.allocations : [];
      if (allocations.length !== 1 || typeof allocations[0]?.id !== 'string' ||
          !Number.isFinite(Number(allocations[0]?.value)) ||
          Math.round(Number(allocations[0].value)*100) !== salePriceCents) {
        return {ok:false,code:'TRADESAFE_ALLOCATION_RECONCILIATION_REQUIRED',transactionId,
          providerTransactionId:providerTransaction.id,listingReserved:true,
          manualReconciliationRequired:true};
      }

      const saved = await transactionStore.createDeal({
        listingId,buyerActorId,salePriceCents,quoteId,inspectionDays,
        tradesafeTransactionId:providerTransaction.id,tradesafeAllocationId:allocations[0].id,
        tradesafeReference:providerTransaction.reference || transactionId,paymentUrl,
        fulfilmentDetails:privateFulfilmentDetails,inboundEventId,transactionId
      });
      if (!saved.ok) {
        return {ok:false,code:'MARKETPLACE_LOCAL_ESCROW_RECONCILIATION_REQUIRED',transactionId,
          providerTransactionId:providerTransaction.id,listingReserved:true,
          manualReconciliationRequired:true};
      }
      return saved;
    }
  });
}
