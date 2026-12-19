/**
 * Core 2.0 adapter for consent-gated, user-declared personal memory capture.
 *
 * The authenticated actor ID is the owner. The vault Durable Object remains
 * authoritative for consent/category switches; this adapter never handles PINs.
 * Memory-management operations remain separate until their PIN flow can be
 * moved without persisting secrets in Core journeys.
 */
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { createPersonalMemoryStore } from '../../memory/personalMemoryStore.js';
import { createEconomicTrackRecord } from '../../memory/economicTrackRecord.js';

const CATEGORIES = Object.freeze({
  HOME: 'home_and_property',
  PURCHASE: 'purchases_and_orders',
  CAREER: 'work_and_career',
  EDUCATION: 'education_and_skills',
  BUSINESS: 'business',
  TRAVEL: 'travel',
  PREFERENCE: 'preferences',
  GOAL: 'goals_and_opportunities',
  FAMILY: 'family_and_household',
  ECONOMIC_ACTIVITY: 'economic_activity'
});
const EVENT_TYPES = Object.freeze({
  AIRTIME: 'AIRTIME_PURCHASE', 'AIRTIME PURCHASE': 'AIRTIME_PURCHASE',
  DATA: 'DATA_PURCHASE', 'DATA PURCHASE': 'DATA_PURCHASE',
  RENT: 'RENT_PAYMENT', 'RENT PAYMENT': 'RENT_PAYMENT',
  ELECTRICITY: 'UTILITY_PAYMENT', WATER: 'UTILITY_PAYMENT', UTILITIES: 'UTILITY_PAYMENT',
  INCOME: 'INCOME_RECEIVED', SALARY: 'INCOME_RECEIVED',
  INVOICE: 'INVOICE_PAYMENT', 'INVOICE PAYMENT': 'INVOICE_PAYMENT',
  STOKVEL: 'STOKVEL_CONTRIBUTION', 'WORK COMPLETED': 'WORK_COMPLETED',
  SALE: 'BUSINESS_SALE', 'BUSINESS SALE': 'BUSINESS_SALE', PURCHASE: 'OTHER_PURCHASE'
});
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const clean = (value, max = 500) => typeof value === 'string'
  ? value.replace(/\\s+/g, ' ').trim().slice(0, max) : '';

function entityValue(task, type) {
  if (Array.isArray(task?.entities)) return task.entities.find((item) => item?.type === type)?.value;
  return task?.entities?.[type];
}

function amountMinor(value) {
  const match = String(value || '').match(/(?:R|ZAR)?\\s*([0-9][0-9\\s,]*(?:[.,][0-9]{1,2})?)/i);
  if (!match) return null;
  let numeric = match[1].replace(/\\s/g, '');
  if (/,[0-9]{2}$/.test(numeric) && !numeric.includes('.')) numeric = numeric.replace(',', '.');
  else numeric = numeric.replace(/,/g, '');
  const amount = Number(numeric);
  return Number.isFinite(amount) && amount >= 0 && amount <= 90000000000
    ? Math.round(amount * 100) : null;
}

