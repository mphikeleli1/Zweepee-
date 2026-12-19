/**
 * Core 2.0 source-backed dispute preparation adapter.
 *
 * It selects a bounded guide only from the validated destination entity, then
 * reuses the encrypted, one-question-at-a-time public-service journey engine.
 * It prepares information and official routes only; it never files a dispute,
 * gives legal advice, contacts a provider or represents the user.
 */
import { createGuidedPublicServiceTaskAdapter } from './guidedPublicServiceTaskAdapter.js';
import { getJourney } from '../journeys/journeyManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const normalize = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const DESTINATION_GUIDES = Object.freeze({
  rental: 'RENTAL_HOUSING',
  rentalhousing: 'RENTAL_HOUSING',
  rentalhousingtribunal: 'RENTAL_HOUSING',
  landlord: 'RENTAL_HOUSING',
  tenant: 'RENTAL_HOUSING',
  ccma: 'CCMA',
  labour: 'CCMA',
  workplace: 'CCMA',
  employmentdispute: 'CCMA',
  subscription: 'SUBSCRIPTIONS',
  subscriptions: 'SUBSCRIPTIONS',
  cancellation: 'SUBSCRIPTIONS',
  cellphonecancellation: 'SUBSCRIPTIONS',
  fibrecancellation: 'SUBSCRIPTIONS',
  gymcancellation: 'SUBSCRIPTIONS',
  legal: 'LEGAL',
  legalaid: 'LEGAL'
});
const GUIDE_IDS = Object.freeze(['RENTAL_HOUSING', 'CCMA', 'SUBSCRIPTIONS', 'LEGAL']);

function guideForTask(task) {
  const destination = Array.isArray(task?.entities)
    ? task.entities.find((item) => item?.type === 'destination')?.value
    : null;
  return DESTINATION_GUIDES[normalize(destination)] || 'LEGAL';
}

export function createGuidedDisputeTaskAdapter({ taskStore, journeyStore } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');
  const delegates = Object.fromEntries(GUIDE_IDS.map((guideId) => [guideId,
    createGuidedPublicServiceTaskAdapter({
      taskStore, journeyStore, capabilityId: 'trust.disputes',
      intentGuideMap: { COMPLAINT_DISPUTE: guideId }
    })
  ]));

  return Object.freeze({
    capabilityId: 'trust.disputes',
    supportedIntents: Object.freeze(['COMPLAINT_DISPUTE']),
    async start({ actorId, task, now = Date.now() } = {}) {
      if (task?.capabilityId !== 'trust.disputes' || task?.intent !== 'COMPLAINT_DISPUTE') {
        return fail('INVALID_DISPUTE_PREPARATION_TASK');
      }
      const guideId = guideForTask(task);
      return delegates[guideId].start({ actorId, task, now });
    },
    async advance({ actorId, journey, ...rest } = {}) {
      if (!journey || journey.capability !== 'trust.disputes' ||
          journey.data?.adapter !== 'core.guided-public-service.v1' ||
          !GUIDE_IDS.includes(journey.data?.guideId)) {
        return fail('DISPUTE_PREPARATION_JOURNEY_NOT_OWNED');
      }
      return delegates[journey.data.guideId].advance({ actorId, journey, ...rest });
    },
    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const guideId = found.journey.data?.guideId;
      if (found.journey.capability !== 'trust.disputes' || !GUIDE_IDS.includes(guideId)) {
        return fail('DISPUTE_PREPARATION_RECONCILIATION_UNAVAILABLE');
      }
      return delegates[guideId].reconcile({ actorId, journeyId, now });
    }
  });
}
