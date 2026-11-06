import { calculatePercentageCents, addCents } from './money.js';

export const DEFAULT_PRICING_CONFIG = {
  FLAT_FEE_CENTS: 15000, // R150 for once-off service
  STORE_GOODS_MARKUP_PERCENT: 0,
  STORE_GOODS_SERVICE_FEE_PERCENT: 5, // 5% on top non-food/non-grocery
  FOOD_GROCERY_MARKUP_PERCENT: 0,
  FOOD_GROCERY_SERVICE_FEE_PERCENT: 0,
  TRANSPORT_MARGIN_PERCENT: 20, // 20% on top of provider fee
  STORE_TRANSPORT_MARGIN_LOW_PERCENT: 10,
  STORE_TRANSPORT_MARGIN_HIGH_PERCENT: 20,
  STORE_CART_THRESHOLD_CENTS: 10000,
  P2P_GOODS_COMMISSION_PERCENT: 5,
  P2P_TRANSPORT_MARGIN_PERCENT: 20,
  TRANSPORT_ONLY_MARGIN_PERCENT: 20,
  RECOVERY_PERCENT_CAP: 10, // Capped percentage, disclosed upfront
  STORE_COMMISSION_PERCENT_CAP: 1.5, // 1.5% capped
  PLATFORM_COMMISSION_PERCENT_CAP: 1.5, // 1.5% capped
  SOLO_PROFESSIONAL_PLATFORM_CENTS: 29900, // R299/month
  SME_BACK_OFFICE_CENTS: 29900, // R299/month
  GROUP_PRACTICE_CENTS: 59900, // R599/month
  JOB_MATCHING_FLAT_FEE_CENTS: 50000, // R500.00 employer placement fee (job seekers R0.00 free by law)
  JOB_MATCHING_JOB_SEEKER_FEE_CENTS: 0, // R0. Free by law for job seekers
  SERVICE_REFERRAL_COMMISSION_PERCENT: 5, // Default 5% affiliate referral commission
  NON_AFFILIATE_SERVICE_FEE_CENTS: 1000, // R10.00 transparent service fee for municipal bills/fines where no provider affiliate rebate exists
  CONCIERGE_FLIGHT_FEE_CENTS: 35000, // R350.00 configurable flight concierge fee
  PAYMENT_PROCESSING_FEE_CENTS: 0, // 0 passed through at cost by licensed provider
  PAYFAST_ZERO_FEE_THRESHOLD_CENTS: 300000 // R3,000.00 zero payment processing fee threshold for PayFast Instant EFT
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
    serviceConvenienceFeeCents = calculatePercentageCents(goodsSubtotalCents, 5);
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
    // Tiered Employer Placement Fee (Job Seekers strictly R0.00 free):
    // 1. Entry-Level / High-Volume (< R8,000/mo salary e.g. Cashier, Waiter): Flat R500.00 placement fee
    // 2. Mid-Tier Professional (R8,000 - R25,000/mo salary e.g. Postgraduate, Developer): 8% of 1st month salary
    // 3. Senior / Executive (> R25,000/mo salary): 12% of 1st month salary
    const salaryCents = goodsSubtotalCents || 0;
    if (salaryCents > 0) {
      if (salaryCents < 800000) { // < R8,000/mo
        jobMatchingFeeCents = cfg.JOB_MATCHING_FLAT_FEE_CENTS; // R500.00
      } else if (salaryCents <= 2500000) { // R8,000 - R25,000/mo
        jobMatchingFeeCents = calculatePercentageCents(salaryCents, 8); // 8%
      } else { // > R25,000/mo
        jobMatchingFeeCents = calculatePercentageCents(salaryCents, 12); // 12%
      }
    } else {
      jobMatchingFeeCents = cfg.JOB_MATCHING_FLAT_FEE_CENTS;
    }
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
  const paymentFeeCents = isZeroFeeEligible ? 0 : (cfg.PAYMENT_PROCESSING_FEE_CENTS !== undefined ? cfg.PAYMENT_PROCESSING_FEE_CENTS : 0);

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
