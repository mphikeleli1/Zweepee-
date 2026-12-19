import test from 'node:test';
import assert from 'node:assert/strict';
import { createTradeSafeClient, verifyTradeSafeCallbackSecret } from '../src/commerce/tradesafeMarketplaceAdapter.js';
import { containsMarketplaceContactDetails } from '../src/commerce/marketplaceTransactionStore.js';

function response(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type':'application/json' } });
}

test('TradeSafe client caches OAuth credentials and creates a provider user token', async () => {
  let authCalls = 0;
  let graphCalls = 0;
  const fetchImpl = async (url, options) => {
    if (url === 'https://auth.tradesafe.co.za/oauth/token') {
      authCalls += 1;
      assert.match(options.body, /grant_type=client_credentials/);
      return response({ access_token:'test-bearer', token_type:'bearer', expires_in:3600 });
    }
    graphCalls += 1;
    assert.equal(options.headers.Authorization,'Bearer test-bearer');
    const body = JSON.parse(options.body);
    assert.match(body.query,/tokenCreate/);
    assert.match(body.query,/idNumber/);
    return response({ data:{ tokenCreate:{ id:'ts-user-token-1', name:'Test User', reference:'TSREF1' } } });
  };
  const client = createTradeSafeClient({
    TRADESAFE_CLIENT_ID:'client-id',
    TRADESAFE_CLIENT_SECRET:'client-secret',
    TRADESAFE_ENV:'sandbox'
  },{ fetchImpl });
  const token = await client.createBuyerToken({
    givenName:'Test', familyName:'Buyer', email:'buyer@example.test',
    mobile:'+27820000000', idNumber:'9001010000000', idType:'ID', idCountry:'ZA'
  });
  assert.equal(token.id,'ts-user-token-1');
  assert.equal(authCalls,1);
  assert.equal(graphCalls,1);
});

test('TradeSafe seller token requires banking details for payout eligibility', async () => {
  const client = createTradeSafeClient({
    TRADESAFE_CLIENT_ID:'client-id', TRADESAFE_CLIENT_SECRET:'client-secret'
  },{ fetchImpl:async () => response({ access_token:'x', token_type:'bearer', expires_in:3600 }) });
  await assert.rejects(() => client.createSellerToken({
    givenName:'Seller', familyName:'One', email:'seller@example.test',
    mobile:'+27820000000', idNumber:'9001010000000', idType:'ID', idCountry:'ZA'
  }), /TRADESAFE_SELLER_BANK_ACCOUNT_REQUIRED/);
});

test('TradeSafe transaction and hosted checkout use the sandbox provider', async () => {
  const calls = [];
  const client = createTradeSafeClient({
    TRADESAFE_CLIENT_ID:'client-id', TRADESAFE_CLIENT_SECRET:'client-secret', TRADESAFE_ENV:'sandbox'
  },{ fetchImpl:async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/oauth/token')) return response({ access_token:'bearer', token_type:'bearer', expires_in:3600 });
    const query = JSON.parse(options.body).query;
    if (query.includes('transactionCreate')) return response({ data:{ transactionCreate:{ id:'ts-tx-1', title:'Item', reference:'MPT-1' } } });
    if (query.includes('checkoutLink')) return response({ data:{ checkoutLink:'https://pay-sandbox.tradesafe.dev/checkout/test-link' } });
    throw new Error('Unexpected GraphQL operation');
  }});
  const tx = await client.createTransaction({
    title:'Marketplace item', description:'Test item', industry:'GENERAL_GOODS_SERVICES',
    currency:'ZAR', feeAllocation:'SELLER', workflow:'STANDARD', reference:'MPT-1',
    allocations:{ create:[{ title:'Item', description:'Item price', value:1000, daysToDeliver:5, daysToInspect:3 }] },
    parties:{ create:[{ token:'buyer-token', role:'BUYER' },{ token:'seller-token', role:'SELLER' }] }
  });
  assert.equal(tx.id,'ts-tx-1');
  const url = await client.createCheckoutLink(tx.id);
  assert.equal(url,'https://pay-sandbox.tradesafe.dev/checkout/test-link');
  assert.equal(calls.filter(c=>c.url.includes('/oauth/token')).length,1);
});

