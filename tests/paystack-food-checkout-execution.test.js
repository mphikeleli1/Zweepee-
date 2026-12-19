import test from 'node:test';
import assert from 'node:assert/strict';
import { PaystackFoodCheckoutExecutionAdapter } from '../src/payments/paystackFoodCheckoutExecutionAdapter.js';
import { ConnectorRegistry, ExecutionService, MemoryExecutionStore } from '../src/execution/index.js';
import { prepareCoreAction, executeCoreAction } from '../src/core/execution/executionGateway.js';
import { createUniversalExecutionRuntime } from '../src/execution/runtime.js';

function foodDb({ status = 'ACCEPTED_BY_RESTAURANT', paymentStatus = 'NOT_STARTED',
  initState = 'NOT_STARTED', gatewaySave = true } = {}) {
  const order = {
    order_id:'food-order-123', customer_phone:'27820000000',
    restaurant_name:'Test Restaurant', item_price_cents:15000,
    courier_amount_cents:4000, customer_total_cents:19800,
    quote_expires_at:Date.now()+600000, status, payment_status:paymentStatus,
    payment_initialization_state:initState, paystack_subaccount_code:'ACCT_RESTAURANT123',
    payment_reference:null, payment_split_state:'UNVERIFIED'
  };
  const db = {
    order,
    prepare(sql) {
      return { bind(...args) {
        return {
          first:async()=> sql.includes('WHERE o.order_id=? AND o.customer_phone=?')
            ? (String(args[0])===order.order_id && String(args[1])===order.customer_phone ? {...order} : null)
            : ({...order}),
          run:async()=>{
            if (sql.includes('SET payment_reference=?')) {
              if (order.status !== 'ACCEPTED_BY_RESTAURANT' ||
                  order.payment_status !== 'NOT_STARTED' ||
                  order.payment_initialization_state !== 'NOT_STARTED' ||
                  order.customer_phone !== args[9]) return {meta:{changes:0}};
              Object.assign(order,{
                payment_reference:args[0],customer_email:args[1],
                paystack_restaurant_subaccount_code:args[2],
                paystack_courier_subaccount_code:args[3],
                expected_restaurant_share_cents:args[4],
                expected_courier_share_cents:args[5],
                expected_platform_share_cents:args[6],
                payment_split_state:'UNVERIFIED',payment_status:'PENDING',
                status:'PAYMENT_PENDING',payment_initialization_state:'PROCESSING'
              });
              return {meta:{changes:1}};
            }
            if (sql.includes('SET payment_authorization_url=?')) {
              if (!gatewaySave) return {meta:{changes:0}};
              order.payment_authorization_url=args[0];
              order.payment_initialization_state='READY';
              return {meta:{changes:1}};
            }
            if (sql.includes("SET payment_initialization_state='UNCERTAIN'")) {
              order.payment_initialization_state='UNCERTAIN';
              return {meta:{changes:1}};
            }
            return {meta:{changes:0}};
          }
        };
      }};
    }
  };
  return db;
}

function approvalStore() {
  const records=new Map();
  return {
    async insert(record){const key=record.actorId+':'+record.approvalId;if(records.has(key))return false;records.set(key,structuredClone(record));return true;},
    async get(actorId,id){const row=records.get(actorId+':'+id);return row?structuredClone(row):null;},
    async compareAndSwap(actorId,id,version,next){const key=actorId+':'+id;const row=records.get(key);if(!row||row.version!==version||row.status!=='PENDING')return false;records.set(key,structuredClone(next));return true;}
  };
}

function gatewayFixture({ fail = false } = {}) {
  const calls=[];
  return {calls,async initializeFoodSplitPayment(input){
    calls.push(input);
    if(fail) throw new Error('provider timeout');
    return {success:true,gateway:'PAYSTACK',reference:input.reference,
      amountCents:input.foodSubtotalCents+input.courierCostCents+input.courierMarginCents,
      status:'PENDING',authorizationUrl:'https://checkout.paystack.com/session-123'};
  }};
}

test('Paystack food checkout preparation is read-only and previews the exact persisted split', async()=>{
  const db=foodDb(), gateway=gatewayFixture();
  const adapter=new PaystackFoodCheckoutExecutionAdapter({db,gateway,courierSubaccount:'ACCT_COURIER123'});
  const prepared=await adapter.prepare({orderId:'food-order-123',email:'customer@example.com'},
    {userId:'27820000000',action:'food.checkout.initialize'});
  assert.equal(gateway.calls.length,0);
  assert.equal(prepared.preview.amountCents,19800);
  assert.equal(prepared.preview.restaurantShareCents,15000);
  assert.equal(prepared.preview.courierShareCents,4000);
  assert.equal(prepared.preview.mrAIPlatformShareCents,800);
  assert.match(prepared.preview.notice,/No payment has been made/);
  assert.equal(db.order.payment_initialization_state,'NOT_STARTED');
});

