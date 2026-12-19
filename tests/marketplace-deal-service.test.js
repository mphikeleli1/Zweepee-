import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketplaceDealService } from '../src/commerce/marketplaceDealService.js';

function setup({createFails=false,agentTokenId='mrai-agent-token',commissionRateBps=200,env,db}={}) {
  const calls=[];
  const transactionStore={
    async getDealByInboundEvent(){ return {ok:false,code:'MARKETPLACE_DEAL_NOT_FOUND'}; },
    async getTradeSafeDealPreparation(){ return {ok:true,
      listing:{listingId:'MPL-listing1',title:'Laptop',salePriceCents:100000,pickupAddress:'12 Seller Street, Sandton'},
      buyerTokenId:'buyer-token',sellerTokenId:'seller-token',
      quote:{quoteId:'MPQ-1',providerId:'picup',providerName:'Picup',providerQuoteRef:'q1',
        basePriceCents:10000,markupCents:2000,customerPriceCents:12000,expiresAt:Date.now()+60000}
    }; },
    async reserveListingForDeal(input){ calls.push(['reserve',input]); return {ok:true}; },
    async releaseListingReservation(input){ calls.push(['release',input]); return {ok:true}; },
    async recordTradeSafeReservation(input){ calls.push(['providerReference',input]); return {ok:true}; },
    async createDeal(input){ calls.push(['saveDeal',input]); return {ok:true,transactionId:input.transactionId,status:'AWAITING_PAYMENT'}; }
  };
  const tradeSafe={
    async createTransaction(input){ calls.push(['createTransaction',input]); if(createFails) throw new Error('timeout'); return {id:'ts-transaction-1',reference:'MPT-12345678-1234'}; },
    async createCheckoutLink(id){ calls.push(['checkout',id]); return 'https://pay-sandbox.tradesafe.dev/checkout/test'; },
    async getTransaction(id){ calls.push(['getTransaction',id]); return {id,allocations:[{id:'ts-allocation-1',value:1000}]}; }
  };
  return {service:createMarketplaceDealService({transactionStore,tradeSafe,agentTokenId,commissionRateBps,env,db}),calls};
}

const input={
  listingId:'MPL-listing1',buyerActorId:'whatsapp-buyer',salePriceCents:100000,
  quoteId:'MPQ-1',inspectionDays:3,transactionId:'MPT-12345678-1234',
  fulfilmentDetails:{pickupLocation:'Johannesburg',dropoffLocation:'Pretoria',items:[{name:'Laptop'}]},
  inboundEventId:'inbound-123'
};

test('marketplace checkout fails closed until courier beneficiary settlement is implemented', async () => {
  const {service,calls}=setup();
  const result=await service.createDeal(input);
  assert.equal(result.ok,false);
  assert.equal(result.code,'MARKETPLACE_COURIER_ESCROW_SPLIT_NOT_IMPLEMENTED');
  assert.equal(calls.some(call=>call[0]==='reserve'),false);
  assert.equal(calls.some(call=>call[0]==='createTransaction'),false);
  assert.equal(calls.some(call=>call[0]==='saveDeal'),false);
});

test('marketplace deal requires configured TradeSafe agent token before reserving a listing', async () => {
  const {service,calls}=setup({agentTokenId:null});
  const result=await service.createDeal(input);
  assert.equal(result.code,'TRADESAFE_MARKETPLACE_AGENT_TOKEN_NOT_CONFIGURED');
  assert.equal(calls.some(call=>call[0]==='reserve'),false);
});

test('marketplace commission uses configured basis points rather than a fixed rate', async () => {
  const {service,calls}=setup({commissionRateBps:175});
  const result=await service.createDeal(input);
  assert.equal(result.ok,true);
  const create=calls.find(call=>call[0]==='createTransaction')[1];
  assert.equal(create.parties.create[2].fee,1.75);
});

test('marketplace deal fails closed when commission rate is not configured', async () => {
  const {service,calls}=setup({commissionRateBps:null});
  const result=await service.createDeal(input);
  assert.equal(result.code,'MARKETPLACE_COMMISSION_RATE_NOT_CONFIGURED');
  assert.equal(calls.some(call=>call[0]==='reserve'),false);
});


test('marketplace commission can be configured through Worker environment', async () => {
  const {service,calls}=setup({commissionRateBps:null,env:{MARKETPLACE_COMMISSION_BPS:'125'}});
  const result=await service.createDeal(input);
  assert.equal(result.ok,true);
  const create=calls.find(call=>call[0]==='createTransaction')[1];
  assert.equal(create.parties.create[2].fee,1.25);
});


test('marketplace checkout reads configured commission but fails closed before reservation', async () => {
  const queries=[];
  const db={prepare(sql){return {bind(key){queries.push([sql,key]);return {async first(){return {value:'175'};}};}};}};
  const {service,calls}=setup({commissionRateBps:200,db});
  const result=await service.createDeal(input);
  assert.equal(result.code,'MARKETPLACE_COURIER_ESCROW_SPLIT_NOT_IMPLEMENTED');
  assert.equal(queries.length,1);
  assert.match(queries[0][0],/FROM pricing_config WHERE key=\\?/);
  assert.equal(queries[0][1],'MARKETPLACE_COMMISSION_BPS');
  assert.equal(calls.some(call=>call[0]==='reserve'),false);
  assert.equal(calls.some(call=>call[0]==='createTransaction'),false);
});

test('marketplace checkout fails closed when the D1 commission row cannot be read', async () => {
  const db={prepare(){return {bind(){return {async first(){throw new Error('D1 unavailable');}};}};}};
  const {service,calls}=setup({commissionRateBps:200,db});
  const result=await service.createDeal(input);
  assert.equal(result.code,'MARKETPLACE_COMMISSION_RATE_NOT_CONFIGURED');
  assert.equal(calls.some(call=>call[0]==='reserve'),false);
  assert.equal(calls.some(call=>call[0]==='createTransaction'),false);
});
