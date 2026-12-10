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

test('transient courier failures keep the Paystack event retryable', () => {
  assert.equal(isRetryableCourierBookingFailure({ success: false, errorCode: 'COURIER_BOOKING_PROVIDER_UNAVAILABLE' }), true);
  assert.equal(isRetryableCourierBookingFailure({ success: false, errorCode: 'COURIER_BOOKING_PERSISTENCE_FAILED' }), true);
  assert.equal(isRetryableCourierBookingFailure({ success: false, errorCode: 'COURIER_QUOTE_EXPIRED' }), false);
  assert.equal(isRetryableCourierBookingFailure({ success: true, bookingId: 'booking-1' }), false);
});