function parseDate(value) {
  if (!value) return null;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

export function createPersonalMemoryTaskAdapter({
  taskStore, env, memoryStoreFactory = createPersonalMemoryStore,
  economicTrackFactory = createEconomicTrackRecord, now = () => Date.now()
} = {}) {
  if (!taskStore || !env || typeof now !== 'function') {
    throw new TypeError('Core personal-memory adapter dependencies are required');
  }

  async function prepare({ actorId, task, now: suppliedNow } = {}) {
    const timestamp = Number.isSafeInteger(suppliedNow) ? suppliedNow : now();
    if (typeof actorId !== 'string' || task?.actorId !== actorId ||
        task?.capabilityId !== 'memory.personal_vault' || task?.intent !== 'PERSONAL_MEMORY' ||
        typeof task?.taskId !== 'string') return fail('INVALID_PERSONAL_MEMORY_TASK');
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.actorId !== actorId || found.task.capabilityId !== 'memory.personal_vault' ||
        found.task.intent !== 'PERSONAL_MEMORY') return fail('INVALID_PERSONAL_MEMORY_TASK');
    if (found.task.status === 'PREPARED') {
      if (found.task.preparedActionRef?.kind !== 'PERSONAL_MEMORY_CAPTURE') {
        return fail('PERSONAL_MEMORY_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'PERSONAL_MEMORY_CAPTURE_PREPARED',
        task: found.task, result: found.task.preparedActionRef, replay: true };
    }
    if (found.task.status !== 'PLANNED') return fail('PERSONAL_MEMORY_TASK_NOT_STARTABLE');

    const owner = actorId.replace(/[^0-9]/g, '');
    const category = String(entityValue(found.task, 'category') || '').trim().toUpperCase();
    const subject = String(entityValue(found.task, 'subject') || '').trim().toUpperCase();
    const evidence = Array.isArray(found.task.evidence)
      ? found.task.evidence.map((span) => clean(span?.text, 500)).filter(Boolean).join(' ').trim()
      : '';
    const eligible = /^\\d{8,15}$/.test(owner) && Number(found.task.confidence) >= 0.85 &&
      ['SELF','I','ME','MY','MYSELF','WE','US','OUR'].includes(subject) &&
      Object.hasOwn(CATEGORIES, category) && evidence.length > 0 && evidence.length <= 500;
    let outcome;
    if (!eligible) {
      outcome = { kind: 'PERSONAL_MEMORY_CAPTURE', saved: false,
        reason: 'NOT_HIGH_CONFIDENCE_SELF_FACT', preparedAt: timestamp };
    } else {
      const namespace = env.USER_PASSPORT_DO;
      if (!namespace || typeof namespace.idFromName !== 'function' || typeof namespace.get !== 'function') {
        return fail('PERSONAL_VAULT_UNAVAILABLE', { retrySafe: true });
      }
      let vaultStatus;
      try {
        const stub = namespace.get(namespace.idFromName('whatsapp:' + owner));
        const response = await stub.fetch('https://user-passport-do/vault/status', { method: 'GET' });
        if (!response.ok) return fail('PERSONAL_VAULT_STATUS_UNAVAILABLE', { retrySafe: true });
        vaultStatus = await response.json();
      } catch (_) {
        return fail('PERSONAL_VAULT_STATUS_UNAVAILABLE', { retrySafe: true });
      }
      const vaultCategory = CATEGORIES[category];
      if (vaultStatus?.enabled !== true || vaultStatus?.categories?.[vaultCategory] !== true) {
        outcome = { kind: 'PERSONAL_MEMORY_CAPTURE', saved: false,
          reason: 'MEMORY_CATEGORY_DISABLED', category: vaultCategory, preparedAt: timestamp };
      } else {
        if (!env.DB?.prepare || typeof env.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
            env.EXECUTION_DATA_ENCRYPTION_KEY.length < 32) {
          return fail('PERSONAL_MEMORY_STORAGE_UNAVAILABLE', { retrySafe: true });
        }
        try {
          const memoryStore = memoryStoreFactory({
            db: env.DB, encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY, now
          });
          const sourceRef = found.task.inboundEventId || found.task.taskId;
          let saved;
          if (category === 'ECONOMIC_ACTIVITY') {
            const rawType = String(entityValue(found.task, 'event_type') || '').trim().toUpperCase();
            const eventType = EVENT_TYPES[rawType] || rawType;
            const currencyText = String(entityValue(found.task, 'currency') || '').trim().toUpperCase();
            const currency = ['R','RAND'].includes(currencyText) ? 'ZAR' : currencyText || 'ZAR';
            saved = await economicTrackFactory({ memoryStore, now }).record(owner, {
              eventType,
              amountMinor: amountMinor(entityValue(found.task, 'amount')),
              currency,
              occurredAt: parseDate(entityValue(found.task, 'date')),
              dueAt: parseDate(entityValue(found.task, 'due_date')),
              paidAt: null,
              counterparty: clean(entityValue(found.task, 'counterparty'), 120)
            }, { sourceRef });
          } else {
            saved = await memoryStore.remember(owner, {
              category,
              statement: evidence,
              sourceType: 'WHATSAPP_MESSAGE',
              sourceRef,
              status: 'USER_PROVIDED'
            });
          }
          if (!saved?.ok) {
            if (saved?.code === 'CONSENT_REQUIRED') {
              outcome = { kind: 'PERSONAL_MEMORY_CAPTURE', saved: false,
                reason: 'MEMORY_CONSENT_REQUIRED', preparedAt: timestamp };
            } else {
              return fail('PERSONAL_MEMORY_CAPTURE_FAILED', { reason: saved?.code || 'UNKNOWN', retrySafe: true });
            }
          } else {
            outcome = { kind: 'PERSONAL_MEMORY_CAPTURE', saved: true,
              duplicate: saved.duplicate === true, memoryId: saved.memory?.memoryId || null,
              category: category === 'ECONOMIC_ACTIVITY' ? 'economic_activity' : category,
              evidenceLevel: 'USER_DECLARED', preparedAt: timestamp };
          }
        } catch (_) {
          return fail('PERSONAL_MEMORY_CAPTURE_FAILED', { retrySafe: true });
        }
      }
    }

    const transitioned = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED', patch: { preparedActionRef: outcome }
    }, timestamp);
    if (!transitioned.ok) return fail('PERSONAL_MEMORY_TASK_STATE_SYNC_PENDING', {
      reason: transitioned.code, retrySafe: true
    });
    return { ok: true, outcome: 'PERSONAL_MEMORY_CAPTURE_PREPARED',
      task: transitioned.task, result: outcome };
  }

  return Object.freeze({
    capabilityId: 'memory.personal_vault',
    supportedIntents: Object.freeze(['PERSONAL_MEMORY']),
    start: prepare,
    async advance() { return fail('PERSONAL_MEMORY_CAPTURE_HAS_NO_ANSWER_STEP'); },
    async reconcile({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'PERSONAL_MEMORY_CAPTURE') {
        return fail('PERSONAL_MEMORY_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'PERSONAL_MEMORY_CAPTURE_PREPARED',
        task: found.task, result: found.task.preparedActionRef, replay: true };
    }
  });
}
