import { planProfessionalWorkReminders } from './professionalReminderPolicy.js';
import { createD1WhatsAppActorLinkStore } from '../identity/d1WhatsAppActorLinkStore.js';

const DAY = 86400000;
const fail = (code) => ({ ok:false,code });
const parseRecord = (value) => {
  if (value && typeof value === 'object') return value;
  if (typeof value !== 'string') return null;
  try { const parsed = JSON.parse(value); return parsed && typeof parsed === 'object' ? parsed : null; }
  catch (_) { return null; }
};
const formatDue = (timestamp, timeZone) => {
  try {
    return new Intl.DateTimeFormat('en-ZA',{
      dateStyle:'medium',timeStyle:'short',timeZone
    }).format(new Date(timestamp));
  } catch (_) { return new Date(timestamp).toISOString(); }
};

async function acquireSenderLock(namespace, address) {
  if (!namespace || typeof address !== 'string') return null;
  const phone = address.replace(/[^0-9]/g,'');
  if (!/^[0-9]{7,15}$/.test(phone)) return null;
  const stub = namespace.get(namespace.idFromName('whatsapp:' + phone));
  const token = crypto.randomUUID();
  const response = await stub.fetch('https://user-passport-do/inbound-lock/acquire',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})
  });
  if (!response.ok) return null;
  let grant;
  try { grant = await response.json(); } catch (_) { grant = null; }
  if (!Number.isSafeInteger(grant?.fence) || grant.fence < 1) {
    await stub.fetch('https://user-passport-do/inbound-lock/release',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})
    });
    return null;
  }
  const lock = {stub,token,fence:grant.fence,lost:false};
  lock.heartbeat = setInterval(async()=>{
    try {
      const renewed = await stub.fetch('https://user-passport-do/inbound-lock/renew',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})
      });
      if (!renewed.ok) { lock.lost=true; return; }
      const current = await renewed.json();
      if (current?.fence !== lock.fence) lock.lost=true;
    } catch (_) { lock.lost=true; }
  },30000);
  return lock;
}

async function assertSenderLock(lock) {
  if (!lock || lock.lost) return false;
  const response = await lock.stub.fetch('https://user-passport-do/inbound-lock/verify',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:lock.token})
  });
  if (!response.ok) { lock.lost=true; return false; }
  let current;
  try { current=await response.json(); } catch (_) { current=null; }
  if (current?.fence !== lock.fence) lock.lost=true;
  return !lock.lost;
}

async function releaseSenderLock(lock) {
  if (!lock) return;
  if (lock.heartbeat) clearInterval(lock.heartbeat);
  try {
    await lock.stub.fetch('https://user-passport-do/inbound-lock/release',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:lock.token})
    });
  } catch (_) {}
}

