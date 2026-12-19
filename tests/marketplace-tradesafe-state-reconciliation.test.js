import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTradeSafeMarketplaceState } from '../src/commerce/marketplaceTransactionStore.js';

test('first cleared-funds callback is not hidden by an INITIATED TradeSafe allocation', () => {
  assert.equal(resolveTradeSafeMarketplaceState({
    transactionState:'FUNDS_RECEIVED',
    allocationStates:[{state:'INITIATED'}],
    localStatus:'AWAITING_PAYMENT'
  }), 'FUNDS_RECEIVED');
});

test('allocation progress is used after funds have already been recorded', () => {
  assert.equal(resolveTradeSafeMarketplaceState({
    transactionState:'FUNDS_RECEIVED',
    allocationStates:[{state:'INITIATED'}],
    localStatus:'FUNDS_RECEIVED'
  }), 'INITIATED');
});

test('TradeSafe terminal transaction states take precedence over allocation progress', () => {
  for (const state of ['FUNDS_RELEASED','REFUNDED','CANCELLED','DISPUTED']) {
    assert.equal(resolveTradeSafeMarketplaceState({
      transactionState:state,
      allocationStates:[{state:'INITIATED'}],
      localStatus:'DISPATCHED'
    }), state);
  }
});

test('an allocation dispute takes precedence over a non-terminal funds state', () => {
  assert.equal(resolveTradeSafeMarketplaceState({
    transactionState:'FUNDS_RECEIVED',
    allocationStates:[{state:'DISPUTED'}],
    localStatus:'DISPATCHED'
  }), 'DISPUTED');
});

test('mixed allocations use the least advanced non-disputed delivery state', () => {
  assert.equal(resolveTradeSafeMarketplaceState({
    transactionState:'FUNDS_RECEIVED',
    allocationStates:[{state:'ACCEPTED'},{state:'IN_TRANSIT'}],
    localStatus:'DISPATCHED'
  }), 'IN_TRANSIT');
});
