import test from 'node:test';
import assert from 'node:assert/strict';
import { createUniversalMerchantCourierCoordinator } from '../src/core/commerce/universalMerchantCourierCoordinator.js';

function makeOrder(overrides = {}) {
  return {
    actor_id:'actor-1',order_id:'order-1',fulfilment_method:'DELIVERY',
    payment_status:'PAID',merchant_status:'ACCEPTED',
    courier_provider_id:'DIRECT_COURIER',courier_quote_id:'quote-1',
    courier_quote_expires_at:Date.now()+60000,
    lifecycle_status:'IN_DELIVERY',delivery_status:'BOOKING_PENDING',
    idempotency_key:'core-order-1',basket_json:'[]',
    collection_address:'A',delivery_address:'B',
    merchant_order_reference:'merchant-1',version:3,
    courier_booking_id:null,courier_tracking_url:null,
    ...overrides
  };
}
function makeHarness({lookup,book}={}) {
  let order=makeOrder(),bookCalls=0,lookupCalls=0,saveCalls=0,ownershipChecks=0;
  const orderStore={
    async getOwnedOrder(){return {ok:true,order:{...order}};},
    async transition(input){order={...order,lifecycle_status:input.toStatus,delivery_status:input.patch.delivery_status,version:order.version+1};return {ok:true,order:{...order}};},
    async recordCourierBooking(input){saveCalls++;order={...order,delivery_status:'BOOKED',courier_booking_id:input.bookingId,courier_tracking_url:input.trackingUrl,version:order.version+1};return {ok:true,order:{...order}};}
  };
  const courierAdapter={
    providerId:'DIRECT_COURIER',
    async lookupBooking(input){lookupCalls++;return lookup?lookup(input):{found:false,definitive:true};},
    async bookDelivery(input){bookCalls++;return book?book(input):{success:true,provider:'DIRECT_COURIER',bookingId:'booking-123',trackingUrl:'https://courier.example/track/123'};}
  };
  const coordinator=createUniversalMerchantCourierCoordinator({
    orderStore,courierAdapter,
    assertWriteOwnership:async()=>{ownershipChecks++;}
  });
  return {coordinator,getCounts:()=>({bookCalls,lookupCalls,saveCalls,ownershipChecks}),getOrder:()=>({...order})};
}

test('ambiguous provider lookup never triggers a second courier booking',async()=>{
  const h=makeHarness({lookup:async()=>{throw new Error('provider unavailable');}});
  const result=await h.coordinator.bookOrRecover({actorId:'actor-1',orderId:'order-1'});
  assert.equal(result.code,'COURIER_BOOKING_LOOKUP_UNCERTAIN');
  assert.equal(h.getCounts().bookCalls,0);
  assert.equal(h.getCounts().saveCalls,0);
});

test('definitive provider not-found permits one idempotent booking and persists receipt',async()=>{
  const h=makeHarness();
  const result=await h.coordinator.bookOrRecover({actorId:'actor-1',orderId:'order-1'});
  assert.equal(result.ok,true);
  assert.equal(result.bookingId,'booking-123');
  assert.deepEqual(h.getCounts(),{bookCalls:1,lookupCalls:1,saveCalls:1,ownershipChecks:3});
  assert.equal(h.getOrder().delivery_status,'BOOKED');
});

test('provider lookup finding an existing booking persists it without resubmitting',async()=>{
  const h=makeHarness({lookup:async()=>({
    found:true,success:true,provider:'DIRECT_COURIER',
    bookingId:'booking-123',trackingUrl:'https://courier.example/track/123'
  })});
  const result=await h.coordinator.bookOrRecover({actorId:'actor-1',orderId:'order-1'});
  assert.equal(result.ok,true);
  assert.equal(h.getCounts().bookCalls,0);
  assert.equal(h.getCounts().lookupCalls,1);
  assert.equal(h.getCounts().saveCalls,1);
});
