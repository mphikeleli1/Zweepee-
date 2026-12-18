import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinateTypedInboundEvent } from '../src/core/transport/typedInboundCoordinator.js';

function eventStore() {
  const rows = new Map();
  return {
    rows,
    async claim(input) {
      const key = input.provider + ':' + input.eventId;
      const old = rows.get(key);
      if (old) {
        if (old.messageHash !== input.messageHash || old.actorId !== input.actorId) {
          return { ok: false, code: 'INBOUND_EVENT_IDENTITY_CONFLICT' };
        }
        if (old.status === 'COMPLETED') return { ok: true, replay: true, result: old.result };
        return { ok: false, code: 'INBOUND_EVENT_ALREADY_PROCESSING' };
      }
      rows.set(key, { ...input, token: 'token-' + input.eventId, status: 'PROCESSING' });
      return { ok: true, claimed: true, token: 'token-' + input.eventId };
    },
    async complete({ provider, eventId, token, result }) {
      const row = rows.get(provider + ':' + eventId);
      if (!row || row.token !== token) return { ok: false };
      row.status = 'COMPLETED'; row.result = structuredClone(result);
      return { ok: true };
    },
    async markRecoveryRequired({ provider, eventId, token, result }) {
      const row = rows.get(provider + ':' + eventId);
      if (!row || row.token !== token) return { ok: false };
      row.status = 'RECOVERY_REQUIRED'; row.result = structuredClone(result);
      return { ok: true };
    },
    async reclaimRecovery({ provider, eventId, token, previousResult }) {
      const row = rows.get(provider + ':' + eventId);
      if (!row || row.status !== 'RECOVERY_REQUIRED') return { ok: false };
      row.status = 'PROCESSING'; row.token = 'reclaimed-' + eventId;
      return { ok: true, claimed: true, token: row.token, previousResult };
    }
  };
}

const envelope = {
  schemaVersion: '2.0', provider: 'GREEN_API', eventId: 'event-1',
  actorId: 'wa:1', receivedAt: 1797420000000,
  content: { type: 'BUTTON', buttonId: 'confirm-order', title: 'Confirm' }
};

test('routes typed button events only to their explicit deterministic modality adapter', async () => {
  const store = eventStore();
  const calls = [];
  let modalityPreparations = 0;
  let aiInterpretations = 0;
  const adapters = { BUTTON: {
    async interpret(input) { modalityPreparations += 1; return { ok: true, message: 'The user selected Confirm for the current task.', context: {} }; },
    async handle(input) { calls.push({ content: input.envelope.content, interpretation: input.interpretation }); return { ok: true, outcome: 'BUTTON_HANDLED' }; },
    async reconcile() { return { ok: true, outcome: 'BUTTON_RECONCILED' }; }
  } };
  const result = await coordinateTypedInboundEvent({
    envelope, eventStore: store, modalityAdapters: adapters,
    env: { AI: { async run() { return {}; } } },
    interpretInbound: async (_env, message) => { aiInterpretations += 1; return { ok: true, value: { message, tasks: [], journey: { disposition: 'ANSWER' } } }; }
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'BUTTON_HANDLED');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].content, envelope.content);
  assert.equal(calls[0].interpretation.journey.disposition, 'ANSWER');
  const replay = await coordinateTypedInboundEvent({
    envelope, eventStore: store, modalityAdapters: adapters,
    env: { AI: { async run() { return {}; } } },
    interpretInbound: async () => ({ ok: true, value: { tasks: [], journey: { disposition: 'ANSWER' } } })
  });
  assert.equal(replay.replayed, true);
  assert.equal(calls.length, 1);
  assert.equal(modalityPreparations, 1, 'duplicate event must not rerun modality preparation');
  assert.equal(aiInterpretations, 1, 'duplicate event must not rerun Core AI interpretation');
});

test('accepts VIDEO and STICKER events declared by the canonical inbound envelope', async () => {
  for (const type of ['VIDEO', 'STICKER']) {
    const store = eventStore();
    const typedEnvelope = {
      ...envelope,
      eventId: 'event-' + type.toLowerCase(),
      content: { type, mediaRef: 'provider-media-1', mimeType: 'video/mp4' }
    };
    const result = await coordinateTypedInboundEvent({
      envelope: typedEnvelope,
      eventStore: store,
      modalityAdapters: {
        [type]: {
          async interpret() { return { ok: true, message: 'The user sent a ' + type.toLowerCase() + ' attachment.' }; },
          async handle() { return { ok: true, outcome: type + '_HANDLED' }; },
          async reconcile() { return { ok: true, outcome: type + '_RECONCILED' }; }
        }
      },
      env: { AI: { async run() { return {}; } } },
      interpretInbound: async () => ({ ok: true, value: { tasks: [], journey: { disposition: 'NEW_REQUEST' } } })
    });
    assert.equal(result.ok, true, type + ' should reach its explicit modality adapter');
    assert.equal(result.outcome, type + '_HANDLED');
  }
});

test('fails closed when a modality adapter is absent and never flattens the event to text', async () => {
  const result = await coordinateTypedInboundEvent({ envelope, eventStore: eventStore() });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INBOUND_MODALITY_ADAPTER_UNAVAILABLE');
});


