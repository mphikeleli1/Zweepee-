import { createD1WhatsAppActorLinkStore } from '../identity/d1WhatsAppActorLinkStore.js';
import { createResponseOutboxDispatcher } from './responseOutboxDispatcher.js';
import { createCoreV2Runtime } from '../runtime.js';
import { WhatsAppTransportAdapter } from '../../whatsapp/transport.js';

const fail = (code, extra = {}) => ({ ok:false, code, ...extra });

async function acquireRecipientLock(namespace, address) {
  if (!namespace || typeof address !== 'string') return null;
  const phone = address.replace(/[^0-9]/g, '');
  if (!/^\d{7,15}$/.test(phone)) return null;
  const stub = namespace.get(namespace.idFromName('whatsapp:' + phone));
  const token = crypto.randomUUID();
  const response = await stub.fetch('https://user-passport-do/inbound-lock/acquire', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token})
  });
  if (!response.ok) return null;
  let grant;
  try { grant = await response.json(); } catch (_) { grant = null; }
  if (!Number.isSafeInteger(grant?.fence) || grant.fence < 1) {
    await stub.fetch('https://user-passport-do/inbound-lock/release', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token})
    });
    return null;
  }
  const lock = {stub,token,fence:grant.fence,lost:false};
  lock.heartbeat = setInterval(async () => {
    try {
      const renewed = await stub.fetch('https://user-passport-do/inbound-lock/renew', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token})
      });
      if (!renewed.ok) { lock.lost=true; return; }
      const current = await renewed.json();
      if (current?.fence !== lock.fence) lock.lost=true;
    } catch (_) { lock.lost=true; }
  }, 30 * 1000);
  return lock;
}

async function assertRecipientLock(lock) {
  if (!lock || lock.lost) throw new Error('RECIPIENT_SENDER_LOCK_LOST');
  const response = await lock.stub.fetch('https://user-passport-do/inbound-lock/verify', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token:lock.token})
  });
  if (!response.ok) { lock.lost=true; throw new Error('RECIPIENT_SENDER_LOCK_INVALID'); }
  let current;
  try { current=await response.json(); } catch (_) { current=null; }
  if (current?.fence !== lock.fence) {
    lock.lost=true;
    throw new Error('RECIPIENT_SENDER_LOCK_FENCE_MISMATCH');
  }
}

async function releaseRecipientLock(lock) {
  if (!lock) return;
  if (lock.heartbeat) clearInterval(lock.heartbeat);
  try {
    const response = await lock.stub.fetch('https://user-passport-do/inbound-lock/release', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token:lock.token})
    });
    if (!response.ok && response.status !== 409) throw new Error('RECIPIENT_SENDER_LOCK_RELEASE_FAILED');
  } catch (_) {}
}

/**
 * Scheduled delivery for already-queued Core responses. Each recipient is
 * resolved from a fresh verified actor link and protected by that recipient's
 * own WhatsApp Durable Object lease. No task execution occurs here.
 */
export async function dispatchCoreResponseOutbox({env, now=Date.now(), limit=100} = {}) {
  if (!env?.CORE_DB?.prepare || !env?.DB?.prepare || !env?.USER_PASSPORT_DO ||
      env?.CORE_DB_ISOLATION_CONFIRMED !== 'true' || !env?.AI || typeof env.AI.run !== 'function' ||
      env?.CORE_V2_WHATSAPP_ENABLED !== 'true' || env?.APP_ENV === 'preview' ||
      env?.DISABLE_EXTERNAL_SIDE_EFFECTS === 'true' ||
      !Number.isSafeInteger(now) || now < 0 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
    return fail('CORE_RESPONSE_OUTBOX_DISPATCH_NOT_CONFIGURED');
  }

  const runtime = createCoreV2Runtime({env});
  const actorLinks = createD1WhatsAppActorLinkStore(env.DB);
  const actors = await env.CORE_DB.prepare(`
    SELECT actor_id, MIN(created_at) AS first_pending_at
    FROM core_v2_response_outbox
    WHERE status='PENDING'
    GROUP BY actor_id
    ORDER BY first_pending_at ASC
    LIMIT ?
  `).bind(limit).all();
  if (!Array.isArray(actors?.results)) return fail('CORE_RESPONSE_OUTBOX_ACTOR_QUERY_INVALID');

  let sent=0, skipped=0, uncertain=0, pending=0;
  for (const row of actors.results) {
    const actorId = row?.actor_id;
    if (typeof actorId !== 'string' || !actorId) { skipped++; continue; }
    let lock=null;
    try {
      const recipient = await actorLinks.resolveRecipient({actorId,now});
      if (!recipient?.ok || recipient.verified !== true || recipient.active !== true ||
          !['GREEN_API','META_WEBHOOK'].includes(recipient.provider) ||
          typeof recipient.address !== 'string') { skipped++; continue; }
      const phone = recipient.address.replace(/@c\.us$|@s\.whatsapp\.net$/,'');
      if (!/^\d{7,15}$/.test(phone)) { skipped++; continue; }

      const listed = await runtime.responseOutbox.listPending(actorId,25);
      if (!listed?.ok || !Array.isArray(listed.items) || !listed.items.length) continue;
      // Never deliver a stale outbox entry to a newly linked phone or a
      // different transport provider. Leave it pending for explicit review.
      const exactRecipient = listed.items.every(item =>
        item.provider === recipient.provider && item.recipient === phone);
      if (!exactRecipient) { skipped++; continue; }

      lock = await acquireRecipientLock(env.USER_PASSPORT_DO,recipient.address);
      if (!lock) { pending += listed.items.length; skipped++; continue; }
      await assertRecipientLock(lock);
      const dispatcher = createResponseOutboxDispatcher({
        responseOutbox:runtime.responseOutbox,
        assertWriteOwnership:() => assertRecipientLock(lock),
        sendMessage:(address,payload) => {
          if (address !== phone) throw new Error('OUTBOX_RECIPIENT_MISMATCH');
          return new WhatsAppTransportAdapter(recipient.provider,env).sendMessage(recipient.address,payload);
        }
      });
      const result = await dispatcher.deliverPending(actorId,{limit:25,now});
      for (const outcome of result?.outcomes || []) {
        if (outcome.status === 'SENT') sent++;
        else if (outcome.code === 'RESPONSE_DELIVERY_UNCERTAIN') uncertain++;
        else if (!outcome.ok) pending++;
      }
    } catch (_) {
      skipped++;
    } finally {
      await releaseRecipientLock(lock);
    }
  }
  return {ok:true,actors:actors.results.length,sent,skipped,uncertain,pending};
}
