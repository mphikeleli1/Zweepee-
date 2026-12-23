import test from 'node:test';
import assert from 'node:assert/strict';
import { settleVerifiedFoodOrder } from '../src/core/commerce/foodPaymentSettlement.js';
import { createUniversalMerchantCourierCoordinator } from '../src/core/commerce/universalMerchantCourierCoordinator.js';

function makeCoreDb() {
  const evidence=new Map();
  return {
    prepare(sql) {
      let args=[];
      return {
        bind(...values){args=values;return this;},
        async run(){
          if(sql.includes('INSERT OR IGNORE INTO core_v2_food_payment_split_evidence')){
            const [orderId,legacyOrderId,reference,transactionId,amount,restaurantCode,courierCode,
              expectedRestaurant,expectedCourier,expectedPlatform,actualRestaurant,actualCourier,
              actualIntegration,actualPaystack,fee,state,reason,recordedAt]=args;
            if(!evidence.has(orderId))evidence.set(orderId,{
              order_id:orderId,legacy_order_id:legacyOrderId,payment_reference:reference,
              payment_transaction_id:transactionId,payment_amount_cents:amount,
              restaurant_subaccount_code:restaurantCode,courier_subaccount_code:courierCode,
              expected_restaurant_share_cents:expectedRestaurant,expected_courier_share_cents:expectedCourier,
              expected_platform_share_cents:expectedPlatform,actual_restaurant_share_cents:actualRestaurant,
              actual_courier_share_cents:actualCourier,actual_integration_share_cents:actualIntegration,
              actual_paystack_share_cents:actualPaystack,paystack_fee_cents:fee,split_state:state,
              mismatch_reason:reason,recorded_at:recordedAt
            });
          }
          return {meta:{changes:1}};
        },
        async first(){return evidence.get(args[0])||null;}
      };
    }
  };
}

