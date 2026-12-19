import { calculatePercentageCents, addCents } from './money.js';

export const DEFAULT_PRICING_CONFIG = {
  STORE_GOODS_MARKUP_PERCENT: 0,
  STORE_TRANSPORT_MARGIN_LOW_PERCENT: 10,
  STORE_TRANSPORT_MARGIN_HIGH_PERCENT: 20,
  STORE_CART_THRESHOLD_CENTS: 10000,
  P2P_GOODS_COMMISSION_PERCENT: 5,
  P2P_TRANSPORT_MARGIN_PERCENT: 20,
  TRANSPORT_ONLY_MARGIN_PERCENT: 20,
  JOB_MATCHING_FLAT_FEE_CENTS: 0, // Employment matching remains free
  SERVICE_REFERRAL_COMMISSION_PERCENT: 5, // Default 5% affiliate referral commission
  NON_AFFILIATE_SERVICE_FEE_CENTS: 1000, // R10.00 transparent service fee for municipal bills/fines where no provider affiliate rebate exists
  CONCIERGE_FLIGHT_FEE_CENTS: 0, // Flight booking is free to travellers; provider commission is negotiated separately
  PAYMENT_PROCESSING_FEE_CENTS: 250,
  PAYFAST_ZERO_FEE_THRESHOLD_CENTS: 300000, // R3,000.00 zero payment processing fee threshold for PayFast Instant EFT
  PLATFORM_SERVICE_FEE_BPS: 500,
  MARKETPLACE_COMMISSION_BPS: 200,
  MARKETPLACE_COURIER_MARKUP_BPS: 2000,
  MARKETPLACE_LISTING_FEE_CENTS: 0,
  MARKETPLACE_SELLER_SUBSCRIPTION_CENTS: 0,
  MARKETPLACE_BUSINESS_SUBSCRIPTION_CENTS: 0,
  MARKETPLACE_PROMOTION_BOOST_CENTS: 0,
  MARKETPLACE_PROMOTION_FEATURED_CENTS: 0,
  MARKETPLACE_PROMOTION_LOCAL_CENTS: 0,
  MARKETPLACE_PROMOTION_CATEGORY_CENTS: 0,
  MARKETPLACE_PROMOTION_BUSINESS_CENTS: 0,
  PLATFORM_FIXED_SERVICE_FEE_CENTS: 0
};

export async function getPricingConfig(dbOrKv) {
  if (!dbOrKv) return { ...DEFAULT_PRICING_CONFIG };

  try {
    if (typeof dbOrKv.prepare === 'function') {
      const { results } = await dbOrKv.prepare('SELECT key, value FROM pricing_config').all();
      if (results && results.length > 0) {
        const config = { ...DEFAULT_PRICING_CONFIG };
        for (const row of results) {
          config[row.key] = Number(row.value);
        }
        return config;
      }
    }
  } catch (err) {
    // fallback
  }

  return { ...DEFAULT_PRICING_CONFIG };
}

/**
 * Calculates pricing & monetization deterministically for ALL intent modes.
 * Waives R2.50 payment fee (`paymentFeeCents = 0`) when user chooses PayFast Instant EFT for orders <= R3,000.
 */
