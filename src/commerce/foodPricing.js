/**
 * Food delivery pricing is deliberately separate from the general commerce
 * pricing rules. All values are integer cents.
 *
 * Customer total = restaurant menu total + actual courier quote + 20% courier
 * margin. The breakdown is for internal settlement only; never render it to
 * the customer.
 */
export function calculateFoodDeliveryPrice({ foodSubtotalCents, courierQuoteCents }) {
  const food = Number(foodSubtotalCents);
  const courier = Number(courierQuoteCents);

  if (!Number.isSafeInteger(food) || food <= 0) {
    throw new TypeError('A verified positive restaurant subtotal is required.');
  }
  if (!Number.isSafeInteger(courier) || courier <= 0) {
    throw new TypeError('A verified positive courier quote is required.');
  }

  const courierMarginCents = Math.round(courier * 20 / 100);
  const customerTotalCents = food + courier + courierMarginCents;

  if (!Number.isSafeInteger(customerTotalCents)) {
    throw new RangeError('Food delivery total is outside the supported range.');
  }

  return Object.freeze({
    foodSubtotalCents: food,
    courierCostCents: courier,
    courierMarginCents,
    courierSettlementCents: courier,
    platformSettlementCents: courierMarginCents,
    customerTotalCents,
    totalCustomerPaysCents: customerTotalCents
  });
}
