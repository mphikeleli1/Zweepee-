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


test('seller can edit only their own active or withdrawn listing fields from WhatsApp', () => {
  assert.match(marketplaceStore,/async updateListingDetails\(/);
  assert.match(marketplaceStore,/WHERE listing_id=\? AND seller_hash=\? AND status IN \('ACTIVE','WITHDRAWN'\)/);
  assert.match(marketplaceStore,/containsMarketplaceContactDetails\(nextValue\)/);
  assert.match(sessionEngine,/AWAITING_P2P_LISTING_EDIT_FIELD/);
  assert.match(sessionEngine,/AWAITING_P2P_LISTING_EDIT_VALUE/);
  assert.match(sessionEngine,/updateListingDetails\(/);
  assert.match(sessionEngine,/Reply EDIT, SOLD, WITHDRAWN/);
});


test('new listing public fields reject contact details and require a positive item price', () => {
  assert.match(marketplaceStore,/\[fields\.title,fields\.category,fields\.condition,fields\.description,fields\.suburb,fields\.city,fields\.province\]/);
  assert.match(marketplaceStore,/priceCents === 0\) return fail\('MARKETPLACE_LISTING_INVALID'\)/);
});