export function calculatePricing({
  intentMode,
  goodsSubtotalCents = 0,
  rawTransportQuoteCents = 0,
  hasAffiliateCommissionProgram = true,
  customReferralCommissionPercent = null,
  isPayFastInstantEFT = false,
  config = DEFAULT_PRICING_CONFIG
}) {
  const cfg = { ...DEFAULT_PRICING_CONFIG, ...config };

  let goodsMarkupCents = 0;
  let p2pCommissionCents = 0;
  let transportMarginCents = 0;
  let jobMatchingFeeCents = 0;
  let referralCommissionCents = 0;
  let serviceConvenienceFeeCents = 0;
  let flatFeeCents = 0;

  const mode = (intentMode || '').toUpperCase();

  if (mode === 'FLAT_FEE') {
    // Once-off flat fee services (e.g. filing, appeals, booking, quote preparation)
    flatFeeCents = goodsSubtotalCents || 0;
  } else if (mode === 'FREE' || mode === 'SUBSCRIPTION') {
    // Free tier or recurring services covered under active subscription
    goodsSubtotalCents = 0;
    flatFeeCents = 0;
    goodsMarkupCents = 0;
    transportMarginCents = 0;
  } else if (mode === 'FIVE_PERCENT_ON_TOP') {
    // 5% fee on top of third-party statutory cost
    serviceConvenienceFeeCents = calculatePercentageCents(goodsSubtotalCents, cfg.PLATFORM_SERVICE_FEE_BPS / 100);
  } else if (mode === 'BUY_PLUS_DELIVER') {
    // Physical store goods strictly 0% markup
    goodsMarkupCents = calculatePercentageCents(goodsSubtotalCents, cfg.STORE_GOODS_MARKUP_PERCENT);

    if (goodsSubtotalCents < cfg.STORE_CART_THRESHOLD_CENTS) {
      transportMarginCents = calculatePercentageCents(rawTransportQuoteCents, cfg.STORE_TRANSPORT_MARGIN_LOW_PERCENT);
    } else {
      transportMarginCents = calculatePercentageCents(rawTransportQuoteCents, cfg.STORE_TRANSPORT_MARGIN_HIGH_PERCENT);
    }
  } else if (mode === 'P2P_SALE' || mode === 'A2A_SELL' || mode === 'A2A_BUY') {
    // Pure P2P Match & Escrow: 5% Commission on goods value (transport unbundled as separate optional service)
    p2pCommissionCents = calculatePercentageCents(goodsSubtotalCents, cfg.P2P_GOODS_COMMISSION_PERCENT);
    if (rawTransportQuoteCents > 0) {
      transportMarginCents = calculatePercentageCents(rawTransportQuoteCents, cfg.P2P_TRANSPORT_MARGIN_PERCENT);
    }
  } else if (mode === 'TRANSPORT_ONLY') {
    transportMarginCents = calculatePercentageCents(rawTransportQuoteCents, cfg.TRANSPORT_ONLY_MARGIN_PERCENT);
  } else if (mode === 'JOB_MATCHING') {
    // Employment Phase 1 is free to candidates and has no employer placement fees.
    // Keep the legacy intent mode compatible while returning a zero fee.
    jobMatchingFeeCents = 0;
  } else if (mode === 'SERVICE_REFERRAL' || mode === 'BILL_PAYMENT') {
    if (hasAffiliateCommissionProgram) {
      // Affiliate Commission earned directly from gateway provider (Flash 3%, Travelpayouts 7%, Amadeus 5%, Airalo 10%, Quicket 5%, Awin 7%)
      const effectiveReferralRate = (customReferralCommissionPercent !== null && customReferralCommissionPercent !== undefined)
        ? Number(customReferralCommissionPercent)
        : cfg.SERVICE_REFERRAL_COMMISSION_PERCENT;

      referralCommissionCents = calculatePercentageCents(goodsSubtotalCents, effectiveReferralRate);
    } else {
      // Transparent convenience fee for municipal bills (PayAt / 3PE rates, traffic fines, SABC) where no provider rebate exists
      serviceConvenienceFeeCents = cfg.NON_AFFILIATE_SERVICE_FEE_CENTS;
    }
  } else {
    if (goodsSubtotalCents < cfg.STORE_CART_THRESHOLD_CENTS) {
      transportMarginCents = calculatePercentageCents(rawTransportQuoteCents, cfg.STORE_TRANSPORT_MARGIN_LOW_PERCENT);
    } else {
      transportMarginCents = calculatePercentageCents(rawTransportQuoteCents, cfg.STORE_TRANSPORT_MARGIN_HIGH_PERCENT);
    }
  }

  const finalGoodsCents = addCents(goodsSubtotalCents, goodsMarkupCents);
  const finalTransportCents = addCents(rawTransportQuoteCents, transportMarginCents);
  const platformFeeCents = addCents(goodsMarkupCents, p2pCommissionCents, transportMarginCents, jobMatchingFeeCents, referralCommissionCents, serviceConvenienceFeeCents);

  // PayFast Instant EFT Zero Fee override for amounts <= R3,000 (300,000 cents)
  const isZeroFeeEligible = isPayFastInstantEFT && (addCents(finalGoodsCents, finalTransportCents, p2pCommissionCents, jobMatchingFeeCents, serviceConvenienceFeeCents) <= cfg.PAYFAST_ZERO_FEE_THRESHOLD_CENTS);
  const paymentFeeCents = isZeroFeeEligible ? 0 : cfg.PAYMENT_PROCESSING_FEE_CENTS;

  const totalCustomerPaysCents = addCents(finalGoodsCents, finalTransportCents, p2pCommissionCents, jobMatchingFeeCents, serviceConvenienceFeeCents, paymentFeeCents);

  return {
    intentMode: mode,
    goodsSubtotalCents,
    goodsMarkupCents,
    finalGoodsCents,
    rawTransportQuoteCents,
    transportMarginCents,
    finalTransportCents,
    p2pCommissionCents,
    jobMatchingFeeCents,
    referralCommissionCents,
    serviceConvenienceFeeCents,
    platformFeeCents,
    paymentFeeCents,
    isZeroFeeInstantEFT: isZeroFeeEligible,
    totalCustomerPaysCents
  };
}

