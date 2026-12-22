/**
 * One-shot, order-bound WhatsApp approval for universal merchant orders.
 * Approval changes only the Core order state; it never charges, submits or books.
 */
import { consumeApproval } from '../policy/approvalManager.js';

const PREFIX = 'core:v1:merchant-approve:';
const ACTION = 'merchant.order.approve';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

function approvalIdFrom(envelope) {
  const value = envelope?.content?.buttonId;
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return null;
  const id = value.slice(PREFIX.length);
  return /^[A-Za-z0-9_-]{16,128}$/.test(id) ? id : null;
}

function authenticatedContext(envelope, actorId) {
  return envelope?.content?.type === 'BUTTON' &&
    ['GREEN_API', 'META_WEBHOOK'].includes(envelope.provider) &&
    typeof envelope.eventId === 'string' && !!envelope.eventId &&
    typeof actorId === 'string' && envelope.actorId === actorId &&
    /^\d{7,15}$/.test(envelope.authenticatedRecipientPhone || '');
}

export function createUniversalMerchantOrderApprovalAdapter({
  approvalStore, orderStore, assertWriteOwnership = null
} = {}) {
  if (!approvalStore || typeof approvalStore.get !== 'function' ||
      typeof approvalStore.compareAndSwap !== 'function' ||
      !orderStore || typeof orderStore.getOwnedOrder !== 'function' ||
      typeof orderStore.transition !== 'function') {
    throw new TypeError('Universal merchant approval dependencies are required');
  }

  async function handle({ envelope, actorId, now = Date.now() } = {}) {
    if (!authenticatedContext(envelope, actorId)) return fail('AUTHENTICATED_MERCHANT_APPROVAL_BUTTON_REQUIRED');
    if (typeof actorId !== 'string' || !actorId.trim()) return fail('MERCHANT_APPROVAL_ACTOR_REQUIRED');
    const approvalId = approvalIdFrom(envelope);
    if (!approvalId) return fail('MERCHANT_APPROVAL_BUTTON_REFERENCE_INVALID');
    if (assertWriteOwnership) {
      try { await assertWriteOwnership(); }
      catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true }); }
    }

    let approval;
    try { approval = await approvalStore.get(actorId, approvalId); }
    catch (_) { return fail('MERCHANT_APPROVAL_LOOKUP_FAILED', { retrySafe: true }); }
    if (!approval || approval.actorId !== actorId || approval.approvalId !== approvalId ||
        approval.actionId !== ACTION) return fail('MERCHANT_APPROVAL_NOT_FOUND');

    const found = await orderStore.getOwnedOrder(actorId, approval.targetRef);
    if (!found.ok) return found;
    const order = found.order;
    if (order.actor_id !== actorId || order.order_id !== approval.targetRef ||
        order.task_id !== approval.taskId || order.payload_hash !== approval.payloadHash ||
        order.approval_id !== approvalId || order.approval_payload_hash !== approval.payloadHash ||
        approval.previewHash !== approval.payloadHash || approval.stateVersion !== 1) {
      return fail('MERCHANT_APPROVAL_ORDER_BINDING_MISMATCH');
    }
    if (order.lifecycle_status === 'APPROVED') {
      return { ok: true, outcome: 'MERCHANT_ORDER_ALREADY_APPROVED', orderId: order.order_id };
    }
    if (order.lifecycle_status !== 'AWAITING_APPROVAL') {
      return fail('MERCHANT_ORDER_NOT_AWAITING_APPROVAL');
    }

    const binding = {
      actorId, approvalId, taskId: order.task_id, actionId: ACTION,
      targetRef: order.order_id, payloadHash: order.payload_hash,
      previewHash: order.payload_hash, stateVersion: 1
    };
    if (approval.status === 'PENDING') {
      const consumed = await consumeApproval(approvalStore, binding, now);
      if (!consumed.ok) return consumed;
      approval = consumed.approval;
    } else if (approval.status !== 'CONSUMED' || !Number.isSafeInteger(approval.consumedAt)) {
      return fail('MERCHANT_APPROVAL_NOT_PENDING_OR_RECOVERABLE');
    }

    if (assertWriteOwnership) {
      try { await assertWriteOwnership(); }
      catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true }); }
    }
    const saved = await orderStore.transition({
      actorId, orderId: order.order_id, expectedVersion: order.version,
      fromStatus: 'AWAITING_APPROVAL', toStatus: 'APPROVED'
    }, now);
    if (!saved.ok) {
      const latest = await orderStore.getOwnedOrder(actorId, order.order_id);
      if (latest.ok && latest.order.lifecycle_status === 'APPROVED') {
        return { ok: true, outcome: 'MERCHANT_ORDER_APPROVAL_RECOVERED', orderId: order.order_id };
      }
      return { ...saved, retrySafe: true };
    }
    return {
      ok: true, outcome: 'MERCHANT_ORDER_APPROVED',
      orderId: order.order_id, customerTotalCents: order.customer_total_cents,
      currency: order.currency, paymentStatus: order.payment_status,
      merchantSubmissionStatus: order.merchant_status,
      courierBookingStatus: order.delivery_status
    };
  }

  return Object.freeze({ handle, reconcile: handle });
}
