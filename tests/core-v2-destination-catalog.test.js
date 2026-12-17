import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { DESTINATION_REGISTRY } from '../src/lib/destinationRegistry.js';
import {
  CORE_V2_FEATURE_CATALOG,
  CORE_V2_DESTINATION_FEATURE_MAP
} from '../src/core/planning/featureCatalog.js';

test('every canonical mrAI destination is explicitly represented in the Core 2.0 migration catalogue', () => {
  const destinationIds = DESTINATION_REGISTRY.map((item) => item.id).sort();
  const mappedIds = Object.keys(CORE_V2_DESTINATION_FEATURE_MAP).sort();
  assert.deepEqual(mappedIds, destinationIds, 'new or removed destinations must update the Core 2.0 coverage map');

  const featureById = new Map(CORE_V2_FEATURE_CATALOG.map((feature) => [feature.id, feature]));
  for (const destinationId of destinationIds) {
    const mappedFeatures = CORE_V2_DESTINATION_FEATURE_MAP[destinationId];
    assert.ok(Array.isArray(mappedFeatures) && mappedFeatures.length > 0, destinationId + ' needs a feature mapping');
    for (const featureId of mappedFeatures) {
      const feature = featureById.get(featureId);
      assert.ok(feature, destinationId + ' references missing feature ' + featureId);
      for (const sourceModule of feature.sourceModules) {
        assert.ok(existsSync(path.resolve(sourceModule)), featureId + ' references missing source module ' + sourceModule);
      }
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
