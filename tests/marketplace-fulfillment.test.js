import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketplaceFulfillmentService } from '../src/commerce/marketplaceFulfillmentService.js';

function setup(status = 'FUNDS_RECEIVED', partyRole = 'BUYER', disputeFails = false, existingBooking = true) {
  const calls = [];
  const quote = {
    quoteId:'MPQ-quote1',providerId:'picup',providerName:'Picup',
    providerQuoteRef:'provider-quote-1',basePriceCents:10000,markupCents:2000,
    customerPriceCents:12000,expired:false,
    details:{insuranceIncluded:true,insuranceCoverageCents:50000}
  };
  const deal = {
    ok:true,
    transaction:{
      transactionId:'MPT-deal1',status,partyRole,courierQuoteId:quote.quoteId,
      record:{
        courierProviderId:'picup',courierProviderQuoteRef:'provider-quote-1',courierBookingId:existingBooking ? 'booking-1' : null,
        tradesafeAllocationId:'ts-allocation-1',
        fulfilmentDetails:{pickupLocation:'A, Johannesburg',dropoffLocation:'B, Pretoria',items:[{name:'Laptop'}]}
      }
    }
  };
  const transport = {
    async getMarketplaceLiveQuotes(input) {
      calls.push(['quote',input]);
      return {quotes:[
        {providerId:'picup',providerName:'Picup',providerQuoteId:'q1',rawQuoteCents:10000,
          etaMinutes:90,expiresAt:new Date(Date.now()+60000).toISOString(),insuranceIncluded:true,
          insuranceCoverageCents:50000,serviceLevel:'STANDARD'},
        {providerId:'ram',providerName:'RAM',providerQuoteId:'q2',rawQuoteCents:12000,
          etaMinutes:70,expiresAt:new Date(Date.now()+60000).toISOString(),insuranceIncluded:true,
          insuranceCoverageCents:50000,serviceLevel:'EXPRESS'}
      ]};
    },
    async bookLiveDelivery(input) {
      calls.push(['book',input]);
      return {success:true,bookingId:'booking-1',trackingUrl:'https://courier.example/track/1',etaMinutes:90};
    }
  };
  const marketplaceStore = {
    async saveCourierQuote(input) {
      calls.push(['saveQuote',input]);
      return {ok:true,quote:{quoteId:input.providerQuoteRef,providerId:input.providerId,
        providerName:input.providerName,providerQuoteRef:input.providerQuoteRef,
        basePriceCents:input.basePriceCents,markupCents:2000,
        customerPriceCents:input.basePriceCents+2000,expiresAt:input.expiresAt}};
    }
  };
  const transactionStore = {
    async getTransactionForActor() { return deal; },
    async getTransactionForSystem() { return deal; },
    async getCourierQuote() { return {ok:true,quote}; },
    async recordCourierBooking(input) { calls.push(['recordBooking',input]); return {ok:true}; },
    async recordCourierTrackingEvent(input) { calls.push(['tracking',input]); return {ok:true,status:'DISPATCHED'}; },
    async recordProviderEvent(input) { calls.push(['providerEvent',input]); return {ok:true,status:'DISPUTED'}; }
  };
  const tradeSafe = {
    async startAllocationDelivery(id) { calls.push(['startDelivery',id]); return {id,state:'INITIATED'}; },
    async markAllocationInTransit(id) { calls.push(['inTransit',id]); return {id,state:'IN_TRANSIT'}; },
    async completeAllocationDelivery(id) { calls.push(['completeDelivery',id]); return {id,state:'DELIVERED'}; },
    async disputeAllocationDelivery(id) { calls.push(['disputeDelivery',id]); if(this.failDispute) throw new Error('provider unavailable'); this.disputed=true; return {id,state:'DISPUTED'}; },
    failDispute:disputeFails,
    disputed:false,
    async getTransaction() { calls.push(['getTradeSafeTransaction']); const state=this.disputed?'DISPUTED':'INITIATED'; return {state,allocations:[{id:'ts-allocation-1',state}]}; }
  };
  return { service:createMarketplaceFulfillmentService({transport,marketplaceStore,transactionStore,tradeSafe}),calls,transactionStore,tradeSafe };
}