export async function dispatchProfessionalReminders({
  coreDb,workerDb,env,now=Date.now(),sendMessage
}={}) {
  if (!coreDb?.prepare || !workerDb?.prepare || !env?.USER_PASSPORT_DO ||
      typeof sendMessage !== 'function' || !Number.isSafeInteger(now) || now < 0) {
    return fail('PROFESSIONAL_REMINDER_DISPATCH_NOT_CONFIGURED');
  }
  const actorLinks = createD1WhatsAppActorLinkStore(workerDb);
  const staleSending = await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
    SET status='UNCERTAIN',claim_token=NULL,claim_expires_at=NULL,failure_code='DISPATCH_INTERRUPTED_AFTER_SEND_STARTED',updated_at=?
    WHERE status='SENDING' AND side_effect_started_at IS NOT NULL AND side_effect_started_at<=?`)
    .bind(now,now-10*60*1000).run();
  await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
    SET status='PENDING',claim_token=NULL,claim_expires_at=NULL,failure_code='CLAIM_EXPIRED',updated_at=?
    WHERE status='CLAIMED' AND claim_expires_at IS NOT NULL AND claim_expires_at<=?`).bind(now,now).run();
  await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
    SET status='PENDING',updated_at=?
    WHERE status='SCHEDULED' AND scheduled_at<=?`).bind(now,now).run();

  const taskRows = await coreDb.prepare(`SELECT actor_id,task_id,record_json
    FROM core_v2_tasks
    WHERE capability_id='productivity.work_assistant' AND status='PREPARED'
    ORDER BY updated_at ASC LIMIT 1000`).all();
  if (!Array.isArray(taskRows?.results)) return fail('PROFESSIONAL_REMINDER_TASK_QUERY_INVALID');

  let planned=0,cancelled=0,sent=0,uncertain=0,skipped=0;
  for (const row of taskRows.results) {
    const task = parseRecord(row.record_json);
    const work = task?.preparedActionRef;
    const actorId = row.actor_id;
    const taskId = row.task_id;
    if (!actorId || !taskId || work?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
        work.actorId !== actorId || work.taskId !== taskId) continue;
    const plan = planProfessionalWorkReminders(work,{actorId,now:0});
    if (!plan.ok) { skipped++; continue; }
    if (!plan.enabled) {
      const result = await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
        SET status='CANCELLED',updated_at=?
        WHERE actor_id=? AND task_id=? AND status IN ('SCHEDULED','PENDING','CLAIMED')`)
        .bind(now,actorId,taskId).run();
      cancelled += Number(result?.meta?.changes || 0);
      continue;
    }
    const eligible = plan.plans.filter((item)=>
      item.dueAt >= now-7*DAY && item.scheduledAt >= now-7*DAY &&
      item.scheduledAt <= now+30*DAY);
    const keys = new Set();
    for (const item of eligible) {
      const dedupeKey = item.dedupeKey + '|' + item.consentedAt;
      keys.add(dedupeKey);
      const status = item.scheduledAt <= now ? 'PENDING' : 'SCHEDULED';
      await coreDb.prepare(`INSERT OR IGNORE INTO mrai_professional_reminder_outbox
        (dedupe_key,actor_id,task_id,item_id,reminder_kind,title,due_at,scheduled_at,
         lead_time_ms,time_zone,consented_at,status,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(dedupeKey,actorId,taskId,item.itemId,item.kind,String(item.title).slice(0,240),
          item.dueAt,item.scheduledAt,item.leadTimeMs,item.timeZone,item.consentedAt,
          status,now,now).run();
      planned++;
    }
    const existing = await coreDb.prepare(`SELECT dedupe_key FROM mrai_professional_reminder_outbox
      WHERE actor_id=? AND task_id=? AND status IN ('SCHEDULED','PENDING','CLAIMED')`)
      .bind(actorId,taskId).all();
    for (const old of existing?.results || []) {
      if (keys.has(old.dedupe_key)) continue;
      const result = await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
        SET status='CANCELLED',updated_at=?
        WHERE dedupe_key=? AND status IN ('SCHEDULED','PENDING','CLAIMED')`)
        .bind(now,old.dedupe_key).run();
      cancelled += Number(result?.meta?.changes || 0);
    }
  }

  const due = await coreDb.prepare(`SELECT dedupe_key,actor_id,task_id,item_id,reminder_kind,title,
      due_at,scheduled_at,time_zone,consented_at,status
    FROM mrai_professional_reminder_outbox
    WHERE status='PENDING' AND scheduled_at<=?
    ORDER BY scheduled_at ASC LIMIT 100`).bind(now).all();

  for (const item of due?.results || []) {
    const claimToken = crypto.randomUUID();
    const claimed = await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
      SET status='CLAIMED',claim_token=?,claim_expires_at=?,updated_at=?
      WHERE dedupe_key=? AND status='PENDING' AND scheduled_at<=?`)
      .bind(claimToken,now+5*60*1000,now,item.dedupe_key,now).run();
    if (Number(claimed?.meta?.changes || 0) !== 1) { skipped++; continue; }

    let lock=null;
    try {
      const current = await coreDb.prepare(`SELECT status,record_json FROM core_v2_tasks
        WHERE actor_id=? AND task_id=? LIMIT 1`).bind(item.actor_id,item.task_id).first();
      const currentTask = parseRecord(current?.record_json);
      const currentWork = currentTask?.preparedActionRef;
      if (current?.status !== 'PREPARED' || currentWork?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
          currentWork.actorId !== item.actor_id || !currentWork.reminderPreference?.enabled ||
          currentWork.reminderPreference.consentedAt !== item.consented_at) {
        await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
          SET status='CANCELLED',claim_token=NULL,claim_expires_at=NULL,updated_at=?
          WHERE dedupe_key=? AND claim_token=? AND status='CLAIMED'`)
          .bind(now,item.dedupe_key,claimToken).run();
        cancelled++; continue;
      }
      const currentPlan = planProfessionalWorkReminders(currentWork,{actorId:item.actor_id,now:0});
      if (!currentPlan.ok || !currentPlan.plans.some((candidate)=>
        candidate.dedupeKey + '|' + candidate.consentedAt === item.dedupe_key)) {
        await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
          SET status='CANCELLED',claim_token=NULL,claim_expires_at=NULL,updated_at=?
          WHERE dedupe_key=? AND claim_token=? AND status='CLAIMED'`)
          .bind(now,item.dedupe_key,claimToken).run();
        cancelled++; continue;
      }
      const recipient = await actorLinks.resolveRecipient({actorId:item.actor_id,now});
      if (!recipient?.ok || !recipient.address || !recipient.provider) {
        await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
          SET status='PENDING',claim_token=NULL,claim_expires_at=NULL,failure_code='WHATSAPP_RECIPIENT_NOT_RESOLVED',updated_at=?
          WHERE dedupe_key=? AND claim_token=? AND status='CLAIMED'`)
          .bind(now,item.dedupe_key,claimToken).run();
        skipped++; continue;
      }
      lock = await acquireSenderLock(env.USER_PASSPORT_DO,recipient.address);
      if (!lock || !(await assertSenderLock(lock))) {
        await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
          SET status='PENDING',claim_token=NULL,claim_expires_at=NULL,failure_code='SENDER_LOCK_UNAVAILABLE',updated_at=?
          WHERE dedupe_key=? AND claim_token=? AND status='CLAIMED'`)
          .bind(now,item.dedupe_key,claimToken).run();
        skipped++; continue;
      }
      const latest = await coreDb.prepare(`SELECT status,record_json FROM core_v2_tasks
        WHERE actor_id=? AND task_id=? LIMIT 1`).bind(item.actor_id,item.task_id).first();
      const latestTask = parseRecord(latest?.record_json);
      const latestWork = latestTask?.preparedActionRef;
      if (latest?.status !== 'PREPARED' || !latestWork?.reminderPreference?.enabled ||
          latestWork.reminderPreference.consentedAt !== item.consented_at ||
          !(await assertSenderLock(lock))) {
        await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
          SET status='CANCELLED',claim_token=NULL,claim_expires_at=NULL,updated_at=?
          WHERE dedupe_key=? AND claim_token=? AND status='CLAIMED'`)
          .bind(now,item.dedupe_key,claimToken).run();
        cancelled++; continue;
      }
      const started = await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
        SET status='SENDING',side_effect_started_at=?,provider=?,updated_at=?
        WHERE dedupe_key=? AND claim_token=? AND status='CLAIMED'`)
        .bind(now,recipient.provider,now,item.dedupe_key,claimToken).run();
      if (Number(started?.meta?.changes || 0) !== 1) { skipped++; continue; }
      const dueLabel = formatDue(item.due_at,item.time_zone);
      const message = `mrAI reminder: ${item.title}\nDue: ${dueLabel}\nThis reminder was enabled by you. Reply here if the work or date has changed.`;
      const receipt = await sendMessage(recipient.provider,recipient.address,{text:message});
      if (receipt?.success === true) {
        await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
          SET status='SENT',sent_at=?,provider_message_id=?,failure_code=NULL,claim_token=NULL,claim_expires_at=NULL,updated_at=?
          WHERE dedupe_key=? AND claim_token=? AND status='SENDING'`)
          .bind(now,receipt.messageId || null,now,item.dedupe_key,claimToken).run();
        sent++;
      } else {
        await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
          SET status='UNCERTAIN',failure_code='WHATSAPP_SEND_NOT_CONFIRMED',claim_token=NULL,claim_expires_at=NULL,updated_at=?
          WHERE dedupe_key=? AND claim_token=? AND status='SENDING'`)
          .bind(now,item.dedupe_key,claimToken).run();
        uncertain++;
      }
    } catch (_) {
      await coreDb.prepare(`UPDATE mrai_professional_reminder_outbox
        SET status=CASE WHEN side_effect_started_at IS NULL THEN 'PENDING' ELSE 'UNCERTAIN' END,
            failure_code='REMINDER_DISPATCH_EXCEPTION',claim_token=NULL,claim_expires_at=NULL,updated_at=?
        WHERE dedupe_key=? AND claim_token=? AND status IN ('CLAIMED','SENDING')`)
        .bind(now,item.dedupe_key,claimToken).run();
      uncertain++;
    } finally {
      await releaseSenderLock(lock);
    }
  }
  return {ok:true,planned,cancelled,sent,uncertain,skipped,
    interrupted:Number(staleSending?.meta?.changes || 0)};
}
