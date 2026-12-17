import test from 'node:test';
import assert from 'node:assert/strict';
import { DESTINATION_REGISTRY } from '../src/lib/destinationRegistry.js';
import {
  CORE_V2_FEATURE_CATALOG,
  CORE_V2_DESTINATION_FEATURE_MAP
} from '../src/core/planning/featureCatalog.js';

test('every canonical mrAI destination is explicitly represented in the Core 2.0 migration catalogue', () => {
  const destinationIds = DESTINATION_REGISTRY.map((item) => item.id).sort();
  const mappedIds = Object.keys(CORE_V2_DESTINATION_FEATURE_MAP).sort();
  assert.deepEqual(mappedIds, destinationIds, 'new or removed destinations must update the Core 2.0 coverage map');

  const featureIds = new Set(CORE_V2_FEATURE_CATALOG.map((feature) => feature.id));
  for (const destinationId of destinationIds) {
    const mappedFeatures = CORE_V2_DESTINATION_FEATURE_MAP[destinationId];
    assert.ok(Array.isArray(mappedFeatures) && mappedFeatures.length > 0, destinationId + ' needs a feature mapping');
    for (const featureId of mappedFeatures) {
      assert.ok(featureIds.has(featureId), destinationId + ' references missing feature ' + featureId);
    }
  }
});

test('Home Affairs, residential accommodation and hotel accommodation remain distinct covered capabilities', () => {
  const map = CORE_V2_DESTINATION_FEATURE_MAP;
  assert.ok(map.HOME_AFFAIRS.includes('services.home_affairs'));
  assert.ok(map.ACCOMMODATION.includes('housing.residential_accommodation'));
  assert.ok(map.ACCOMMODATION_BOOKING.includes('travel.accommodation'));
  assert.notDeepEqual(map.ACCOMMODATION, map.ACCOMMODATION_BOOKING);
});
