/**
 * Marketplace courier orchestration.
 * Quotes are compared only across explicitly approved, insured providers.
 * Booking is allowed only after TradeSafe confirms escrow funds are received.
 */
export function createMarketplaceFulfillmentService({ transport, marketplaceStore, transactionStore, tradeSafe } = {}) {
  if (!transport || typeof transport.getMarketplaceLiveQuotes !== 'function' ||
      typeof transport.bookLiveDelivery !== 'function' ||
      !marketplaceStore?.saveCourierQuote || !transactionStore?.getTransactionForActor || !transactionStore?.getTransactionForSystem ||
      !transactionStore?.getCourierQuote || !transactionStore?.recordCourierBooking ||
      !transactionStore?.recordCourierTrackingEvent || !tradeSafe) {
    throw new TypeError('MARKETPLACE_FULFILMENT_DEPENDENCIES_REQUIRED');
  }

  return Object.freeze({
    async quoteDelivery({ pickupLocation, dropoffLocation, items, totalWeightKg, insuredValueCents } = {}) {
      if (!pickupLocation || !dropoffLocation || !Array.isArray(items) || !items.length ||
          !Number.isSafeInteger(insuredValueCents) || insuredValueCents < 1) {
        return { ok:false, code:'MARKETPLACE_DELIVERY_QUOTE_INPUT_INVALID' };
      }
      const result = await transport.getMarketplaceLiveQuotes({
        pickupLocation,dropoffLocation,items,totalWeightKg,insuredValueCents
      });
      if (!result?.quotes?.length) return { ok:false, code:result?.errorCode || 'NO_INSURED_COURIER_QUOTES' };
      const saved = [];
      for (const quote of result.quotes) {
        const row = await marketplaceStore.saveCourierQuote({
          providerId:quote.providerId,providerName:quote.providerName,
          providerQuoteRef:quote.providerQuoteId,basePriceCents:quote.rawQuoteCents,
          serviceLevel:quote.serviceLevel || 'STANDARD',etaMinutes:quote.etaMinutes,
          expiresAt:Date.parse(quote.expiresAt),
          insuredValueCents,
          quoteDetails:{ insuranceIncluded:quote.insuranceIncluded,
            insuranceCoverageCents:quote.insuranceCoverageCents,
            serviceLevel:quote.serviceLevel || 'STANDARD',
            providerTermsUrl:quote.providerTermsUrl || null }
        });
        if (row.ok) saved.push(row.quote);
      }
      if (!saved.length) return { ok:false, code:'MARKETPLACE_COURIER_QUOTES_NOT_PERSISTED' };
      saved.sort((a,b)=>a.customerPriceCents-b.customerPriceCents);
      return { ok:true, cheapestQuote:saved[0], quotes:saved };
    },

    async bookDelivery({ transactionId, actorId, quoteId, systemAuthorized = false } = {}) {
      const deal = systemAuthorized
        ? await transactionStore.getTransactionForSystem({transactionId})
        : await transactionStore.getTransactionForActor({transactionId,actorId});
      if (!deal.ok) return deal;
      if (!systemAuthorized && deal.transaction.partyRole !== 'SELLER') {
        return { ok:false,code:'MARKETPLACE_SELLER_ACTION_ONLY' };
      }
      if (!['FUNDS_RECEIVED','COURIER_BOOKING'].includes(deal.transaction.status)) {
        return { ok:false, code:'MARKETPLACE_ESCROW_NOT_FUNDED' };
      }
      const selectedQuoteId = quoteId || deal.transaction.courierQuoteId;
      const quoteResult = await transactionStore.getCourierQuote({quoteId:selectedQuoteId});
      if (!quoteResult.ok || quoteResult.quote.expired) return { ok:false, code:'MARKETPLACE_COURIER_QUOTE_EXPIRED' };
      const quote = quoteResult.quote;
      if (selectedQuoteId !== deal.transaction.courierQuoteId ||
          quote.providerId !== deal.transaction.record.courierProviderId ||
          quote.providerQuoteRef !== deal.transaction.record.courierProviderQuoteRef) {
        return { ok:false, code:'MARKETPLACE_COURIER_QUOTE_MISMATCH' };
      }
      const allocationId = deal.transaction.record.tradesafeAllocationId;
      if (!allocationId) return { ok:false, code:'TRADESAFE_ALLOCATION_REFERENCE_MISSING' };

      // Start the TradeSafe allocation before releasing the parcel to a courier.
      // This guarantees the dispute path is available even if a courier webhook
      // arrives immediately after booking. It does not call either 24-hour
      // auto-accept mutation (allocationInTransit / allocationCompleteDelivery).
      let deliveryState;
      try {
        const providerTransaction = await tradeSafe.getTransaction(deal.transaction.tradesafeTransactionId);
        const allocation = providerTransaction?.allocations?.find(item=>item.id===allocationId);
        const currentState=String(allocation?.state || '').toUpperCase();
        if (currentState === 'INITIATED') {
          deliveryState=allocation.state;
        } else if (currentState === 'CREATED') {
          const started=await tradeSafe.startAllocationDelivery(allocationId);
          deliveryState=started.state;
        } else {
          return {ok:false,code:'TRADESAFE_ALLOCATION_NOT_READY_FOR_DELIVERY',providerState:currentState || null};
        }
      } catch {
        // Resolve an ambiguous start response before deciding whether to stop.
        try {
          const current=await tradeSafe.getTransaction(deal.transaction.tradesafeTransactionId);
          const allocation=current?.allocations?.find(item=>item.id===allocationId);
          if (String(allocation?.state || '').toUpperCase() !== 'INITIATED') {
            return {ok:false,code:'TRADESAFE_DELIVERY_START_UNCONFIRMED'};
          }
          deliveryState=allocation.state;
        } catch {
          return {ok:false,code:'TRADESAFE_DELIVERY_START_UNCONFIRMED'};
        }
      }

      const details = deal.transaction.record.fulfilmentDetails;
      let booking = deal.transaction.record.courierBookingId
        ? {success:true,bookingId:deal.transaction.record.courierBookingId,
            trackingUrl:deal.transaction.record.courierTrackingUrl || null,
            etaMinutes:deal.transaction.record.courierEtaMinutes || null,replay:true}
        : await transport.bookLiveDelivery({
            orderId:transactionId,providerId:quote.providerId,providerQuoteId:quote.providerQuoteRef,
            pickupLocation:details.pickupLocation,dropoffLocation:details.dropoffLocation,items:details.items
          });
      if (!booking?.success) return { ok:false, code:booking?.errorCode || 'MARKETPLACE_COURIER_BOOKING_FAILED',
        tradeSafeDeliveryStarted:true,tradeSafeDeliveryState:deliveryState };
      if (!booking.replay) {
        const saved = await transactionStore.recordCourierBooking({
          transactionId,bookingId:booking.bookingId,trackingUrl:booking.trackingUrl,etaMinutes:booking.etaMinutes
        });
        if (!saved.ok) return { ok:false, code:'MARKETPLACE_COURIER_BOOKING_RECONCILIATION_REQUIRED',
          bookingRecordedByProvider:true,tradeSafeDeliveryStarted:true };
      }
      return { ok:true,bookingId:booking.bookingId,trackingUrl:booking.trackingUrl || null,
        etaMinutes:booking.etaMinutes,tradeSafeDeliveryState:deliveryState,replay:booking.replay===true };
    },

    async acceptDelivery({ transactionId, actorId } = {}) {
      const deal = await transactionStore.getTransactionForActor({transactionId,actorId});
      if (!deal.ok) return deal;
      if (deal.transaction.partyRole !== 'BUYER') return { ok:false,code:'MARKETPLACE_BUYER_ACTION_ONLY' };
      if (!['DELIVERED','INSPECTION'].includes(deal.transaction.status)) {
        return { ok:false,code:'MARKETPLACE_INSPECTION_NOT_STARTED' };
      }
      const allocationId = deal.transaction.record.tradesafeAllocationId;
      if (!allocationId) return { ok:false,code:'TRADESAFE_ALLOCATION_REFERENCE_MISSING' };
      try {
        const result = await tradeSafe.acceptAllocationDelivery(allocationId);
        return { ok:true,providerState:result.state,releaseManagedBy:'TRADESAFE' };
      } catch { return { ok:false,code:'TRADESAFE_ACCEPTANCE_UNCONFIRMED' }; }
    },

    async disputeDelivery({ transactionId, actorId } = {}) {
      const deal = await transactionStore.getTransactionForActor({transactionId,actorId});
      if (!deal.ok) return deal;
      if (deal.transaction.partyRole !== 'BUYER') return { ok:false,code:'MARKETPLACE_BUYER_ACTION_ONLY' };
      if (!['COURIER_BOOKING','DISPATCHED','DELIVERED','INSPECTION'].includes(deal.transaction.status)) {
        return { ok:false,code:'MARKETPLACE_DISPUTE_WINDOW_NOT_OPEN' };
      }
      const allocationId = deal.transaction.record.tradesafeAllocationId;
      if (!allocationId) return { ok:false,code:'TRADESAFE_ALLOCATION_REFERENCE_MISSING' };
      try {
        const result = await tradeSafe.disputeAllocationDelivery(allocationId);
        return { ok:true,providerState:result.state,disputeManagedBy:'TRADESAFE',
          note:'TradeSafe may require the parties to continue the dispute in its own interface.' };
      } catch { return { ok:false,code:'TRADESAFE_DISPUTE_UNCONFIRMED' }; }
    },

    async cancelDeal({ transactionId, actorId, reason } = {}) {
      const deal = await transactionStore.getTransactionForActor({transactionId,actorId});
      if (!deal.ok) return deal;
      if (!['AWAITING_PAYMENT','FUNDS_RECEIVED','COURIER_BOOKING'].includes(deal.transaction.status)) {
        return { ok:false,code:'MARKETPLACE_CANCELLATION_NOT_AVAILABLE' };
      }
      try {
        const result = await tradeSafe.cancelTransaction(
          deal.transaction.tradesafeTransactionId,
          String(reason || 'Marketplace transaction cancelled').slice(0,500)
        );
        return { ok:true,providerState:result.state,cancellationManagedBy:'TRADESAFE' };
      } catch { return { ok:false,code:'TRADESAFE_CANCELLATION_UNCONFIRMED' }; }
    },

    async recordTracking({ transactionId, providerEventId, eventType, details = {} } = {}) {
      const normalizedEventType = String(eventType || '').trim().toUpperCase();
      const deal = await transactionStore.getTransactionForSystem({transactionId});
      if (!deal.ok) return deal;
      if (typeof details.providerId !== 'string' ||
          details.providerId !== deal.transaction.record.courierProviderId) {
        return { ok:false,code:'MARKETPLACE_COURIER_PROVIDER_MISMATCH' };
      }
      if (typeof details.bookingId !== 'string' ||
          details.bookingId !== deal.transaction.record.courierBookingId) {
        return { ok:false,code:'MARKETPLACE_COURIER_BOOKING_MISMATCH' };
      }
      const event = await transactionStore.recordCourierTrackingEvent({
        transactionId,providerEventId,eventType:normalizedEventType,details
      });
      if (!event.ok) return event;
      // A repeated LOST/DAMAGED webhook must retry TradeSafe reconciliation:
      // the event may have been persisted before a transient provider failure.
      if (event.replay && !['LOST','DAMAGED'].includes(normalizedEventType)) {
        return {ok:true,status:deal.transaction.status,replay:true};
      }
      if (normalizedEventType === 'DELIVERED') {
        // Do not call allocationInTransit/allocationCompleteDelivery here:
        // TradeSafe's documented versions of those mutations can auto-accept
        // and release funds after a 24-hour response window. The buyer must
        // explicitly accept or dispute after inspection in mrAI.
        return { ok:true,status:event.status || 'INSPECTION',inspectionManagedBy:'MRAI_BUYER_CONFIRMATION',
          escrowManagedBy:'TRADESAFE',automaticReleaseDisabled:true };
      }
      if (normalizedEventType === 'DELIVERY_FAILED') {
        return { ok:true,recorded:true,nextAction:'COURIER_FAILURE_REQUIRES_RECONCILIATION' };
      }
      if (['LOST','DAMAGED'].includes(normalizedEventType)) {
        const allocationId = deal.transaction.record.tradesafeAllocationId;
        if (!allocationId) return { ok:false,code:'TRADESAFE_ALLOCATION_REFERENCE_MISSING' };
        try {
          let providerState;
          try {
            const result = await tradeSafe.disputeAllocationDelivery(allocationId);
            providerState=result.state;
          } catch {
            // The provider may have accepted the mutation but the response was
            // lost. Re-read its authoritative allocation state before retrying.
            const current = await tradeSafe.getTransaction(deal.transaction.tradesafeTransactionId);
            const allocation = current?.allocations?.find(item=>item.id===allocationId);
            providerState=allocation?.state;
            if (String(providerState || '').toUpperCase() !== 'DISPUTED') {
              return {ok:false,code:'TRADESAFE_COURIER_EVENT_RECONCILIATION_REQUIRED',replay:event.replay===true};
            }
          }
          if (String(providerState || '').toUpperCase() !== 'DISPUTED') {
            return {ok:false,code:'TRADESAFE_COURIER_DISPUTE_NOT_CONFIRMED',replay:event.replay===true};
          }
          if (!transactionStore.recordProviderEvent) {
            return { ok:false,code:'MARKETPLACE_DISPUTE_STATE_RECONCILIATION_UNAVAILABLE' };
          }
          const reconciled = await transactionStore.recordProviderEvent({
            transactionId,providerEventId:('courier-dispute:'+providerEventId).slice(0,240),
            eventType:'DISPUTED',details:{courierEventType:normalizedEventType,providerState}
          });
          if (!reconciled.ok) return { ok:false,code:'MARKETPLACE_DISPUTE_STATE_RECONCILIATION_FAILED' };
          return { ok:true,status:reconciled.status || 'DISPUTED',providerState,disputeManagedBy:'TRADESAFE',
            replay:event.replay===true };
        } catch {
          return { ok:false,code:'TRADESAFE_COURIER_EVENT_RECONCILIATION_REQUIRED',replay:event.replay===true };
        }
      }
      return { ok:true,recorded:true,status:event.status || deal.transaction.status,
        escrowManagedBy:'TRADESAFE' };
    }
  });
}
