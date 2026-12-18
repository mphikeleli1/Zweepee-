const MAX_ACTION_KEY = 180;

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function claimWhatsAppInboundAction(db, provider, messageId, actionKey, actionType, requestFingerprint, eventClaimToken) {
  if (!db?.prepare) throw new Error('WHATSAPP_ACTION_LEDGER_UNAVAILABLE');
  const source = String(provider || '');
  const eventId = String(messageId || '');
  const key = String(actionKey || '');
  if (!['GREEN_API', 'META_WEBHOOK'].includes(source) || !eventId || !key || key.length > MAX_ACTION_KEY || typeof eventClaimToken !== 'string' || !eventClaimToken) {
    throw new Error('INVALID_WHATSAPP_ACTION_IDENTITY');
  }
  const requestHash = await sha256Hex(requestFingerprint);
  const now = Date.now();
  const token = crypto.randomUUID();
  // The parent event must still be PROCESSING at the exact moment the action
  // claim is inserted. This closes the race with inbound-event completion.
  const inserted = await db.prepare(`INSERT OR IGNORE INTO whatsapp_inbound_actions
    (provider,message_id,action_key,action_type,request_hash,status,processing_token,created_at,updated_at)
    SELECT ?,?,?,?,?, 'PROCESSING',?,?,?
    WHERE EXISTS (
      SELECT 1 FROM whatsapp_inbound_events
      WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?
    )`)
    .bind(source,eventId,key,String(actionType || 'UNKNOWN').slice(0,80),requestHash,token,now,now,source,eventId,eventClaimToken).run();
  if (Number(inserted?.meta?.changes || 0) === 1) return { claimed: true, token, requestHash };

  const row = await db.prepare(`SELECT action_type,request_hash,status,provider_reference,error_code,updated_at
    FROM whatsapp_inbound_actions WHERE provider=? AND message_id=? AND action_key=? LIMIT 1`)
    .bind(source,eventId,key).first();
  if (!row) throw new Error('WHATSAPP_INBOUND_EVENT_NOT_PROCESSING');
  if (row.request_hash !== requestHash || row.action_type !== String(actionType || 'UNKNOWN').slice(0,80)) {
    throw new Error('WHATSAPP_ACTION_IDENTITY_CONFLICT');
  }
  if (row.status === 'COMPLETED') return { claimed: false, completed: true, providerReference: row.provider_reference || null };
  if (row.status === 'REJECTED') throw new Error('WHATSAPP_ACTION_PREVIOUSLY_REJECTED');
  if (row.status === 'PROCESSING' && Number(row.updated_at) < now - 5 * 60 * 1000) {
    await db.prepare(`UPDATE whatsapp_inbound_actions SET status='UNCERTAIN',processing_token=NULL,
      error_code=COALESCE(error_code,'ACTION_LEASE_EXPIRED'),updated_at=?
      WHERE provider=? AND message_id=? AND action_key=? AND status='PROCESSING' AND updated_at=?`)
      .bind(now,source,eventId,key,row.updated_at).run();
  }
  throw new Error(row.status === 'UNCERTAIN' || row.status === 'PROCESSING'
    ? 'WHATSAPP_ACTION_REQUIRES_RECONCILIATION' : 'WHATSAPP_ACTION_NOT_REPLAYABLE');
}

export async function completeWhatsAppInboundAction(db, provider, messageId, actionKey, token, providerReference = null) {
  const now = Date.now();
  const result = await db.prepare(`UPDATE whatsapp_inbound_actions SET status='COMPLETED',
    processing_token=NULL,provider_reference=?,error_code=NULL,completed_at=?,updated_at=?
    WHERE provider=? AND message_id=? AND action_key=? AND status='PROCESSING' AND processing_token=?`)
    .bind(providerReference ? String(providerReference).slice(0,256) : null,now,now,provider,messageId,actionKey,token).run();
  if (Number(result?.meta?.changes || 0) !== 1) throw new Error('WHATSAPP_ACTION_COMPLETION_NOT_RECORDED');
}

export async function markWhatsAppInboundActionUncertain(db, provider, messageId, actionKey, token, error) {
  await db.prepare(`UPDATE whatsapp_inbound_actions SET status='UNCERTAIN',processing_token=NULL,
    error_code=?,updated_at=? WHERE provider=? AND message_id=? AND action_key=?
    AND status='PROCESSING' AND processing_token=?`)
    .bind(String(error || 'PROVIDER_OUTCOME_UNKNOWN').slice(0,180),Date.now(),provider,messageId,actionKey,token).run();
}

export function createInboundActionTrackedTransport(adapter, db, provider, messageId, eventClaimToken) {
  if (typeof eventClaimToken !== 'string' || !eventClaimToken) throw new TypeError('Worker inbound event claim token is required for action tracking');
  let sequence = 0;
  return new Proxy(adapter, {
    get(target, property) {
      if (property === 'sendMessage') return async (recipient, payload) => {
        sequence += 1;
        const body = payload && typeof payload === 'object' ? payload : { text: String(payload || '') };
        const fingerprint = JSON.stringify({ recipient: String(recipient || ''), payload: body });
        const actionKey = `whatsapp-send-${String(sequence).padStart(4,'0')}-${await sha256Hex(fingerprint).then(hash => hash.slice(0,20))}`;
        const claim = await claimWhatsAppInboundAction(db,provider,messageId,actionKey,'WHATSAPP_SEND',fingerprint,eventClaimToken);
        if (!claim.claimed) return { success: true, duplicate: true, messageId: claim.providerReference };
        try {
          const result = await target.sendMessage.call(target,recipient,payload);
          await completeWhatsAppInboundAction(db,provider,messageId,actionKey,claim.token,result?.messageId || result?.idMessage || null);
          return result;
        } catch (error) {
          try { await markWhatsAppInboundActionUncertain(db,provider,messageId,actionKey,claim.token,error?.message); } catch (_) {}
          throw error;
        }
      };
      const value = Reflect.get(target,property,target);
      return typeof value === 'function' ? value.bind(target) : value;
    }
  });
}

// Whole-event replay is safe only when no outbound side-effect claim exists.
// Unknown/malformed counts fail closed.
export function isInboundEventReplaySafe(actionCount) {
  return Number.isSafeInteger(actionCount) && actionCount === 0;
}