function makeSettlementHarness() {
  let order={
    order_id:'order_123',payment_reference:'mrai-ref-123',customer_total_cents:1000,
    payment_status:'PENDING',status:'PAID',payment_split_state:'PENDING',
    paystack_transaction_id:null,expected_restaurant_share_cents:700,
    expected_courier_share_cents:200,expected_platform_share_cents:100,
    paystack_restaurant_subaccount_code:'ACCT_ABCDEF',
    paystack_courier_subaccount_code:'ACCT_GHIJKL',
    actual_restaurant_share_cents:null,actual_courier_share_cents:null,
    actual_integration_share_cents:null,actual_paystack_share_cents:null,paystack_fee_cents:null
  };
  let courierOrder={
    actor_id:'actor-1',order_id:'food-order_123',fulfilment_method:'DELIVERY',
    payment_status:'PAID',merchant_status:'ACCEPTED',courier_provider_id:'DIRECT_COURIER',
    courier_quote_id:'quote-123',courier_quote_expires_at:Date.now()+60000,
    lifecycle_status:'IN_DELIVERY',delivery_status:'BOOKING_PENDING',
    idempotency_key:'food-order_123:paid',basket_json:'[]',
    collection_address:'Pickup',delivery_address:'Dropoff',merchant_order_reference:'merchant-123',
    version:1,courier_booking_id:null,courier_tracking_url:null
  };
  let lookups=0,bookings=0,fulfilmentSawPaid=false,reconciliationEvents=0;
  const restaurantOrders={
    async getOrderByPaymentReference(){return {...order};},
    async markPaymentVerified(input){
      if(order.payment_status==='PAID'&&order.paystack_transaction_id===input.providerTransactionId)
        return {updated:false,duplicate:true,order:{...order}};
      order={...order,payment_status:'PAID',payment_split_state:'VERIFIED',
        paystack_transaction_id:input.providerTransactionId,
        actual_restaurant_share_cents:input.actualRestaurantShareCents,
        actual_courier_share_cents:input.actualCourierShareCents,
        actual_integration_share_cents:input.actualIntegrationShareCents,
        actual_paystack_share_cents:input.actualPaystackShareCents,paystack_fee_cents:input.paystackFeeCents};
      return {updated:true,order:{...order}};
    }
  };
  const legacyFoodOrderStore={
    async recordPaymentReconciliationEvent(){reconciliationEvents++;return {ok:true};},
    async writeOperatorAudit(){return {ok:true};}
  };
  const courierAdapter={
    providerId:'DIRECT_COURIER',
    async lookupBooking(){lookups++;return {found:false,definitive:true};},
    async bookDelivery(){bookings++;return {success:true,provider:'DIRECT_COURIER',
      bookingId:'booking-123',trackingUrl:'https://courier.example/track/123'};}
  };
  const courierStore={
    async getOwnedOrder(){return {ok:true,order:{...courierOrder}};},
    async recordCourierBooking(input){
      courierOrder={...courierOrder,delivery_status:'BOOKED',courier_booking_id:input.bookingId,
        courier_tracking_url:input.trackingUrl,version:courierOrder.version+1};
      return {ok:true,order:{...courierOrder}};
    },
    async transition(input){
      courierOrder={...courierOrder,lifecycle_status:input.toStatus,
        delivery_status:input.patch.delivery_status,version:courierOrder.version+1};
      return {ok:true,order:{...courierOrder}};
    }
  };
  const courierCoordinator=createUniversalMerchantCourierCoordinator({orderStore:courierStore,courierAdapter});
  return {
    restaurantOrders,legacyFoodOrderStore,coreDb:makeCoreDb(),
    counters:()=>({lookups,bookings,fulfilmentSawPaid,reconciliationEvents}),
    run:()=>settleVerifiedFoodOrder({
      env:{CORE_DB:makeCoreDb(),CORE_DB_ISOLATION_CONFIRMED:'true'},
      restaurantOrders,legacyFoodOrderStore,order:{...order,...{
        order_id:'order_123',payment_reference:'mrai-ref-123',customer_total_cents:1000,
        expected_restaurant_share_cents:700,expected_courier_share_cents:200,expected_platform_share_cents:100,
        paystack_restaurant_subaccount_code:'ACCT_ABCDEF',paystack_courier_subaccount_code:'ACCT_GHIJKL'
      }},
      paymentData:{reference:'mrai-ref-123',transactionId:'123456',amountCents:1000,currency:'ZAR',
        split:{},feeCents:20,paidAt:Date.now()},
      source:'PAYSTACK_WEBHOOK',eventId:'CHARGE_123',
      getSettlementEvidence:()=>({splitVerified:true,actualRestaurantShareCents:700,
        actualCourierShareCents:200,actualIntegrationShareCents:50,actualPaystackShareCents:50,paystackFeeCents:20}),
      fulfillOrder:async(settled)=>{
        fulfilmentSawPaid=settled.payment_status==='PAID'&&settled.payment_split_state==='VERIFIED';
        const result=await courierCoordinator.bookOrRecover({actorId:'actor-1',orderId:'food-order_123'});
        return {booking:result.ok?{success:true,bookingId:result.bookingId,trackingUrl:result.trackingUrl}:
          {success:false,errorCode:result.code}};
      },
      isRetryableCourierBookingFailure:()=>false
    })
  };
}

test('verified Paystack settlement reaches one idempotent courier booking and duplicate webhook reuses it',async()=>{
  const h=makeSettlementHarness();
  const first=await h.run();
  assert.equal(first.ok,true);
  assert.equal(first.paymentRecorded,true);
  assert.equal(first.splitVerified,true);
  assert.equal(first.courierBooked,true);
  assert.equal(h.counters().fulfilmentSawPaid,true);
  assert.deepEqual({lookups:h.counters().lookups,bookings:h.counters().bookings},{lookups:1,bookings:1});
  const second=await h.run();
  assert.equal(second.ok,true);
  assert.equal(second.courierBooked,true);
  assert.deepEqual({lookups:h.counters().lookups,bookings:h.counters().bookings},{lookups:1,bookings:1});
});
