/** Deterministic validation of the exact restaurant/courier/platform Paystack split. */

export function isValidFoodSplitPayment(order, paymentData) {
  const restaurantCode = String(order?.paystack_restaurant_subaccount_code || '');
  const courierCode = String(order?.paystack_courier_subaccount_code || '');
  const restaurantShare = Number(order?.expected_restaurant_share_cents);
  const courierShare = Number(order?.expected_courier_share_cents);
  const platformShare = Number(order?.expected_platform_share_cents);
  const split = paymentData?.split;
  const formula = split?.formula;
  const actual = split?.shares;
  if (!/^ACCT_[A-Za-z0-9]{6,}$/.test(restaurantCode) ||
      !/^ACCT_[A-Za-z0-9]{6,}$/.test(courierCode) || restaurantCode === courierCode ||
      !Number.isSafeInteger(restaurantShare) || restaurantShare <= 0 ||
      !Number.isSafeInteger(courierShare) || courierShare <= 0 ||
      !Number.isSafeInteger(platformShare) || platformShare < 0 ||
      restaurantShare + courierShare + platformShare !== Number(paymentData?.amount) ||
      formula?.type !== 'flat' || formula?.bearer_type !== 'account' ||
      !Array.isArray(formula?.subaccounts) || formula.subaccounts.length !== 2 ||
      !Array.isArray(actual?.subaccounts) || actual.subaccounts.length !== 2 ||
      !Number.isSafeInteger(actual?.integration) || actual.integration < 0 ||
      !Number.isSafeInteger(actual?.paystack) || actual.paystack < 0 ||
      actual.integration + actual.paystack !== platformShare) return false;

  const formulaShares = new Map(formula.subaccounts.map(item =>
    [String(item?.subaccount_code || ''), Number(item?.share)]));
  const actualShares = new Map(actual.subaccounts.map(item =>
    [String(item?.subaccount_code || ''), Number(item?.amount)]));
  return formulaShares.size === 2 && actualShares.size === 2 &&
    formulaShares.get(restaurantCode) === restaurantShare &&
    formulaShares.get(courierCode) === courierShare &&
    actualShares.get(restaurantCode) === restaurantShare &&
    actualShares.get(courierCode) === courierShare;
}

export function getFoodPaymentSettlementEvidence(order, paymentData) {
  const restaurantCode = String(order?.paystack_restaurant_subaccount_code || '');
  const courierCode = String(order?.paystack_courier_subaccount_code || '');
  const shares = paymentData?.split?.shares;
  const subaccounts = Array.isArray(shares?.subaccounts) ? shares.subaccounts : [];
  const credits = new Map(subaccounts.map(item =>
    [String(item?.subaccount_code || ''), Number(item?.amount)]));
  const fee = Number.isSafeInteger(paymentData?.fees) && paymentData.fees >= 0
    ? paymentData.fees : null;
  return {
    splitVerified: isValidFoodSplitPayment(order, paymentData),
    actualRestaurantShareCents: credits.get(restaurantCode),
    actualCourierShareCents: credits.get(courierCode),
    actualIntegrationShareCents: shares?.integration,
    actualPaystackShareCents: shares?.paystack,
    paystackFeeCents: fee
  };
}

export function isValidPaystackSuccessEvent(payload) {
  return payload?.event === 'charge.success' &&
    typeof payload?.data?.reference === 'string' && payload.data.reference.trim().length > 0 &&
    Number.isSafeInteger(payload?.data?.amount) && payload.data.amount > 0 &&
    String(payload?.data?.currency || '').toUpperCase() === 'ZAR' &&
    payload?.data?.status === 'success' &&
    ((Number.isSafeInteger(payload?.data?.id) && payload.data.id > 0) ||
      (typeof payload?.data?.id === 'string' && /^[1-9][0-9]{0,19}$/.test(payload.data.id)));
}
