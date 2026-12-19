import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchFoodSettlementEvidence } from '../src/core/payments/foodSettlementReconciliation.js';

const order = {
  payment_status: 'PAID',
  payment_split_state: 'VERIFIED',
  paystack_transaction_id: '1234567890123456',
  payment_reference: 'mrai-food-order-123',
  paid_at: Date.parse('2026-12-01T10:00:00.000Z')
};

function response(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status, headers: { 'content-type': 'application/json' }
  });
}

function settlementFixture({ settlementStatus = 'success', txStatus = 'success', txId = 1234567890123456, reference = order.payment_reference, currency = 'ZAR' } = {}) {
  return async (url, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(options.headers.Authorization, 'Bearer sk_live_test_key');
    const parsed = new URL(url);
    if (parsed.pathname === '/subaccount') {
      return response({ status: true, data: [{ id: 555, subaccount_code: 'ACCT_RESTAURANT123' }], meta: { pageCount: 1 } });
    }
    if (parsed.pathname === '/settlement') {
      assert.equal(parsed.searchParams.get('subaccount'), '555');
      assert.equal(parsed.searchParams.get('perPage'), '100');
      return response({ status: true, data: [{
        id: 7001, status: settlementStatus, settlement_date: '2026-12-02T00:00:00.000Z'
      }], meta: { pageCount: 1 } });
    }
    assert.equal(parsed.pathname, '/settlement/7001/transactions');
    return response({ status: true, data: [{
      id: txId, reference, status: txStatus, currency, amount: 13400
    }], meta: { pageCount: 1 } });
  };
}

test('confirms one exact successful transaction in a successful account settlement', async () => {
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123', fetchImpl: settlementFixture()
  });
  assert.equal(result.state, 'SETTLED', JSON.stringify(result));
  assert.equal(result.scanComplete, true);
  assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].settlementId, '7001');
  assert.equal(result.matches[0].transactionId, order.paystack_transaction_id);
});

test('does not call a missing transaction settled', async () => {
  const fetchImpl = async url => {
    const parsed = new URL(url);
    if (parsed.pathname === '/subaccount') {
      return response({ status: true, data: [{ id: 555, subaccount_code: 'ACCT_RESTAURANT123' }], meta: { pageCount: 1 } });
    }
    if (parsed.pathname === '/settlement') {
      return response({ status: true, data: [{ id: 7001, status: 'success' }], meta: { pageCount: 1 } });
    }
    return response({ status: true, data: [{ id: 999, reference: 'other', status: 'success', currency: 'ZAR' }], meta: { pageCount: 1 } });
  };
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123', fetchImpl
  });
  assert.equal(result.state, 'PENDING');
  assert.equal(result.scanComplete, true);
  assert.equal(result.matches.length, 0);
});

test('a transaction ID match with a different payment reference is quarantined', async () => {
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123', fetchImpl: settlementFixture({ reference: 'wrong-reference' })
  });
  assert.equal(result.state, 'UNKNOWN');
  assert.equal(result.scanComplete, false);
  assert.equal(result.reason, 'TRANSACTION_ID_REFERENCE_CONFLICT');
});

test('scans later settlement pages to detect duplicate transaction inclusion', async () => {
  let requestedPages = [];
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123',
    fetchImpl: async url => {
      const parsed = new URL(url);
      if (parsed.pathname === '/subaccount') {
        return response({ status: true, data: [{ id: 555, subaccount_code: 'ACCT_RESTAURANT123' }], meta: { pageCount: 1 } });
      }
      if (parsed.pathname === '/settlement') {
        return response({ status: true, data: [{ id: 7001, status: 'success' }], meta: { pageCount: 1 } });
      }
      const page = Number(parsed.searchParams.get('page'));
      requestedPages.push(page);
      return response({
        status: true,
        data: page <= 2 ? [{
          id: '1234567890123456', reference: order.payment_reference, status: 'success', currency: 'ZAR'
        }] : [],
        meta: { pageCount: 2 }
      });
    }
  });
  assert.deepEqual(requestedPages, [1, 2]);
  assert.equal(result.state, 'UNKNOWN');
  assert.equal(result.reason, 'DUPLICATE_SETTLEMENT_TRANSACTION_MATCH');
  assert.equal(result.matches.length, 2);
});

test('pending and failed payout records are never reported as settled', async () => {
  const pending = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123', fetchImpl: settlementFixture({ settlementStatus: 'pending' })
  });
  const failed = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123', fetchImpl: settlementFixture({ settlementStatus: 'failed' })
  });
  assert.equal(pending.state, 'PENDING');
  assert.equal(failed.state, 'FAILED');
});

