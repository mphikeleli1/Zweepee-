/**
 * Core 2.0 runtime composition root.
 *
 * This creates isolated D1 stores and registers the first candidate-facing
 * employment task/journey adapter. It is not imported by the production Worker;
 * deployment and webhook cutover remain separate, owner-approved steps.
 */
import { createD1JourneyStore } from './journeys/d1JourneyStore.js';
import { createD1TaskStore } from './tasks/d1TaskStore.js';
import { createD1InboundEventStore } from './orchestration/d1InboundEventStore.js';
import { DEFAULT_CAPABILITY_REGISTRY } from './planning/capabilityRegistry.js';
import { coordinateInboundMessage } from './orchestration/inboundCoordinator.js';
import { createEmploymentTaskAdapter } from './adapters/employmentTaskAdapter.js';
import { resolveEmploymentOnboardingAnswerSchema } from './adapters/employmentOnboardingJourney.js';

export function createCoreV2Runtime({ env } = {}) {
  const db = env?.DB;
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Core 2.0 requires the isolated D1 database binding');
  }
  if (!env?.AI || typeof env.AI.run !== 'function') {
    throw new TypeError('Core 2.0 requires the configured Workers AI binding');
  }

  const journeyStore = createD1JourneyStore(db);
  const taskStore = createD1TaskStore(db);
  const eventStore = createD1InboundEventStore(db);
  const employment = createEmploymentTaskAdapter({ db, journeyStore, taskStore });

  const taskAdapters = Object.freeze({
    'employment.candidate': employment,
    'employment.cv': employment
  });
  const journeyAdapters = Object.freeze({
    [employment.capabilityId]: employment
  });

  return Object.freeze({
    journeyStore,
    taskStore,
    eventStore,
    capabilityRegistry: DEFAULT_CAPABILITY_REGISTRY,

    coordinateInbound({
      message,
      actorId,
      provider,
      eventId,
      eventTimestamp,
      now
    } = {}) {
      return coordinateInboundMessage({
        env,
        message,
        actorId,
        provider,
        eventId,
        eventTimestamp,
        now,
        eventStore,
        journeyStore,
        taskStore,
        capabilityRegistry: DEFAULT_CAPABILITY_REGISTRY,
        taskAdapters,
        journeyAdapters,
        resolveAnswerSchema: resolveEmploymentOnboardingAnswerSchema
      });
    }
  });
}
