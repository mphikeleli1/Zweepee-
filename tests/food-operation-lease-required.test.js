import test from 'node:test';
import assert from 'node:assert/strict';
import { fulfillVerifiedFoodOrder } from '../src/core/commerce/legacyFoodOrderFulfilment.js';

test('legacy food fulfilment refuses to run without an operation-leased Core runtime', async () => {
  const db = { prepare() { return {}; } };
  const result = await fulfillVerifiedFoodOrder({
    env:{DB:db,CORE_DB:db,CORE_DB_ISOLATION_CONFIRMED:'true'},
    restaurantOrders:{},
    order:{
      payment_status:'PAID',status:'PAID',payment_split_state:'VERIFIED',
      paystack_transaction_id:'123'
    },
    paymentReference:'mrai-food-order-1'
  });
  assert.deepEqual(result,{booking:{success:false,errorCode:'CORE_FOOD_OPERATION_LEASE_REQUIRED'}});
});
