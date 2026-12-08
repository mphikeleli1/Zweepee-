/**
 * Food delivery pricing is deliberately separate from the general commerce
 * pricing rules. All values are integer cents.
 *
 * Customer total = restaurant menu total + actual courier quote + a transport
 * margin of 10% when the food subtotal is below R100, otherwise 20%.
 * The breakdown is internal settlement data only.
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

  const marginRatePercent = food < 10000 ? 10 : 20;
  const courierMarginCents = Math.round(courier * marginRatePercent / 100);
  const customerTotalCents = food + courier + courierMarginCents;

  if (!Number.isSafeInteger(customerTotalCents)) {
    throw new RangeError('Food delivery total is outside the supported range.');
  }

  return Object.freeze({
    foodSubtotalCents: food,
    courierCostCents: courier,
    courierMarginCents,
    marginRatePercent,
    courierSettlementCents: courier,
    platformSettlementCents: courierMarginCents,
    customerTotalCents,
    totalCustomerPaysCents: customerTotalCents
  });
}