test('TradeSafe rejects checkout redirects to untrusted domains', async () => {
  const client = createTradeSafeClient({
    TRADESAFE_CLIENT_ID:'client-id', TRADESAFE_CLIENT_SECRET:'client-secret'
  },{ fetchImpl:async (url) => url.includes('/oauth/token')
    ? response({ access_token:'bearer', token_type:'bearer', expires_in:3600 })
    : response({ data:{ checkoutLink:'https://evil.example/collect' } }) });
  await assert.rejects(() => client.createCheckoutLink('tx-1'), /TRADESAFE_CHECKOUT_URL_INVALID/);
});

test('TradeSafe callback secret comparison fails closed', () => {
  const secret = '0123456789abcdef0123456789abcdef';
  assert.equal(verifyTradeSafeCallbackSecret(secret,secret),true);
  assert.equal(verifyTradeSafeCallbackSecret(secret,'wrong'),false);
  assert.equal(verifyTradeSafeCallbackSecret('short','short'),false);
});

test('marketplace listing and deal chat block contact-detail exchange', () => {
  assert.equal(containsMarketplaceContactDetails('Call me on 082 123 4567'),true);
  assert.equal(containsMarketplaceContactDetails('Email me at seller@example.com'),true);
  assert.equal(containsMarketplaceContactDetails('https://wa.me/27821234567'),true);
  assert.equal(containsMarketplaceContactDetails('Item is in good condition, minor scratches.'),false);
});


test('TradeSafe transaction reconciliation fetches the authoritative transaction state', async () => {
  const queries = [];
  const client = createTradeSafeClient({
    TRADESAFE_CLIENT_ID:'client-id', TRADESAFE_CLIENT_SECRET:'client-secret', TRADESAFE_ENV:'sandbox'
  }, { fetchImpl:async (url, options) => {
    if (url.includes('/oauth/token')) return response({ access_token:'bearer', token_type:'bearer', expires_in:3600 });
    const query = JSON.parse(options.body).query;
    queries.push(query);
    return response({ data:{ transaction:{
      id:'ts-tx-state', state:'FUNDS_RECEIVED', allocations:[{id:'alloc-1',state:'INITIATED'}],
      deposits:[{id:'deposit-1',processed:true}]
    } } });
  }});
  const transaction = await client.getTransaction('ts-tx-state');
  assert.equal(transaction.state,'FUNDS_RECEIVED');
  assert.match(queries[0],/\{ id title state auxiliaryData/);
  assert.match(queries[0],/deposits \{ id method value processed paymentLink \}/);
});


test('TradeSafe buyer inspection actions use explicit accept and dispute mutations', async () => {
  const queries = [];
  const client = createTradeSafeClient({
    TRADESAFE_CLIENT_ID:'client-id', TRADESAFE_CLIENT_SECRET:'client-secret', TRADESAFE_ENV:'sandbox'
  }, { fetchImpl:async (url, options) => {
    if (url.includes('/oauth/token')) return response({ access_token:'bearer', token_type:'bearer', expires_in:3600 });
    const query = JSON.parse(options.body).query;
    queries.push(query);
    if (query.includes('allocationAcceptDelivery')) {
      return response({ data:{ allocationAcceptDelivery:{ id:'alloc-1',state:'ACCEPTED' } } });
    }
    if (query.includes('allocationDisputeDelivery')) {
      return response({ data:{ allocationDisputeDelivery:{ id:'alloc-1',state:'DISPUTED' } } });
    }
    throw new Error('Unexpected TradeSafe mutation');
  }});

  const accepted = await client.acceptAllocationDelivery('alloc-1');
  const disputed = await client.disputeAllocationDelivery('alloc-1');

  assert.equal(accepted.state,'ACCEPTED');
  assert.equal(disputed.state,'DISPUTED');
  assert.match(queries[0],/allocationAcceptDelivery/);
  assert.match(queries[1],/allocationDisputeDelivery/);
  assert.equal(queries.some(query=>/allocationCompleteDelivery|allocationInTransit/.test(query)),false);
});