test('unsafe numeric 64-bit transaction IDs cannot be matched after JavaScript precision loss', async () => {
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123',
    fetchImpl: settlementFixture({ txId: 1234567890123456789 })
  });
  assert.equal(result.state, 'UNKNOWN');
  assert.equal(result.scanComplete, false);
  assert.equal(result.reason, 'UNSAFE_PROVIDER_TRANSACTION_ID');
  assert.equal(result.matches.length, 0);
});

test('incomplete pagination is never treated as proof of settlement', async () => {
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123',
    fetchImpl: async url => {
      const parsed = new URL(url);
      if (parsed.pathname === '/subaccount') {
        return response({ status: true, data: [{ id: 555, subaccount_code: 'ACCT_RESTAURANT123' }], meta: { pageCount: 1 } });
      }
      if (parsed.pathname === '/settlement') {
        assert.equal(parsed.searchParams.get('subaccount'), '555');
        return response({ status: true, data: [{ id: 7001, status: 'success' }], meta: { pageCount: 2 } });
      }
      return response({ status: true, data: [{
        id: 1234567890123456, reference: order.payment_reference, status: 'success', currency: 'ZAR'
      }], meta: { pageCount: 1 } });
    }
  });
  assert.equal(result.state, 'UNKNOWN');
  assert.equal(result.scanComplete, false);
});

test('does not guess a subaccount ID when Paystack returns duplicate codes', async () => {
  let settlementCalls = 0;
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123',
    fetchImpl: async url => {
      const parsed = new URL(url);
      if (parsed.pathname === '/subaccount') {
        return response({ status: true, data: [
          { id: 555, subaccount_code: 'ACCT_RESTAURANT123' },
          { id: 556, subaccount_code: 'ACCT_RESTAURANT123' }
        ], meta: { pageCount: 1 } });
      }
      settlementCalls++;
      throw new Error('Must not query settlements for ambiguous account');
    }
  });
  assert.equal(result.state, 'UNKNOWN');
  assert.equal(result.reason, 'DUPLICATE_SUBACCOUNT_CODE');
  assert.equal(settlementCalls, 0);
});

test('queries the main platform account with Paystack subaccount=none', async () => {
  let accountFilter;
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'platform', accountCode: 'none',
    fetchImpl: async url => {
      const parsed = new URL(url);
      if (parsed.pathname === '/settlement') {
        accountFilter = parsed.searchParams.get('subaccount');
        return response({ status: true, data: [], meta: { pageCount: 0 } });
      }
      throw new Error('No settlement should be fetched');
    }
  });
  assert.equal(accountFilter, 'none');
  assert.equal(result.state, 'PENDING');
});

test('oversized Paystack settlement responses are rejected without parsing unbounded content', async () => {
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123',
    fetchImpl: async () => new Response(' '.repeat(512 * 1024 + 1), {
      status: 200, headers: { 'content-type': 'application/json' }
    })
  });
  assert.equal(result.state, 'UNKNOWN');
  assert.equal(result.reason, 'PAYSTACK_SETTLEMENT_RESPONSE_TOO_LARGE');
});

test('missing secrets and non-paid or split-unverified orders fail closed', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; throw new Error('must not call'); };
  const missingSecret = await fetchFoodSettlementEvidence({
    secretKey: '', order, accountRole: 'restaurant', accountCode: 'ACCT_RESTAURANT123', fetchImpl
  });
  const unpaid = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order: { ...order, payment_status: 'PENDING' },
    accountRole: 'restaurant', accountCode: 'ACCT_RESTAURANT123', fetchImpl
  });
  assert.equal(missingSecret.state, 'UNKNOWN');
  assert.equal(unpaid.state, 'UNKNOWN');
  assert.equal(calls, 0);
});


test('rejects inconsistent empty settlement pagination metadata', async () => {
  const result = await fetchFoodSettlementEvidence({
    secretKey: 'sk_live_test_key', order, accountRole: 'restaurant',
    accountCode: 'ACCT_RESTAURANT123',
    fetchImpl: async url => {
      const parsed = new URL(url);
      if (parsed.pathname === '/subaccount') return response({ status: true, data: [{ id: 555, subaccount_code: 'ACCT_RESTAURANT123' }], meta: { pageCount: 1 } });
      return response({ status: true, data: [{ id: 7001, status: 'success' }], meta: { pageCount: 0 } });
    }
  });
  assert.equal(result.state, 'UNKNOWN');
  assert.equal(result.scanComplete, false);
  assert.equal(result.reason, 'INVALID_SETTLEMENT_PAGINATION');
});
