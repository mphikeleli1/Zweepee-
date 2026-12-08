import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isTravelBundleRequest,
  updateTravelRequest,
  nextTravelQuestion,
  renderTravelIntake
} from '../src/commerce/travelConcierge.js';

test('recognises a combined hotel, flight and rental-car request', () => {
  assert.equal(isTravelBundleRequest('Find a safe hotel near a mall, book my flight and rent a car'), true);
});

test('captures known travel preferences without inventing missing trip dates', () => {
  const request = updateTravelRequest(null, 'Find me a safe hotel within walking distance of a mall in JHB, flight from Johannesburg to Durban Thursday, rental car Friday to Monday, budget R6k');
  assert.equal(request.hotelCity, 'Johannesburg');
  assert.equal(request.hotelWalkableToMall, true);
  assert.equal(request.hotelSafetyPriority, true);
  assert.equal(request.flightOrigin, 'Johannesburg');
  assert.equal(request.flightDestination, 'Durban');
  assert.equal(request.budgetZar, 6000);
  assert.equal(request.flightDate, undefined);
  assert.match(nextTravelQuestion(request), /exact calendar date of your flight/i);
});

test('collects exact dates and asks for any remaining required details', () => {
  let request = updateTravelRequest(null, 'Hotel in Johannesburg, flight from Johannesburg to Durban, 2026-12-10, 2026-12-10 2026-12-11 2026-12-14, budget R6000, 1 passenger');
  assert.equal(request.flightDate, '2026-12-10');
  assert.equal(request.hotelCheckIn, '2026-12-10');
  assert.equal(request.hotelCheckOut, '2026-12-11');
  assert.equal(request.carPickupDate, '2026-12-11');
  assert.equal(request.carDropoffDate, '2026-12-14');
  assert.equal(request.passengers, 1);
  assert.match(renderTravelIntake(request, nextTravelQuestion(request)), /Nothing has been booked or paid/);
});
