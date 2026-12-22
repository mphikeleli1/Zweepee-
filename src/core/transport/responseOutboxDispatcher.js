import { enforceUserFacingLanguage } from '../communication/userFacingLanguagePolicy.js';
/**
 * Delivery-only dispatcher for already-persisted Core response outbox entries.
 * It cannot execute tasks or actions. Any ambiguous provider send is terminal
 * UNCERTAIN and is never automatically retried.
 */
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

export function createResponseOutboxDispatcher({
  responseOutbox, sendMessage, assertWriteOwnership = null
} = {}) {
  if (!responseOutbox || typeof responseOutbox.listPending !== 'function' ||
      typeof responseOutbox.claim !== 'function' ||
      typeof responseOutbox.markSent !== 'function' ||
      typeof responseOutbox.release !== 'function' ||
      typeof responseOutbox.markUncertain !== 'function' ||
      typeof sendMessage !== 'function' ||
      (assertWriteOwnership !== null && typeof assertWriteOwnership !== 'function')) {
    throw new TypeError('Response outbox dispatcher dependencies are required');
  }

  return Object.freeze({
    async deliverPending(actorId, { limit = 10, now = Date.now() } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim() ||
          !Number.isSafeInteger(limit) || limit < 1 || limit > 25 ||
          !Number.isSafeInteger(now) || now < 0) return fail('INVALID_RESPONSE_DISPATCH_REQUEST');
      let listed;
      try { listed = await responseOutbox.listPending(actorId, limit); }
      catch (_) { return fail('RESPONSE_OUTBOX_LIST_FAILED', { retrySafe: true }); }
      if (!listed?.ok || !Array.isArray(listed.items)) return fail(listed?.code || 'RESPONSE_OUTBOX_LIST_FAILED');
      const outcomes = [];
      for (const item of listed.items) {
        if (!item || typeof item.outbox_id !== 'string') {
          outcomes.push({ ok: false, code: 'RESPONSE_OUTBOX_ITEM_INVALID' });
          continue;
        }
        try { await assertWriteOwnership?.(); }
        catch (_) {
          outcomes.push({ ok: false, outboxId: item.outbox_id, code: 'SENDER_OWNERSHIP_LOST', retrySafe: true });
          break;
        }
        let claimed;
        try { claimed = await responseOutbox.claim(item.outbox_id, now); }
        catch (_) { outcomes.push({ ok: false, outboxId: item.outbox_id, code: 'RESPONSE_OUTBOX_CLAIM_FAILED', retrySafe: true }); continue; }
        if (!claimed?.ok || !claimed.entry || typeof claimed.token !== 'string') {
          outcomes.push({ ok: false, outboxId: item.outbox_id, code: claimed?.code || 'RESPONSE_OUTBOX_CLAIM_FAILED' });
          continue;
        }
        try { await assertWriteOwnership?.(); }
        catch (_) {
          try { await responseOutbox.release(item.outbox_id, claimed.token, now); } catch (_) {}
          outcomes.push({ ok: false, outboxId: item.outbox_id, code: 'SENDER_OWNERSHIP_LOST', retrySafe: true });
          break;
        }
        let receipt;
        try {
          receipt = await sendMessage(claimed.entry.recipient, { text: enforceUserFacingLanguage(claimed.entry.response_text) });
          if (receipt?.success !== true) throw new Error('PROVIDER_SEND_NOT_CONFIRMED');
        } catch (_) {
          try { await responseOutbox.markUncertain(item.outbox_id, claimed.token, now); } catch (_) {}
          outcomes.push({ ok: false, outboxId: item.outbox_id, code: 'RESPONSE_DELIVERY_UNCERTAIN' });
          continue;
        }
        try {
          await assertWriteOwnership?.();
          const marked = await responseOutbox.markSent(
            item.outbox_id, claimed.token,
            typeof receipt.messageId === 'string' ? receipt.messageId : null, now
          );
          outcomes.push(marked?.ok
            ? { ok: true, outboxId: item.outbox_id, status: 'SENT' }
            : { ok: false, outboxId: item.outbox_id, code: 'RESPONSE_DELIVERY_UNCERTAIN' });
        } catch (_) {
          // Provider may already have accepted the message. Never send it again.
          outcomes.push({ ok: false, outboxId: item.outbox_id, code: 'RESPONSE_DELIVERY_UNCERTAIN' });
        }
      }
      return { ok: outcomes.every((item) => item.ok), outcomes };
    }
  });
}
