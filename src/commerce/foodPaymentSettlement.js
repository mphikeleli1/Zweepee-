import { createPersonalMemoryStore } from '../memory/personalMemoryStore.js';
import { createEconomicTrackRecord } from '../memory/economicTrackRecord.js';

/**
 * Shared, fail-closed settlement coordinator for signed Paystack webhooks and
 * audited operator recovery. Provider transaction IDs are never conflated with
 * webhook event IDs. The order CAS and courier claim remain the final race guards.
 */
export async function settleVerifiedFoodOrder({
  env, restaurantOrders, order, paymentData, source, eventId,
  getSettlementEvidence, fulfillOrder, isRetryableCourierBookingFailure,
  reviewer = null, evidenceReference = null
}) {
  const reference = String(paymentData?.reference || '');
  const transactionId = String(paymentData?.transactionId || '');
  const amountCents = Number(paymentData?.amountCents);
  const currency = String(paymentData?.currency || '').toUpperCase();
  const sourceName = String(source || '').toUpperCase();
  if (!env?.DB?.prepare || !restaurantOrders || !order ||
      typeof getSettlementEvidence !== 'function' || typeof fulfillOrder !== 'function' ||
      typeof isRetryableCourierBookingFailure !== 'function' ||
      !['PAYSTACK_WEBHOOK', 'OPERATOR_RECOVERY'].includes(sourceName) ||
      !reference || reference !== String(order.payment_reference || '') ||
      currency !== 'ZAR' || !Number.isSafeInteger(amountCents) || amountCents <= 0 ||
      amountCents !== Number(order.customer_total_cents) ||
      !/^[1-9][0-9]{0,19}$/.test(transactionId) ||
      BigInt(transactionId) > 18446744073709551615n ||
      !String(eventId || '').trim() ||
      (sourceName === 'OPERATOR_RECOVERY' &&
        (String(reviewer || '').trim().length < 2 || String(evidenceReference || '').trim().length < 8))) {
    return { ok: false, reason: 'VERIFIED_PAYMENT_INPUT_INVALID', fulfillmentStarted: false };
  }
  const evidence = getSettlementEvidence(order, { amount: amountCents, split: paymentData.split, fees: paymentData.feeCents });
  const persisted = await restaurantOrders.getOrderByPaymentReference(reference);
  if (!persisted || String(persisted.order_id) !== String(order.order_id) ||
      Number(persisted.customer_total_cents) !== amountCents) {
    return { ok: false, reason: 'ORDER_REFERENCE_OR_AMOUNT_MISMATCH', fulfillmentStarted: false };
  }
  let paid;
  if (!evidence.splitVerified) {
    if (persisted.payment_status === 'PAID') {
      if (persisted.payment_split_state !== 'MISMATCH' ||
          String(persisted.paystack_transaction_id || '') !== transactionId) {
        return { ok: false, reason: 'EXISTING_PAYMENT_CONFLICT', fulfillmentStarted: false };
      }
      paid = { updated: false, duplicate: true, order: persisted };
    } else {
      paid = await restaurantOrders.markPaymentSplitMismatch({
        reference, amountCents, eventId: String(eventId), providerTransactionId: transactionId,
        paidAt: Number(paymentData.paidAt) || Date.now(),
        actualRestaurantShareCents: evidence.actualRestaurantShareCents,
        actualCourierShareCents: evidence.actualCourierShareCents,
        actualIntegrationShareCents: evidence.actualIntegrationShareCents,
        actualPaystackShareCents: evidence.actualPaystackShareCents,
        paystackFeeCents: evidence.paystackFeeCents
      });
    }
    if (!paid.updated && !paid.duplicate) return { ok: false, reason: paid.reason || 'SPLIT_MISMATCH_RECORD_FAILED', fulfillmentStarted: false };
    await env.DB.prepare(`INSERT INTO payment_reconciliation_events
      (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at, resolution_note)
      VALUES ('PAYSTACK', ?, ?, ?, 'ZAR', 'NEEDS_RECONCILIATION', ?, ?)
      ON CONFLICT(provider, provider_event_id) DO UPDATE SET
        status='NEEDS_RECONCILIATION', resolution_note=excluded.resolution_note`)
      .bind(String(eventId), reference, amountCents, Date.now(),
        'Verified Paystack charge has a missing or mismatched saved split; fulfillment remains quarantined.').run();
    if (sourceName === 'OPERATOR_RECOVERY') await writeOperatorAudit(env, {
      transactionId, order, reviewer, evidenceReference,
      previousState: persisted.payment_status, resolvedState: 'PAYMENT_VERIFIED_SPLIT_MISMATCH_QUARANTINED'
    });
    return { ok: true, paymentRecorded: true, splitVerified: false, fulfillmentStarted: false,
      reconciliationRequired: true, reason: 'PAYSTACK_SPLIT_MISMATCH' };
  }
  if (persisted.payment_status === 'PAID' &&
      (persisted.payment_split_state !== 'VERIFIED' ||
       String(persisted.paystack_transaction_id || '') !== transactionId)) {
    return { ok: false, reason: 'EXISTING_PAYMENT_CONFLICT', fulfillmentStarted: false };
  }
  paid = await restaurantOrders.markPaymentVerified({
    reference, amountCents, eventId: String(eventId), providerTransactionId: transactionId,
    paidAt: Number(paymentData.paidAt) || Date.now(),
    actualRestaurantShareCents: evidence.actualRestaurantShareCents,
    actualCourierShareCents: evidence.actualCourierShareCents,
    actualIntegrationShareCents: evidence.actualIntegrationShareCents,
    actualPaystackShareCents: evidence.actualPaystackShareCents,
    paystackFeeCents: evidence.paystackFeeCents
  });
  if (!paid.updated && !paid.duplicate) {
    const latest = await restaurantOrders.getOrderByPaymentReference(reference);
    if (!latest || latest.payment_status !== 'PAID' || latest.payment_split_state !== 'VERIFIED' ||
        String(latest.paystack_transaction_id || '') !== transactionId) {
      return { ok: false, reason: paid.reason || 'PAYMENT_SETTLEMENT_CONFLICT', fulfillmentStarted: false };
    }
    paid = { ...paid, duplicate: true, order: latest };
  }
  // Re-read the committed row. The service's update result is intentionally
  // minimal and must never be treated as proof of persisted split/transaction data.
  const settledOrder = await restaurantOrders.getOrderByPaymentReference(reference);
  if (!settledOrder || settledOrder.payment_status !== 'PAID' || settledOrder.status !== 'PAID' ||
      settledOrder.payment_split_state !== 'VERIFIED' ||
      String(settledOrder.paystack_transaction_id || '') !== transactionId) {
    return { ok: false, reason: 'PAYMENT_NOT_DURABLY_VERIFIED', fulfillmentStarted: false };
  }
  // A verified paid order is a confirmed personal event. Save it to the
  // customer's encrypted, owner-isolated memory store. Memory failure never
  // delays payment settlement or courier fulfilment.
  try {
    const owner = String(settledOrder.customer_phone || '').replace(/[^0-9]/g, '');
    const vaultNamespace = env?.USER_PASSPORT_DO;
    if (!/^\d{8,15}$/.test(owner) || !vaultNamespace) throw new Error('PERSONAL_VAULT_NOT_AVAILABLE');
    const vaultId = vaultNamespace.idFromName('whatsapp:' + owner);
    const vaultResponse = await vaultNamespace.get(vaultId).fetch('https://user-passport-do/vault/status', { method: 'GET' });
    if (!vaultResponse.ok) throw new Error('PERSONAL_VAULT_STATUS_UNAVAILABLE');
    const vaultStatus = await vaultResponse.json();
    if (vaultStatus?.enabled !== true) throw new Error('PERSONAL_MEMORY_DISABLED');
    const savePurchase = vaultStatus.categories?.purchases_and_orders === true;
    const saveEconomic = vaultStatus.categories?.economic_activity === true;
    if (savePurchase || saveEconomic) {
      const memoryStore = createPersonalMemoryStore({ db: env.DB, encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY });
      const merchant = String(settledOrder.restaurant_name || 'a restaurant').slice(0, 160);
      const item = String(settledOrder.item_name || 'food order').slice(0, 300);
      if (savePurchase) {
        const remembered = await memoryStore.remember(owner, {
          category: 'PURCHASE',
          statement: 'Paid order at ' + merchant + ': ' + item + '. Total ZAR ' + (amountCents / 100).toFixed(2) + '.',
          sourceType: 'CONNECTED_SERVICE', sourceRef: String(settledOrder.order_id), status: 'SYSTEM_VERIFIED'
        });
        if (!remembered.ok) console.warn('[personal-memory] verified food purchase was not saved:', remembered.code);
      }
      if (saveEconomic) {
        const economicTrack = createEconomicTrackRecord({ memoryStore });
        const economicRecord = await economicTrack.recordFromTrustedProvider(owner, {
          eventType: 'OTHER_PURCHASE', amountMinor: amountCents, currency: 'ZAR',
          occurredAt: Number(paymentData.paidAt) || Date.now(), counterparty: merchant
        }, { sourceRef: 'food-order:' + String(settledOrder.order_id) });
        if (!economicRecord.ok) console.warn('[economic-track-record] verified food purchase was not saved:', economicRecord.code);
      }
    }  } catch (memoryError) {
    console.warn('[personal-memory] verified food purchase capture failed:', memoryError?.message || 'unknown');
  }
  const fulfillment = await fulfillOrder(settledOrder, reference);
  const booking = fulfillment?.booking || null;
  if (isRetryableCourierBookingFailure(booking)) {
    const reset = await restaurantOrders.releaseCourierBookingForSafeRetry(settledOrder.order_id);
    if (!reset) {
      const attempts = await restaurantOrders.getCourierBookingAttemptCount(settledOrder.order_id);
      if (attempts === 3) {
        await restaurantOrders.markCourierBookingRetryExhausted(settledOrder.order_id);
        await env.DB.prepare(`INSERT INTO payment_reconciliation_events
          (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at, resolution_note)
          VALUES ('PAYSTACK', ?, ?, ?, 'ZAR', 'NEEDS_RECONCILIATION', ?, ?)
          ON CONFLICT(provider, provider_event_id) DO UPDATE SET
            status='NEEDS_RECONCILIATION', resolution_note=excluded.resolution_note`)
          .bind(String(eventId), reference, amountCents, Date.now(),
            'Payment is verified but courier retry limit is exhausted; human reconciliation is required.').run();
        if (sourceName === 'OPERATOR_RECOVERY') await writeOperatorAudit(env, {
          transactionId, order: settledOrder, reviewer, evidenceReference,
          previousState: persisted.payment_status, resolvedState: 'PAYMENT_VERIFIED_COURIER_RETRY_EXHAUSTED'
        });
        return { ok: true, paymentRecorded: true, courierBooked: false,
          reconciliationRequired: true, courierError: 'COURIER_RETRY_LIMIT_REACHED' };
      }
      throw new Error('COURIER_SAFE_RETRY_STATE_RESET_FAILED');
    }
    if (sourceName === 'OPERATOR_RECOVERY') {
      await env.DB.prepare(`INSERT INTO payment_reconciliation_events
        (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at, resolution_note)
        VALUES ('PAYSTACK', ?, ?, ?, 'ZAR', 'NEEDS_RECONCILIATION', ?, ?)
        ON CONFLICT(provider, provider_event_id) DO UPDATE SET
          status='NEEDS_RECONCILIATION', resolution_note=excluded.resolution_note`)
        .bind(String(eventId), reference, amountCents, Date.now(),
          'Payment verified; courier provider explicitly confirmed no booking was created; safe retry is available.').run();
      await writeOperatorAudit(env, { transactionId, order: settledOrder, reviewer, evidenceReference,
        previousState: persisted.payment_status, resolvedState: 'PAYMENT_VERIFIED_COURIER_SAFE_RETRY' });
    }
    return { ok: true, paymentRecorded: true, courierBooked: false,
      retryRequired: true, courierError: booking.errorCode };
  }
  // Re-read after the courier claim/provider call so a concurrent webhook or
  // operator sees the winning booking state rather than a stale pre-claim row.
  const latestOrder = await restaurantOrders.getOrderByPaymentReference(reference);
  const finalOrder = latestOrder || settledOrder;
  const courierBooked = !!(booking?.success || finalOrder.courier_booking_id);
  const reconciliationRequired = !courierBooked &&
    ['UNCERTAIN', 'REJECTED', 'RETRY_EXHAUSTED'].includes(String(finalOrder.courier_booking_state || '').toUpperCase());
  if (sourceName === 'OPERATOR_RECOVERY') {
    const state = courierBooked ? 'PAYMENT_VERIFIED_COURIER_BOOKED' :
      finalOrder.courier_booking_state === 'REJECTED' ? 'PAYMENT_VERIFIED_COURIER_REJECTED' :
      finalOrder.courier_booking_state === 'RETRY_EXHAUSTED' ? 'PAYMENT_VERIFIED_COURIER_RETRY_EXHAUSTED' :
      reconciliationRequired ? 'PAYMENT_VERIFIED_COURIER_QUARANTINED' : 'PAYMENT_VERIFIED_FULFILLMENT_PENDING';
    await env.DB.prepare(`INSERT INTO payment_reconciliation_events
      (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at, resolution_note)
      VALUES ('PAYSTACK', ?, ?, ?, 'ZAR', ?, ?, ?)
      ON CONFLICT(provider, provider_event_id) DO UPDATE SET
        status=excluded.status, resolution_note=excluded.resolution_note`)
      .bind(String(eventId), reference, amountCents,
        courierBooked ? 'RECONCILED' : 'NEEDS_RECONCILIATION', Date.now(),
        `Operator ${String(reviewer).slice(0,120)}; evidence ${String(evidenceReference).slice(0,500)}; transaction ${transactionId}; ${state}.`).run();
    await writeOperatorAudit(env, { transactionId, order: finalOrder, reviewer, evidenceReference,
      previousState: persisted.payment_status, resolvedState: state });
  }
  return { ok: true, paymentRecorded: true, splitVerified: true,
    fulfillmentStarted: !!(booking?.success || booking?.errorCode),
    courierBooked, courierError: booking?.errorCode || null, reconciliationRequired };
}

async function writeOperatorAudit(env, { transactionId, order, reviewer, evidenceReference, previousState, resolvedState }) {
  await env.DB.prepare(`INSERT OR IGNORE INTO operations_reconciliation_audit
    (reconciliation_id, subject_type, subject_id, previous_state, resolved_state, reviewer, evidence_reference, created_at)
    VALUES (?, 'FOOD_ORDER', ?, ?, ?, ?, ?, ?)`)
    .bind(`food-paystack-${transactionId}-${String(resolvedState).slice(0,80)}`, String(order.order_id),
      String(previousState || 'PENDING'), String(resolvedState),
      String(reviewer), String(evidenceReference), Date.now()).run();
}
