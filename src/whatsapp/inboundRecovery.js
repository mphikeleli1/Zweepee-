import { isInboundEventReplaySafe } from './inboundActionLedger.js';
import { decryptInboundPayload } from './inboundPayloadCrypto.js';

const RESEND_MESSAGE = "I didn't finish your last message. Please send it again.";

export function wrapInboundExecutionService(service, beforeExecute) {
  if (!service || typeof service.approveAndExecute !== 'function' || typeof beforeExecute !== 'function') return service;
  const original = service.approveAndExecute.bind(service);
  service.approveAndExecute = async (...args) => {
    await beforeExecute();
    return await original(...args);
  };
  return service;
}

export async function reconcileStaleWhatsAppInboundEvents(db, {
  replay, notify, acquireSenderLock, releaseSenderLock, encryptionSecret,
  now = Date.now(), staleAfterMs = 5 * 60 * 1000, maxAttempts = 3
} = {}) {
  if (!db?.prepare) throw new Error('D1_UNAVAILABLE');
  if (typeof replay !== 'function' || typeof notify !== 'function') throw new Error('INBOUND_RECOVERY_HANDLERS_REQUIRED');
  if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) throw new Error('INBOUND_DATA_ENCRYPTION_KEY_REQUIRED');
  const staleBefore = now - staleAfterMs;
  const stale = await db.prepare(`SELECT provider,message_id,status,updated_at,payload_json
    FROM whatsapp_inbound_events
    WHERE status IN ('PROCESSING','UNCERTAIN','RETRYABLE') AND updated_at<? AND recovery_notified_at IS NULL
    ORDER BY updated_at ASC LIMIT 50`).bind(staleBefore).all();
  let replayed = 0;
  let notified = 0;
  let skipped = 0;
  // A batch may contain many quarantined messages from one sender. Send at most
  // one resend notice per sender per reconciliation pass; mark the remaining
  // events as notified too, so the next pass cannot create another notice storm.
  const resendNoticeAttemptedFor = new Set();

  for (const candidate of stale.results || []) {
    let candidatePayload = null;
    try { candidatePayload = await decryptInboundPayload(candidate.payload_json, encryptionSecret); } catch (_) {}
    let senderLock = null;
    if (candidatePayload?.sender && typeof acquireSenderLock === 'function') {
      try {
        senderLock = await acquireSenderLock({ provider: candidate.provider, sender: candidatePayload.sender });
      } catch (lockError) {
        console.error('[whatsapp-inbound-recovery] sender lock acquisition failed:', lockError?.message || 'unknown');
      }
      // Never take over a stale event while the original sender request is still alive.
      if (!senderLock) { skipped++; continue; }
    }

    try {
      if (senderLock?.lost) { skipped++; continue; }
      const token = crypto.randomUUID();
      const claimed = await db.prepare(`UPDATE whatsapp_inbound_events
        SET status='PROCESSING',processing_token=?,updated_at=?,recovery_attempts=recovery_attempts+1
        WHERE provider=? AND message_id=? AND status IN ('PROCESSING','UNCERTAIN','RETRYABLE')
          AND updated_at=? AND recovery_notified_at IS NULL`).bind(
            token, now, candidate.provider, candidate.message_id, candidate.updated_at).run();
      if (Number(claimed?.meta?.changes || 0) !== 1) continue;

      const event = await db.prepare(`SELECT provider,message_id,processing_token,processing_phase,
          recovery_attempts,payload_json FROM whatsapp_inbound_events
        WHERE provider=? AND message_id=? AND processing_token=? LIMIT 1`)
        .bind(candidate.provider, candidate.message_id, token).first();
      let payload = null;
      try { payload = await decryptInboundPayload(event?.payload_json, encryptionSecret); } catch (_) {}

      let actionCount = null;
      try {
        const count = await db.prepare(`SELECT COUNT(*) AS count FROM whatsapp_inbound_actions
          WHERE provider=? AND message_id=?`).bind(candidate.provider, candidate.message_id).first();
        actionCount = Number(count?.count);
      } catch (_) { actionCount = null; }

      const replaySafe = event?.processing_phase === 'SAFE_PREPARATION' &&
        Number(event?.recovery_attempts || 0) <= maxAttempts &&
        isInboundEventReplaySafe(actionCount) &&
        payload?.replayableText === true &&
        typeof payload?.sender === 'string' && payload.sender.trim() &&
        typeof payload?.messageText === 'string' && payload.messageText.trim() &&
        !payload?.buttonPayload && !payload?.location;

      if (replaySafe) {
        try {
          await replay({ provider: candidate.provider, messageId: candidate.message_id, token, payload, senderLock });
          const finalState = await db.prepare(`SELECT status FROM whatsapp_inbound_events
            WHERE provider=? AND message_id=? LIMIT 1`).bind(candidate.provider, candidate.message_id).first();
          if (finalState?.status === 'COMPLETED') {
            replayed++;
            continue;
          }
          await db.prepare(`UPDATE whatsapp_inbound_events SET status='UNCERTAIN',processing_token=NULL,
            updated_at=?,last_error='RECOVERY_REPLAY_DID_NOT_COMPLETE'
            WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
            .bind(Date.now(), candidate.provider, candidate.message_id, token).run();
          skipped++;
          continue;
        } catch (replayError) {
          await db.prepare(`UPDATE whatsapp_inbound_events SET status='UNCERTAIN',processing_token=NULL,
            updated_at=?,last_error=? WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
            .bind(Date.now(), String(replayError?.message || 'RECOVERY_REPLAY_FAILED').slice(0,180),
              candidate.provider, candidate.message_id, token).run();
          skipped++;
          continue;
        }
      }

      let noticeSent = false;
      const senderNoticeKey = payload?.sender ? `${candidate.provider}:${payload.sender}` : null;
      const noticeSuppressed = Boolean(senderNoticeKey && resendNoticeAttemptedFor.has(senderNoticeKey));
      try {
        if (senderNoticeKey && !noticeSuppressed && ['GREEN_API','META_WEBHOOK'].includes(candidate.provider)) {
          // Claim the sender's one notice attempt before calling the provider;
          // even an uncertain send outcome must not fan out across duplicate events.
          resendNoticeAttemptedFor.add(senderNoticeKey);
          noticeSent = await notify({
            provider: candidate.provider, messageId: candidate.message_id,
            sender: payload.sender, token, text: RESEND_MESSAGE, senderLock
          }) === true;
        }
      } catch (noticeError) {
        console.error('[whatsapp-inbound-recovery] notice failed:', noticeError?.message || 'unknown');
      }
      const quarantineReason = event?.processing_phase !== 'SAFE_PREPARATION'
        ? 'SESSION_OR_EXTERNAL_SIDE_EFFECT'
        : Number(event?.recovery_attempts || 0) > maxAttempts
          ? 'REPLAY_ATTEMPT_LIMIT'
          : !isInboundEventReplaySafe(actionCount)
            ? 'ACTION_LEDGER_NOT_EMPTY_OR_UNAVAILABLE'
            : 'PAYLOAD_NOT_REPLAYABLE';
      console.error('[whatsapp-inbound-recovery] quarantined inbound event', JSON.stringify({
        provider: candidate.provider, reason: quarantineReason,
        attempts: Number(event?.recovery_attempts || 0), noticeSent
      }));
      if (!payload?.sender) console.error('[whatsapp-inbound-recovery] quarantined event without a replyable sender');
      await db.prepare(`UPDATE whatsapp_inbound_events SET status='UNCERTAIN',processing_token=NULL,
        updated_at=?,recovery_notified_at=?,last_error=?
        WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
        .bind(Date.now(), Date.now(),
          noticeSent ? 'REPLAY_UNSAFE_USER_ASKED_TO_RESEND' : (!payload?.sender ? 'RECOVERY_PAYLOAD_UNAVAILABLE' : (noticeSuppressed ? 'RECOVERY_NOTICE_SUPPRESSED_BATCH_DUPLICATE' : 'RECOVERY_NOTICE_OUTCOME_UNKNOWN')),
          candidate.provider, candidate.message_id, token).run();
      if (noticeSent) notified++;
      else skipped++;
    } finally {
      if (senderLock && typeof releaseSenderLock === 'function') {
        try { await releaseSenderLock(senderLock); }
        catch (releaseError) { console.error('[whatsapp-inbound-recovery] sender lock release failed:', releaseError?.message || 'unknown'); }
      }
    }
  }
  return { examined: (stale.results || []).length, replayed, notified, skipped };
}

export { RESEND_MESSAGE as WHATSAPP_INBOUND_RESEND_MESSAGE };
