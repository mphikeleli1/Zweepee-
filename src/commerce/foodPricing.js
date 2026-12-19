/**
 * Delivery pricing for mrAI commerce. All values are integer cents.
 * Courier margins are sourced from the shared platform pricing configuration.
 */
import { DEFAULT_PRICING_CONFIG, getPricingConfig } from '../lib/pricing.js';

export function calculateDeliveryPrice({
  goodsSubtotalCents = 0,
  courierQuoteCents,
  marginRatePercent = DEFAULT_PRICING_CONFIG.STORE_TRANSPORT_MARGIN_HIGH_PERCENT
}) {
  const goods = Number(goodsSubtotalCents);
  const courier = Number(courierQuoteCents);

  if (!Number.isSafeInteger(goods) || goods < 0) {
    throw new TypeError('Goods subtotal must be a non-negative verified amount.');
  }
  if (!Number.isSafeInteger(courier) || courier <= 0) {
    throw new TypeError('A verified positive courier quote is required.');
  }
  if (!Number.isFinite(marginRatePercent) || marginRatePercent < 0 || marginRatePercent > 100) {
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
export function calculateFoodDeliveryPrice({
  foodSubtotalCents,
  courierQuoteCents,
  config = DEFAULT_PRICING_CONFIG
}) {
  if (!Number.isSafeInteger(Number(foodSubtotalCents)) || Number(foodSubtotalCents) <= 0) {
    throw new TypeError('A verified positive restaurant subtotal is required.');
  }
  const cfg = { ...DEFAULT_PRICING_CONFIG, ...config };
  const marginRatePercent = Number(foodSubtotalCents) < cfg.STORE_CART_THRESHOLD_CENTS
    ? cfg.STORE_TRANSPORT_MARGIN_LOW_PERCENT
    : cfg.STORE_TRANSPORT_MARGIN_HIGH_PERCENT;
  return calculateDeliveryPrice({
    goodsSubtotalCents: Number(foodSubtotalCents),
    courierQuoteCents,
    marginRatePercent
  });
}

/** Loads the current D1 pricing settings before calculating a live food quote. */
export async function calculateConfiguredFoodDeliveryPrice({ db, foodSubtotalCents, courierQuoteCents } = {}) {
  if (!db?.prepare) throw new TypeError('A pricing database is required.');
  const config = await getPricingConfig(db);
  return calculateFoodDeliveryPrice({ foodSubtotalCents, courierQuoteCents, config });
}
