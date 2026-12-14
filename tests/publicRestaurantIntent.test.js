import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePublicRestaurantRequest, isRecognizedPublicRestaurantRequest } from '../src/commerce/publicRestaurantIntent.js';

test('natural restaurant requests recognise KFC without inventing an area', () => {
  assert.deepEqual(parsePublicRestaurantRequest('Get me KFC'), {
    brandId: 'kfc', area: '', needsArea: true, resumed: false
  });
});

test('a bare restaurant brand name starts the ordering journey', () => {
  assert.deepEqual(parsePublicRestaurantRequest('KFC'), {
    brandId: 'kfc', area: '', needsArea: true, resumed: false
  });
  assert.deepEqual(parsePublicRestaurantRequest('KFC please'), {
    brandId: 'kfc', area: '', needsArea: true, resumed: false
  });
});

test('restaurant request parser accepts chain aliases and explicit areas', () => {
  const result = parsePublicRestaurantRequest("Can I get McDonald's near Sandton?");
  assert.equal(result.brandId, 'mcdonalds');
  assert.equal(result.area, 'sandton');
  assert.equal(result.needsArea, false);
  const steers = parsePublicRestaurantRequest('order from Steers in Rosebank');
  assert.equal(steers.brandId, 'steers');
  assert.equal(steers.area, 'rosebank');
});

test('saved delivery area is reused for a recognised chain request', () => {
  const result = parsePublicRestaurantRequest('get me KFC', { savedArea: 'Sandton, Johannesburg' });
  assert.equal(result.brandId, 'kfc');
  assert.equal(result.area, 'Sandton, Johannesburg');
  assert.equal(result.needsArea, false);
});

test('pending restaurant request consumes the next area reply', () => {
  const result = parsePublicRestaurantRequest('Sandton, Johannesburg', { pendingBrandId: 'kfc' });
  assert.deepEqual(result, {
    brandId: 'kfc', area: 'sandton, johannesburg', needsArea: false, resumed: true
  });
});

test('unknown brands and unrelated messages are not treated as restaurant orders', () => {
  assert.equal(parsePublicRestaurantRequest('get me a pizza'), null);
  assert.equal(parsePublicRestaurantRequest('hello'), null);
});


test('restaurant catalogue parsing recognises only explicit supported brand names', () => {
  assert.equal(isRecognizedPublicRestaurantRequest('KFC'), true);
  assert.equal(isRecognizedPublicRestaurantRequest('KFC please'), true);
  assert.equal(isRecognizedPublicRestaurantRequest('Get KHC'), false);
  assert.equal(isRecognizedPublicRestaurantRequest('KHC'), false);
  assert.equal(isRecognizedPublicRestaurantRequest('hello'), false);
  assert.equal(isRecognizedPublicRestaurantRequest('find me a job'), false);
});
