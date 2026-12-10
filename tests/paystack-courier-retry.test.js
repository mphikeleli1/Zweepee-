import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameVerifiedRestaurantPayment, isRetryableCourierBookingFailure } from '../src/worker.js';

test('same verified Paystack event can resume courier booking after payment is already recorded', () => {
  const order = {
    customer_total_cents: 12500,
    payment_status: 'PAID',
    payment_event_id: 'evt-123',
    status: 'PAID',
    courier_booking_id: null
  };
  assert.equal(isSameVerifiedRestaurantPayment(order, 12500, 'evt-123'), true);
});

test('a different payment event cannot reuse an already-paid restaurant order', () => {
  const order = {
    customer_total_cents: 12500,
    payment_status: 'PAID',
    payment_event_id: 'evt-123',
    status: 'PAID',
    courier_booking_id: null
  };
  assert.equal(isSameVerifiedRestaurantPayment(order, 12500, 'evt-456'), false);
  assert.equal(isSameVerifiedRestaurantPayment(order, 12501, 'evt-123'), false);
});

test('same payment event remains recognised after courier booking is recorded', () => {
  const order = {
    customer_total_cents: 12500,
    payment_status: 'PAID',
    payment_event_id: 'evt-123',
    status: 'COURIER_BOOKED',
    courier_booking_id: 'booking-1'
  };
  assert.equal(isSameVerifiedRestaurantPayment(order, 12500, 'evt-123'), true);
});

test('only explicit provider proof that no booking was created enables a Paystack retry', () => {
  assert.equal(isRetryableCourierBookingFailure({
    success: false, errorCode: 'COURIER_BOOKING_SAFE_TO_RETRY'
  }), true);
  assert.equal(isRetryableCourierBookingFailure({
    success: false, errorCode: 'COURIER_BOOKING_REJECTED'
  }), false);
});

test('ambiguous courier outcomes and persistence failures are never automatically retried', () => {
  assert.equal(isRetryableCourierBookingFailure({ success: false, errorCode: 'COURIER_BOOKING_OUTCOME_UNCERTAIN' }), false);
  assert.equal(isRetryableCourierBookingFailure({ success: false, errorCode: 'COURIER_BOOKING_PERSISTENCE_FAILED' }), false);
  assert.equal(isRetryableCourierBookingFailure({ success: false, errorCode: 'COURIER_QUOTE_EXPIRED' }), false);
  assert.equal(isRetryableCourierBookingFailure({ success: true, bookingId: 'booking-1' }), false);
});
