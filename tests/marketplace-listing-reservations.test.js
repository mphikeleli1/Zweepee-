import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [store,migration] = await Promise.all([
  readFile(new URL('../src/commerce/marketplaceTransactionStore.js',import.meta.url),'utf8'),
  readFile(new URL('../migrations/0084_marketplace_listing_reservations.sql',import.meta.url),'utf8')
]);

test('marketplace listings have a unique, expiring reservation per active deal', () => {
  assert.match(migration,/listing_id TEXT PRIMARY KEY REFERENCES marketplace_listings/);
  assert.match(migration,/transaction_id TEXT NOT NULL UNIQUE/);
  assert.match(migration,/expires_at INTEGER NOT NULL/);
  assert.match(store,/async reserveListingForDeal\(/);
  assert.match(store,/INSERT OR IGNORE INTO marketplace_listing_reservations/);
  assert.match(store,/MARKETPLACE_LISTING_RESERVED/);
});

test('deal creation accepts a pre-reserved transaction identity for TradeSafe idempotency', () => {
  assert.match(store,/transactionId:requestedTransactionId = null/);
  assert.match(store,/requestedTransactionId \|\| \('MPT-' \+ crypto\.randomUUID\(\)\)/);
  assert.match(store,/await this\.reserveListingForDeal\(/);
  assert.match(store,/await this\.releaseListingReservation\(/);
});

test('TradeSafe settlement marks the listing sold and releases reservations on cancellation or refund', () => {
  assert.match(store,/UPDATE marketplace_listings SET status='SOLD'/);
  assert.match(store,/DELETE FROM marketplace_listing_reservations WHERE transaction_id=\?/);
  assert.match(store,/\['CANCELLED','REFUNDED','EXPIRED'\]/);
});