test('marketplace quote selection persists approved insured courier options and returns cheapest customer price', async () => {
  const {service,calls}=setup();
  const result=await service.quoteDelivery({
    pickupLocation:'A, Johannesburg',dropoffLocation:'B, Pretoria',items:[{name:'Laptop'}],
    insuredValueCents:40000,totalWeightKg:2
  });
  assert.equal(result.ok,true);
  assert.equal(result.cheapestQuote.providerName,'Picup');
  assert.equal(result.cheapestQuote.customerPriceCents,12000);
  assert.equal(calls.filter(c=>c[0]==='saveQuote').length,2);
});

test('marketplace courier booking is blocked until TradeSafe confirms funds received', async () => {
  const {service,calls}=setup('AWAITING_PAYMENT','SELLER');
  const result=await service.bookDelivery({transactionId:'MPT-deal1',actorId:'whatsapp-actor',quoteId:'MPQ-quote1'});
  assert.equal(result.code,'MARKETPLACE_ESCROW_NOT_FUNDED');
  assert.equal(calls.some(c=>c[0]==='book'),false);
});



test('system books the already-approved courier automatically after TradeSafe funds clear', async () => {
  const {service,calls}=setup('FUNDS_RECEIVED','BUYER',false,false);
  const result=await service.bookDelivery({transactionId:'MPT-deal1',systemAuthorized:true});
  assert.equal(result.ok,true);
  assert.equal(result.bookingId,'booking-1');
  assert.ok(calls.some(c=>c[0]==='book'));
  assert.ok(calls.some(c=>c[0]==='startDelivery'));
  assert.ok(calls.findIndex(c=>c[0]==='getTradeSafeTransaction') < calls.findIndex(c=>c[0]==='book'),
    'TradeSafe delivery must be started/reconciled before courier booking');
});

test('buyer cannot initiate courier booking on the seller behalf', async () => {
  const {service,calls}=setup('FUNDS_RECEIVED','BUYER');
  const result=await service.bookDelivery({transactionId:'MPT-deal1',actorId:'whatsapp-actor',quoteId:'MPQ-quote1'});
  assert.equal(result.code,'MARKETPLACE_SELLER_ACTION_ONLY');
  assert.equal(calls.some(c=>c[0]==='book'),false);
});

test('marketplace courier booking uses the selected quote and starts delivery through TradeSafe', async () => {
  const {service,calls}=setup('FUNDS_RECEIVED','SELLER',false,false);
  const result=await service.bookDelivery({transactionId:'MPT-deal1',actorId:'whatsapp-actor',quoteId:'MPQ-quote1'});
  assert.equal(result.ok,true);
  assert.equal(result.bookingId,'booking-1');
  assert.ok(calls.some(c=>c[0]==='startDelivery' && c[1]==='ts-allocation-1'));
});


test('courier tracking is rejected unless both provider and booking identities match', async () => {
  const {service,calls}=setup('DISPATCHED','BUYER');
  const missing = await service.recordTracking({
    transactionId:'MPT-deal1',providerEventId:'evt-no-booking',eventType:'delivered',
    details:{providerId:'picup'}
  });
  assert.equal(missing.code,'MARKETPLACE_COURIER_BOOKING_MISMATCH');
  const wrongProvider = await service.recordTracking({
    transactionId:'MPT-deal1',providerEventId:'evt-wrong-provider',eventType:'delivered',
    details:{providerId:'unapproved',bookingId:'booking-1'}
  });
  assert.equal(wrongProvider.code,'MARKETPLACE_COURIER_PROVIDER_MISMATCH');
  assert.equal(calls.some(c=>c[0]==='tracking'),false);
});

test('courier delivery opens buyer inspection without triggering TradeSafe auto-acceptance', async () => {
  const {service,calls}=setup();
  const result=await service.recordTracking({
    transactionId:'MPT-deal1',providerEventId:'evt-1',eventType:'delivered',
    details:{providerId:'picup',bookingId:'booking-1'}
  });
  assert.equal(result.ok,true);
  assert.equal(result.status,'INSPECTION');
  assert.equal(result.inspectionManagedBy,'MRAI_BUYER_CONFIRMATION');
  assert.equal(result.escrowManagedBy,'TRADESAFE');
  assert.equal(result.automaticReleaseDisabled,true);
  assert.equal(calls.some(c=>c[0]==='completeDelivery'),false);
  assert.equal(calls.some(c=>c[0]==='inTransit'),false);
});