test('Paystack checkout requires customer ownership, accepted order, and exact configured split',async()=>{
  const db=foodDb({status:'PENDING_RESTAURANT'}),gateway=gatewayFixture();
  const adapter=new PaystackFoodCheckoutExecutionAdapter({db,gateway,courierSubaccount:'ACCT_COURIER123'});
  await assert.rejects(adapter.prepare({orderId:'food-order-123',email:'customer@example.com'},
    {userId:'27820000000',action:'food.checkout.initialize'}),/FOOD_PAYMENT_NOT_READY/);
  await assert.rejects(adapter.prepare({orderId:'food-order-123',email:'customer@example.com'},
    {userId:'27820000001',action:'food.checkout.initialize'}),/FOOD_ORDER_NOT_FOUND/);
  await assert.rejects(adapter.prepare({orderId:'bad/order/id',email:'customer@example.com'},\n    {userId:'27820000000',action:'food.checkout.initialize'}),/Invalid food order ID/);\n  assert.equal(gateway.calls.length,0);\n});\n\ntest('Core action-specific approval creates one Paystack split checkout link, not a paid order',async()=>{
  const db=foodDb(),gateway=gatewayFixture();
  const adapter=new PaystackFoodCheckoutExecutionAdapter({db,gateway,courierSubaccount:'ACCT_COURIER123'});
  const registry=new ConnectorRegistry().register({provider:'paystack-food',domains:['commerce'],adapter});
  const service=new ExecutionService({registry,store:new MemoryExecutionStore(),idFactory:(()=>{let n=0;return()=> 'food-exec-'+(++n);})()});
  const approvals=approvalStore();
  const prepared=await prepareCoreAction({
    executionService:service,approvalStore:approvals,actorId:'27820000000',
    taskId:'food-order-123',approvalId:'food-approval-1',expiresAt:Date.now()+60000,
    provider:'paystack-food',domain:'commerce',action:'food.checkout.initialize',
    input:{orderId:'food-order-123',email:'customer@example.com'}
  });
  assert.equal(prepared.ok,true);
  assert.equal(prepared.approval.actionId,'paystack-food:commerce:food.checkout.initialize');
  assert.equal(gateway.calls.length,0);
  const executed=await executeCoreAction({
    executionService:service,approvalStore:approvals,actorId:'27820000000',
    taskId:'food-order-123',executionId:prepared.execution.id,approvalId:'food-approval-1'
  });
  assert.equal(executed.ok,true);
  assert.equal(executed.outcome,'PAYMENT_LINK_CREATED');
  assert.equal(executed.completionEvidence,null);
  assert.equal(executed.execution.evidence.paymentCompleted,false);
  assert.equal(db.order.payment_initialization_state,'READY');
  assert.equal(db.order.payment_status,'PENDING');
  assert.equal(db.order.status,'PAYMENT_PENDING');
  assert.equal(db.order.payment_split_state,'UNVERIFIED');
  assert.equal(gateway.calls.length,1);
  const replay=await executeCoreAction({
    executionService:service,approvalStore:approvals,actorId:'27820000000',
    taskId:'food-order-123',executionId:prepared.execution.id,approvalId:'food-approval-1'
  });
  assert.equal(replay.code,'APPROVAL_NOT_PENDING');
  assert.equal(gateway.calls.length,1);
});

test('ambiguous Paystack initialization is quarantined and never retried by the adapter',async()=>{
  const db=foodDb(),gateway=gatewayFixture({fail:true});
  const adapter=new PaystackFoodCheckoutExecutionAdapter({db,gateway,courierSubaccount:'ACCT_COURIER123'});
  const prepared=await adapter.prepare({orderId:'food-order-123',email:'customer@example.com'},
    {userId:'27820000000',action:'food.checkout.initialize'});
  await assert.rejects(adapter.execute(prepared.operation),/PAYSTACK_FOOD_INITIALIZATION_OUTCOME_UNCERTAIN/);
  assert.equal(db.order.payment_initialization_state,'UNCERTAIN');
  assert.equal(gateway.calls.length,1);
});

test('universal Core execution runtime registers food checkout only with Paystack, courier and encryption configuration',()=>{
  const db={prepare(){return {};},batch(){return Promise.resolve([]);}};
  const disabled=createUniversalExecutionRuntime({DB:db,EXECUTION_DATA_ENCRYPTION_KEY:'x'.repeat(40)});
  assert.equal(disabled.registry.list().some(item=>item.provider==='paystack-food'),false);
  const enabled=createUniversalExecutionRuntime({
    DB:db,EXECUTION_DATA_ENCRYPTION_KEY:'x'.repeat(40),
    PAYSTACK_SECRET_KEY:'sk_live_test_secret',
    PAYSTACK_FOOD_COURIER_SUBACCOUNT_CODE:'ACCT_COURIER123'
  });
  assert.deepEqual(enabled.registry.list().find(item=>item.provider==='paystack-food'),{
    provider:'paystack-food',domains:['commerce']
  });
  assert.ok(enabled.paystackFoodCheckout);
});

test('Paystack checkout link persistence failure is quarantined instead of returned as usable',async()=>{
  const db=foodDb({gatewaySave:false}),gateway=gatewayFixture();
  const adapter=new PaystackFoodCheckoutExecutionAdapter({db,gateway,courierSubaccount:'ACCT_COURIER123'});
  const prepared=await adapter.prepare({orderId:'food-order-123',email:'customer@example.com'},
    {userId:'27820000000',action:'food.checkout.initialize'});
  await assert.rejects(adapter.execute(prepared.operation),/PAYSTACK_FOOD_LINK_PERSISTENCE_UNCERTAIN/);
  assert.equal(db.order.payment_initialization_state,'UNCERTAIN');
  assert.equal(db.order.payment_authorization_url,undefined);
  assert.equal(gateway.calls.length,1);
});
