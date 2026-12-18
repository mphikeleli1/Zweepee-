import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CORE_V2_FEATURE_CATALOG, CORE_V2_DESTINATION_FEATURE_MAP, getFeatureById, getFeaturesForIntent } from '../src/core/planning/featureCatalog.js';
import { listDestinations } from '../src/lib/destinationRegistry.js';
import { CORE_INTENTS } from '../src/core/interpretation/schema.js';

test('feature migration catalogue has unique stable IDs and explicit truthful statuses', () => {
  const ids = CORE_V2_FEATURE_CATALOG.map((feature) => feature.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const feature of CORE_V2_FEATURE_CATALOG) {
    assert.ok(feature.id && feature.name);
    assert.ok(Array.isArray(feature.intent));
    if (feature.phaseScope !== 'OUT_OF_SCOPE_PHASE_1_PRESERVE_ONLY' && feature.phaseScope !== 'FOUNDATIONAL_PLATFORM_CAPABILITY') assert.ok(feature.intent.length > 0);
    assert.ok(Array.isArray(feature.sourceModules) && feature.sourceModules.length > 0);
    assert.ok(Array.isArray(feature.regressionTests) && feature.regressionTests.length > 0);
    assert.equal(feature.availability, 'NOT_YET_VERIFIED');
    assert.equal(feature.migrationStatus, 'NOT_STARTED');
  }
});

test('every catalogued legacy module and regression test exists in the repository', () => {
  const missing = [];
  for (const feature of CORE_V2_FEATURE_CATALOG) {
    for (const path of [...feature.sourceModules, ...feature.regressionTests]) {
      if (!existsSync(new URL('../' + path, import.meta.url))) {
        missing.push({ feature: feature.id, path });
      }
    }
  }
  assert.deepEqual(missing, []);
});

test('every legacy source file is represented in the preservation catalogue', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const sourceRoot = resolve(root, 'src');
  const files = [];
  function walk(directory) {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      const absolute = resolve(directory, item.name);
      if (item.isDirectory()) {
        if (relative(sourceRoot, absolute) !== 'core') walk(absolute);
      } else if (item.isFile()) {
        files.push(relative(root, absolute).split('\\\\').join('/'));
      }
    }
  }
  walk(sourceRoot);
  const catalogued = new Set(CORE_V2_FEATURE_CATALOG.flatMap((feature) => feature.sourceModules));
  const missing = files.filter((file) => !catalogued.has(file));
  assert.deepEqual(missing, []);
});

test('every canonical destination maps to existing preserved Core feature entries', () => {
  const destinations = listDestinations().map((item) => item.id).sort();
  const mappedDestinations = Object.keys(CORE_V2_DESTINATION_FEATURE_MAP).sort();
  assert.deepEqual(mappedDestinations, destinations);
  for (const [destinationId, featureIds] of Object.entries(CORE_V2_DESTINATION_FEATURE_MAP)) {
    assert.ok(featureIds.length > 0, destinationId + ' must map to at least one feature');
    for (const featureId of featureIds) {
      assert.ok(getFeatureById(featureId), destinationId + ' references missing feature ' + featureId);
    }
  }
});

test('the tender destination maps to the dedicated public procurement feature as well as its preserved guide', () => {
  assert.ok(CORE_V2_DESTINATION_FEATURE_MAP.TENDERS.includes('public.tenders'));
  assert.ok(CORE_V2_DESTINATION_FEATURE_MAP.TENDERS.includes('business.tenders'));
  assert.deepEqual(getFeaturesForIntent('PUBLIC_TENDERS').map((feature) => feature.id), ['public.tenders']);
});

test('every canonical Core intent is represented in the feature preservation catalogue', () => {
  const uncovered = CORE_INTENTS.filter((intent) => getFeaturesForIntent(intent).length === 0);
  assert.deepEqual(uncovered, []);
});

test('Google Workspace intents map only to their matching preserved feature areas', () => {
  assert.ok(getFeaturesForIntent('GOOGLE_GMAIL_READ').some((feature) => feature.id === 'google.gmail'));
  assert.ok(getFeaturesForIntent('GOOGLE_GMAIL_READ').every((feature) =>
    ['google.gmail'].includes(feature.id)));
  assert.ok(getFeaturesForIntent('GOOGLE_DRIVE').some((feature) => feature.id === 'google.drive_docs'));
  assert.ok(getFeaturesForIntent('GOOGLE_DRIVE').every((feature) =>
    ['google.drive_docs'].includes(feature.id)));
  assert.ok(getFeaturesForIntent('GOOGLE_CALENDAR').some((feature) => feature.id === 'google.calendar'));
  assert.ok(getFeaturesForIntent('GOOGLE_CALENDAR').every((feature) =>
    ['google.calendar'].includes(feature.id)));
});

test('feature lookup is stable and intent lookup returns all mapped capabilities', () => {
  assert.equal(getFeatureById('employment.cv_profile')?.name, 'Candidate onboarding, CV profile and CV editing');
  assert.equal(getFeatureById('not-a-feature'), null);
  assert.ok(getFeaturesForIntent('FOOD_GROCERY_ORDER').some((feature) => feature.id === 'food.delivery_checkout'));
  assert.ok(getFeaturesForIntent('JOB_SEEKING').some((feature) => feature.id === 'employment.job_matching'));
  assert.ok(getFeaturesForIntent('APPLICATION_ANSWER_CORRECTION').some((feature) => feature.id === 'employment.application_lodging'));
  const applicationLodging = getFeatureById('employment.application_lodging');
  assert.ok(applicationLodging.sourceModules.includes('src/employment/professionalCareer.js'));
  assert.ok(applicationLodging.regressionTests.includes('tests/employment-professional-career.test.js'));
  assert.ok(applicationLodging.sourceModules.includes('src/core/adapters/applicationPackJourney.js'));
  assert.ok(applicationLodging.regressionTests.includes('tests/core-v2-application-pack-journey.test.js'));
});