test('courier damage is not marked disputed until TradeSafe confirms the dispute', async () => {
  const {service,calls}=setup('DISPATCHED','BUYER');
  const result=await service.recordTracking({
    transactionId:'MPT-deal1',providerEventId:'evt-damaged-1',eventType:'damaged',
    details:{providerId:'picup',bookingId:'booking-1'}
  });
  assert.equal(result.ok,true);
  assert.equal(result.status,'DISPUTED');
  assert.ok(calls.some(c=>c[0]==='disputeDelivery'));
  assert.ok(calls.some(c=>c[0]==='providerEvent' && c[1].eventType==='DISPUTED'));
});

test('replayed LOST or DAMAGED courier events retry TradeSafe after a transient failure', async () => {
  const {service,calls,transactionStore,tradeSafe}=setup('DISPATCHED','BUYER',true);
  const input={
    transactionId:'MPT-deal1',providerEventId:'evt-damaged-retry',eventType:'damaged',
    details:{providerId:'picup',bookingId:'booking-1'}
  };
  const first=await service.recordTracking(input);
  assert.equal(first.ok,false);
  assert.equal(first.code,'TRADESAFE_COURIER_EVENT_RECONCILIATION_REQUIRED');
  tradeSafe.failDispute=false;
  transactionStore.recordCourierTrackingEvent=async()=>({ok:true,replay:true,status:'DISPATCHED'});
  const retry=await service.recordTracking(input);
  assert.equal(retry.ok,true);
  assert.equal(retry.status,'DISPUTED');
  assert.equal(retry.replay,true);
  assert.equal(calls.filter(call=>call[0]==='disputeDelivery').length,2);
  assert.ok(calls.some(call=>call[0]==='providerEvent' && call[1].eventType==='DISPUTED'));
});

test('courier damage does not create a local dispute when TradeSafe is unavailable', async () => {
  const {service,calls}=setup('DISPATCHED','BUYER',true);
  const result=await service.recordTracking({
    transactionId:'MPT-deal1',providerEventId:'evt-damaged-2',eventType:'damaged',
    details:{providerId:'picup',bookingId:'booking-1'}
  });
  assert.equal(result.ok,false);
  assert.equal(result.code,'TRADESAFE_COURIER_EVENT_RECONCILIATION_REQUIRED');
  assert.equal(calls.some(c=>c[0]==='providerEvent'),false);
});

test('only the buyer can accept delivery through TradeSafe', async () => {
  const {service,calls}=setup('INSPECTION','BUYER');
  const result=await service.acceptDelivery({transactionId:'MPT-deal1',actorId:'whatsapp-actor'});
  assert.equal(result.ok,true);
  assert.equal(result.releaseManagedBy,'TRADESAFE');
  assert.ok(calls.some(c=>c[0]==='acceptDelivery' && c[1]==='ts-allocation-1'));
});

test('seller cannot accept the buyer inspection on their behalf', async () => {
  const {service}=setup('INSPECTION','SELLER');
  const result=await service.acceptDelivery({transactionId:'MPT-deal1',actorId:'whatsapp-actor'});
  assert.equal(result.code,'MARKETPLACE_BUYER_ACTION_ONLY');
});

test('only the buyer can raise a TradeSafe delivery dispute', async () => {
  const {service}=setup('INSPECTION','BUYER');
  const result=await service.disputeDelivery({transactionId:'MPT-deal1',actorId:'whatsapp-actor'});
  assert.equal(result.ok,true);
  assert.equal(result.disputeManagedBy,'TRADESAFE');
  assert.ok(calls.some(c=>c[0]==='disputeDelivery' && c[1]==='ts-allocation-1'));
});

test('cancellation is blocked after courier dispatch', async () => {
  const {service}=setup('DISPATCHED','BUYER');
  const result=await service.cancelDeal({transactionId:'MPT-deal1',actorId:'whatsapp-actor',reason:'Changed mind'});
  assert.equal(result.code,'MARKETPLACE_CANCELLATION_NOT_AVAILABLE');
});
