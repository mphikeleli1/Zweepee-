/**
 * Core 2.0 public click-and-collect discovery adapter.
 *
 * This adapter only verifies a public merchant channel and collection capability.
 * It deliberately does not submit orders, take payment, or expose browser sessions.
 */
import { AnyPublicBusinessAdapter } from '../../commerce/publicClickCollect.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const value = (task, type, max = 160) => {
  const item = Array.isArray(task?.entities) ? task.entities.find((entity) => entity?.type === type) : null;
  return typeof item?.value === 'string' ? item.value.trim().slice(0, max) : '';
};

export function createPublicClickCollectTaskAdapter({ taskStore, env = {}, fetchImpl, capabilityId = 'commerce.food', supportedIntents = ['FOOD_GROCERY_ORDER'] } = {}) {
  if (!taskStore) throw new TypeError('Core task store is required');
  const discovery = new AnyPublicBusinessAdapter({ env, ...(fetchImpl ? { fetchImpl } : {}) });
  return Object.freeze({
    capabilityId,
    supportedIntents: Object.freeze([...supportedIntents]),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId || !task.taskId ||
          !this.supportedIntents.includes(task.intent) ||
          task.capabilityId !== this.capabilityId) return fail('INVALID_CLICK_COLLECT_TASK');
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: 'MERCHANT_DISCOVERY_ALREADY_PREPARED', task: found.task, replay: true };
      }
      if (found.task.status !== 'PLANNED') return fail('CLICK_COLLECT_TASK_NOT_STARTABLE');

      const merchant = value(task, 'store');
      const area = value(task, 'collection_location') || value(task, 'location') || value(task, 'delivery_location');
      if (!merchant || !area) return fail('MERCHANT_AND_COLLECTION_AREA_REQUIRED', {
        retrySafe: false, missing: [!merchant ? 'merchant' : null, !area ? 'collection_area' : null].filter(Boolean)
      });

      let result;
      try {
        result = await discovery.discover({ query: merchant, area, fulfilment: 'CLICK_AND_COLLECT' });
      } catch (_) {
        return fail('MERCHANT_DISCOVERY_PENDING', { retrySafe: true });
      }
      if (!result?.available) return fail(result?.code || 'MERCHANT_DISCOVERY_UNAVAILABLE', {
        retrySafe: ['PUBLIC_CHECKOUT_AUTOMATION_UNAVAILABLE','PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'].includes(result?.code),
        candidates: Array.isArray(result?.candidates) ? result.candidates.slice(0, 5) : []
      });

      // Persist only verified public-channel metadata. Never persist Browser Run
      // live-view URLs, cookies, bearer tokens, payment details or credentials.
      const safeDiscovery = {
        businessId: result.businessId,
        businessName: result.businessName,
        category: result.category,
        branch: result.branch,
        area: result.area,
        channelUrl: result.channelUrl,
        verifiedHost: result.verifiedHost,
        channelType: result.channelType,
        identityEvidenceId: result.identityEvidenceId,
        fulfilment: 'CLICK_AND_COLLECT'
      };
      const saved = await transitionTask(taskStore, {
        actorId, taskId: task.taskId, expectedVersion: found.task.version,
        nextStatus: 'PREPARED',
        patch: { preparedActionRef: { kind: 'VERIFIED_PUBLIC_CLICK_COLLECT_CHANNEL', discovery: safeDiscovery } }
      }, now);
      if (!saved.ok) return fail('MERCHANT_DISCOVERY_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
      return { ok: true, outcome: 'VERIFIED_MERCHANT_CHANNEL_PREPARED', task: saved.task, discovery: safeDiscovery,
        customerMustCompleteSensitiveSteps: true, orderSubmissionEnabled: false };
    },

    async advance() {
      return fail('CLICK_COLLECT_CHECKOUT_JOURNEY_NOT_CONNECTED');
    },

    async reconcile() {
      return fail('CLICK_COLLECT_DISCOVERY_RECONCILIATION_NOT_REQUIRED');
    }
  });
}
