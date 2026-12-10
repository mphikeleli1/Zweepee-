/**
 * Delivery pricing for mrAI commerce. All values are integer cents.
 *
 * The selected courier's verified quote is the cost basis. mrAI adds a
 * a tiered 10% / 20% margin to that quote based on goods subtotal. Goods are priced separately at the
 * merchant's verified price; the customer sees one combined total.
 */
export function calculateDeliveryPrice({ goodsSubtotalCents = 0, courierQuoteCents, marginRatePercent = 20 }) {
  const goods = Number(goodsSubtotalCents);
  const courier = Number(courierQuoteCents);

  if (!Number.isSafeInteger(goods) || goods < 0) {
    throw new TypeError('Goods subtotal must be a non-negative verified amount.');
  }
  if (!Number.isSafeInteger(courier) || courier <= 0) {
    throw new TypeError('A verified positive courier quote is required.');
  }

  if (!Number.isSafeInteger(marginRatePercent) || marginRatePercent < 0 || marginRatePercent > 100) {
    throw new TypeError('A valid delivery margin percentage is required.');
  }
  const courierMarginCents = Math.round(courier * marginRatePercent / 100);
  const customerTotalCents = goods + courier + courierMarginCents;
  if (!Number.isSafeInteger(customerTotalCents)) {
    throw new RangeError('Delivery total is outside the supported range.');
  }

  return Object.freeze({
    goodsSubtotalCents: goods,
    courierCostCents: courier,
    courierMarginCents,
    marginRatePercent,
    courierSettlementCents: courier,
    platformSettlementCents: courierMarginCents,
    customerTotalCents,
    totalCustomerPaysCents: customerTotalCents
  });
}

// Backward-compatible name for existing restaurant checkout callers.
export function calculateFoodDeliveryPrice({ foodSubtotalCents, courierQuoteCents }) {
  if (!Number.isSafeInteger(Number(foodSubtotalCents)) || Number(foodSubtotalCents) <= 0) {
    throw new TypeError('A verified positive restaurant subtotal is required.');
  }
  return calculateDeliveryPrice({
    goodsSubtotalCents: Number(foodSubtotalCents),
    courierQuoteCents,
    marginRatePercent: Number(foodSubtotalCents) < 10000 ? 10 : 20
  });
}
