/**
 * Core 2.0 back-office read adapter.
 *
 * Migrates owner-scoped business profile and ledger views without exposing
 * legacy phrase routing or write operations. Quote/invoice creation, payment
 * marking, document sending and profile changes remain disabled until they
 * have typed preparation, action-specific approval and execution contracts.
 */
import { loadLedger, listText, owedText, customersText } from '../../lib/bizLedger.js';
import { loadBizProfile } from '../../lib/bizProfile.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const READ_OPERATIONS = Object.freeze({
  quotes: 'LIST_QUOTES',
  listquotes: 'LIST_QUOTES',
  showquotes: 'LIST_QUOTES',
  invoices: 'LIST_INVOICES',
  listinvoices: 'LIST_INVOICES',
  showinvoices: 'LIST_INVOICES',
  customers: 'LIST_CUSTOMERS',
  listcustomers: 'LIST_CUSTOMERS',
  showcustomers: 'LIST_CUSTOMERS',
  outstanding: 'SHOW_OUTSTANDING',
  outstandinginvoices: 'SHOW_OUTSTANDING',
  showoutstanding: 'SHOW_OUTSTANDING',
  showoutstandinginvoices: 'SHOW_OUTSTANDING',
  whoowesme: 'SHOW_OUTSTANDING',
  businessprofile: 'SHOW_BUSINESS_PROFILE',
  showbusinessprofile: 'SHOW_BUSINESS_PROFILE',
  businessdetails: 'SHOW_BUSINESS_PROFILE',
  showbusinessdetails: 'SHOW_BUSINESS_PROFILE'
});

function operationOf(task) {
  const entity = Array.isArray(task?.entities)
    ? (task.entities.find((item) => item?.type === 'business_operation') ||
      task.entities.find((item) => item?.type === 'operation'))
    : null;
  const value = normalize(entity?.value);
  if (READ_OPERATIONS[value]) return READ_OPERATIONS[value];
  // Canonicalise only the AI-extracted operation entity, never the raw inbound
  // message. These suffix families are read-only and cannot select a write.
  if (value.endsWith('quotes')) return 'LIST_QUOTES';
  if (value.endsWith('invoices') && !value.includes('outstanding')) return 'LIST_INVOICES';
  if (value.endsWith('customers')) return 'LIST_CUSTOMERS';
  if (value.includes('outstanding') || value.includes('owesme')) return 'SHOW_OUTSTANDING';
  return null;
}

function render(operation, ledger, profile) {
  if (operation === 'LIST_QUOTES') return listText(ledger, 'QUOTE');
  if (operation === 'LIST_INVOICES') return listText(ledger, 'INVOICE');
  if (operation === 'LIST_CUSTOMERS') return customersText(ledger);
  if (operation === 'SHOW_OUTSTANDING') return owedText(ledger);
  if (operation === 'SHOW_BUSINESS_PROFILE') {
    if (!profile) return 'No business profile is saved yet. Business details have not been changed.';
    return [
      'Your saved business details (as you supplied them):',
      'Business: ' + profile.business,
      'VAT: ' + String(profile.vat || 'Not supplied'),
      ...(profile.trade ? ['Trade: ' + profile.trade] : [])
    ].join('\n');
  }
  return null;
}

export function createBusinessBackOfficeReadAdapter({ taskStore, env } = {}) {
  if (!taskStore || !env) throw new TypeError('Task store and environment are required');
  const kv = env.USERS_KV || null;

  async function prepareView({ actorId, task, now = Date.now() } = {}) {
    if (!actorId || task?.actorId !== actorId || task?.capabilityId !== 'business.administration' ||
        task?.intent !== 'BUSINESS_HELP' || !task?.taskId) {
      return fail('INVALID_BUSINESS_BACK_OFFICE_TASK');
    }
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    // Validate the durable record itself; a valid caller snapshot must not
    // relabel a different actor-owned task as a back-office task.
    if (found.task.actorId !== actorId || found.task.taskId !== task.taskId ||
        found.task.capabilityId !== 'business.administration' ||
        found.task.intent !== 'BUSINESS_HELP') {
      return fail('INVALID_BUSINESS_BACK_OFFICE_TASK');
    }
    if (found.task.status === 'PREPARED') {
      if (found.task.preparedActionRef?.kind !== 'BUSINESS_BACK_OFFICE_READ_VIEW' ||
          found.task.preparedActionRef?.readOnly !== true) {
        return fail('BUSINESS_BACK_OFFICE_VIEW_RECONCILIATION_UNAVAILABLE');
      }
      return {
        ok: true,
        outcome: 'BUSINESS_BACK_OFFICE_VIEW_PREPARED',
        task: found.task,
        view: found.task.preparedActionRef,
        readOnly: true,
        replay: true
      };
    }
    if (found.task.status !== 'PLANNED') return fail('BUSINESS_BACK_OFFICE_TASK_NOT_STARTABLE');
    if (!kv || typeof kv.get !== 'function') {
      return fail('BUSINESS_BACK_OFFICE_STORAGE_UNAVAILABLE', { retrySafe: true });
    }
    // The durable actor-owned task is authoritative. Never trust a caller-supplied
    // task snapshot for operation selection, even when its task ID matches.
    const operation = operationOf(found.task);
    if (!operation) return fail('BUSINESS_BACK_OFFICE_OPERATION_NOT_YET_SUPPORTED', {
      supportedReadOperations: Object.values(READ_OPERATIONS).filter((v, i, a) => a.indexOf(v) === i)
    });

    let text;
    try {
      if (operation === 'SHOW_BUSINESS_PROFILE') {
        const profile = await loadBizProfile(kv, actorId);
        text = render(operation, null, profile);
      } else {
        const ledger = await loadLedger(kv, actorId);
        text = render(operation, ledger, null);
      }
    } catch (error) {
      return fail(error?.code || 'BUSINESS_BACK_OFFICE_READ_FAILED', { retrySafe: true });
    }

    const saved = await transitionTask(taskStore, {
      actorId,
      taskId: task.taskId,
      expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: {
        preparedActionRef: {
          kind: 'BUSINESS_BACK_OFFICE_READ_VIEW',
          operation,
          text,
          readOnly: true,
          source: operation === 'SHOW_BUSINESS_PROFILE' ? 'USERS_KV:bizprofile' : 'USERS_KV:ledger',
          preparedAt: now
        }
      }
    }, now);
    if (!saved.ok) return fail('BUSINESS_BACK_OFFICE_VIEW_STATE_SYNC_PENDING', {
      reason: saved.code, retrySafe: true
    });
    return {
      ok: true,
      outcome: 'BUSINESS_BACK_OFFICE_VIEW_PREPARED',
      task: saved.task,
      view: saved.task.preparedActionRef,
      readOnly: true
    };
  }

  return Object.freeze({
    capabilityId: 'business.administration',
    supportedIntents: Object.freeze(['BUSINESS_HELP']),
    start: prepareView,
    async advance() {
      return fail('BUSINESS_BACK_OFFICE_READ_VIEW_HAS_NO_ANSWER_STEP');
    },
    async reconcile({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'BUSINESS_BACK_OFFICE_READ_VIEW') {
        return fail('BUSINESS_BACK_OFFICE_VIEW_RECONCILIATION_UNAVAILABLE');
      }
      return {
        ok: true,
        outcome: 'BUSINESS_BACK_OFFICE_VIEW_PREPARED',
        task: found.task,
        view: found.task.preparedActionRef,
        replay: true
      };
    }
  });
}