test('never executes a typed event when Core interpretation fails or is unavailable', async () => {
  let executions = 0;
  const adapters = { BUTTON: {
    async interpret() { return { ok: true, message: 'Confirm the current task.' }; },
    async handle() { executions += 1; return { ok: true }; },
    async reconcile() { return { ok: true }; }
  } };
  const unavailable = await coordinateTypedInboundEvent({
    envelope, eventStore: eventStore(), modalityAdapters: adapters
  });
  assert.equal(unavailable.code, 'CORE_INTERPRETER_UNAVAILABLE');
  const rejectedStore = eventStore();
  const rejected = await coordinateTypedInboundEvent({
    envelope, eventStore: rejectedStore, modalityAdapters: adapters,
    env: { AI: { async run() { return {}; } } },
    interpretInbound: async () => ({ ok: false, code: 'INTERPRETATION_FAILED_CLOSED' })
  });
  assert.equal(rejected.code, 'INTERPRETATION_FAILED_CLOSED');
  assert.equal(rejected.retrySafe, false);
  assert.equal(rejectedStore.rows.get('GREEN_API:event-1').status, 'COMPLETED');
  assert.equal(executions, 0);
});


test('passes the exact active Core journey and answer schema into typed-event interpretation', async () => {
  const journey = {
    journeyId: 'journey-1', status: 'ACTIVE', version: 4, capability: 'employment.candidate',
    currentQuestion: {
      questionId: 'question-1', text: 'What role are you applying for?',
      answerContract: { type: 'free_text' }
    }
  };
  let seenContext = null;
  const result = await coordinateTypedInboundEvent({
    envelope, eventStore: eventStore(), env: { AI: { async run() { return {}; } } },
    modalityAdapters: {
      BUTTON: {
        async interpret() { return { ok: true, message: 'The user selected an answer to the current question.' }; },
        async handle({ interpretation }) { return { ok: true, outcome: interpretation.journey.disposition }; },
        async reconcile() { return { ok: true }; }
      }
    },
    adapterContext: {
      journeyStore: { async listByActor() { return [journey]; } },
      resolveAnswerSchema() { return { validate() { return { ok: true }; } }; }
    },
    interpretInbound: async (_env, _message, context) => {
      seenContext = context;
      return { ok: true, value: { tasks: [], journey: { disposition: 'ANSWER' } } };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(seenContext.activeJourney.journeyId, 'journey-1');
  assert.equal(seenContext.activeJourney.questionId, 'question-1');
  assert.equal(seenContext.activeJourney.stateVersion, 4);
  assert.equal(typeof seenContext.activeJourney.answerSchema.validate, 'function');
});

test('preserves retryable modality outcomes in the durable recovery ledger', async () => {
  const store = eventStore();
  const result = await coordinateTypedInboundEvent({
    envelope, eventStore: store, env: { AI: { async run() { return {}; } } },
    interpretInbound: async () => ({ ok: true, value: { tasks: [], journey: { disposition: 'ANSWER' } } }),
    modalityAdapters: {
      BUTTON: {
        async interpret() { return { ok: true, message: 'Confirm this current task.' }; },
        async handle() { return { ok: false, code: 'PROVIDER_RESULT_UNKNOWN', retrySafe: true }; },
        async reconcile() { return { ok: true, outcome: 'RECONCILED' }; }
      }
    }
  });
  assert.equal(result.retrySafe, true);
  assert.equal(store.rows.get('GREEN_API:event-1').status, 'RECOVERY_REQUIRED');
});


test('passes multiple active journeys to Core for safe disambiguation instead of rejecting the inbound event', async () => {
  const journeys = ['food-journey', 'employment-journey'].map((journeyId, index) => ({
    journeyId,
    status: 'ACTIVE',
    version: index + 1,
    capability: index === 0 ? 'commerce.food' : 'employment.candidate',
    currentQuestion: {
      questionId: 'question-' + index,
      text: index === 0 ? 'Which suburb?' : 'What role?',
      answerContract: { type: 'free_text' }
    }
  }));
  let seenContext;
  const result = await coordinateTypedInboundEvent({
    envelope: { ...envelope, eventId: 'multiple-active-journeys' },
    eventStore: eventStore(),
    env: { AI: { async run() { return {}; } } },
    modalityAdapters: {
      BUTTON: {
        async interpret() { return { ok: true, message: 'The user sent a new request.' }; },
        async handle() { return { ok: true, outcome: 'DISAMBIGUATED' }; },
        async reconcile() { return { ok: true }; }
      }
    },
    adapterContext: {
      journeyStore: { async listByActor() { return journeys; } },
      resolveAnswerSchema() { return { validate() { return true; } }; }
    },
    interpretInbound: async (_env, _message, context) => {
      seenContext = context;
      return { ok: true, value: { tasks: [], journey: { disposition: 'UNCLEAR' } } };
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'DISAMBIGUATED');
  assert.equal(seenContext.activeJourney, undefined);
  assert.deepEqual(seenContext.activeJourneys.map((item) => item.journeyId), [
    'food-journey', 'employment-journey'
  ]);
});
