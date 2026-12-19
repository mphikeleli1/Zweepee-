import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [marketplaceStore,transactionStore,sessionEngine] = await Promise.all([
  readFile(new URL('../src/commerce/marketplaceStore.js',import.meta.url),'utf8'),
  readFile(new URL('../src/commerce/marketplaceTransactionStore.js',import.meta.url),'utf8'),
  readFile(new URL('../src/whatsapp/sessionEngine.js',import.meta.url),'utf8')
]);

test('seller pickup address is required and stored only in the encrypted listing record', () => {
  assert.match(marketplaceStore,/pickupAddress, sellerType/);
  assert.match(marketplaceStore,/const record = \{ actorId, pickupAddress:privatePickupAddress \}/);
  const publicListingSource=marketplaceStore.slice(marketplaceStore.indexOf('function publicListing'),marketplaceStore.indexOf('export function createMarketplaceStore'));
  assert.doesNotMatch(publicListingSource,/pickupAddress/);
  assert.match(sessionEngine,/AWAITING_P2P_PICKUP_ADDRESS/);
});

test('buyer checkout retrieves private pickup details server-side and stores delivery details encrypted with the transaction', () => {
  assert.match(transactionStore,/async getListingFulfilmentForBuyer\(/);
  assert.match(transactionStore,/pickupAddress:seller\.pickupAddress/);
  assert.match(transactionStore,/fulfilmentDetails/);
  assert.match(sessionEngine,/getListingFulfilmentForBuyer\(/);
  assert.match(sessionEngine,/fulfilmentDetails:\{dropoffLocation:address,items\}/);
});