export const PRICING_CONFIG_RULES = Object.freeze({
  STORE_GOODS_MARKUP_PERCENT: { type: 'percent', min: 0, max: 100 },
  STORE_TRANSPORT_MARGIN_LOW_PERCENT: { type: 'percent', min: 0, max: 100 },
  STORE_TRANSPORT_MARGIN_HIGH_PERCENT: { type: 'percent', min: 0, max: 100 },
  STORE_CART_THRESHOLD_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  P2P_GOODS_COMMISSION_PERCENT: { type: 'percent', min: 0, max: 100 },
  P2P_TRANSPORT_MARGIN_PERCENT: { type: 'percent', min: 0, max: 100 },
  TRANSPORT_ONLY_MARGIN_PERCENT: { type: 'percent', min: 0, max: 100 },
  JOB_MATCHING_FLAT_FEE_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  SERVICE_REFERRAL_COMMISSION_PERCENT: { type: 'percent', min: 0, max: 100 },
  NON_AFFILIATE_SERVICE_FEE_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  CONCIERGE_FLIGHT_FEE_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  PAYMENT_PROCESSING_FEE_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  PAYFAST_ZERO_FEE_THRESHOLD_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  MARKETPLACE_COMMISSION_BPS: { type: 'basis_points', min: 0, max: 10000 },
  MARKETPLACE_LISTING_FEE_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  MARKETPLACE_SELLER_SUBSCRIPTION_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  MARKETPLACE_BUSINESS_SUBSCRIPTION_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  MARKETPLACE_COURIER_MARKUP_BPS: { type: 'basis_points', min: 0, max: 10000 },
  PLATFORM_FIXED_SERVICE_FEE_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  PLATFORM_SERVICE_FEE_BPS: { type: 'basis_points', min: 0, max: 10000 },
  MARKETPLACE_PROMOTION_BOOST_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  MARKETPLACE_PROMOTION_FEATURED_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  MARKETPLACE_PROMOTION_LOCAL_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  MARKETPLACE_PROMOTION_CATEGORY_CENTS: { type: 'cents', min: 0, max: 1000000000000 },
  MARKETPLACE_PROMOTION_BUSINESS_CENTS: { type: 'cents', min: 0, max: 1000000000000 }
});

export function validatePricingUpdates(updates) {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return { ok: false, code: 'PRICING_UPDATES_INVALID' };
  }
  const entries = Object.entries(updates);
  if (!entries.length || entries.length > 40) return { ok: false, code: 'PRICING_UPDATES_INVALID' };
  const validated = {};
  for (const [key, raw] of entries) {
    const rule = PRICING_CONFIG_RULES[key];
    const value = typeof raw === 'number' ? raw
      : typeof raw === 'string' && /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : NaN;
    if (!rule || !Number.isFinite(value) || value < rule.min || value > rule.max ||
        (rule.type !== 'percent' && !Number.isInteger(value))) {
      return { ok: false, code: 'PRICING_VALUE_INVALID', key };
    }
    validated[key] = value;
  }
  return { ok: true, updates: validated };
}

export async function updatePricingConfig(db, { updates, actorId, reason, now = Date.now() } = {}) {
  if (!db?.batch || !db?.prepare) return { ok: false, code: 'PRICING_DATABASE_UNAVAILABLE' };
  if (typeof actorId !== 'string' || actorId.trim().length < 3 || actorId.length > 120 ||
      typeof reason !== 'string' || reason.trim().length < 5 || reason.length > 500) {
    return { ok: false, code: 'PRICING_AUDIT_DETAILS_REQUIRED' };
  }
  const checked = validatePricingUpdates(updates);
  if (!checked.ok) return checked;
  const auditId = crypto.randomUUID();
  const statements = Object.entries(checked.updates).map(([key, value]) =>
    db.prepare(`INSERT INTO pricing_config (key,value,description,updated_at)
      VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
      .bind(key, String(value), PRICING_CONFIG_RULES[key].type, now)
  );
  statements.push(db.prepare(`INSERT INTO pricing_config_audit
    (audit_id,actor_id,reason,changes_json,created_at) VALUES (?,?,?,?,?)`)
    .bind(auditId, actorId.trim(), reason.trim(), JSON.stringify(checked.updates), now));
  try {
    await db.batch(statements);
    return { ok: true, auditId, updates: checked.updates };
  } catch {
    return { ok: false, code: 'PRICING_CONFIG_SAVE_FAILED' };
  }
}

