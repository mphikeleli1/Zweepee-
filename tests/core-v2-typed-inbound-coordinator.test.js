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
  const adapters = { BUTTON: {
    async handle(input) { calls.push(input.envelope.content); return { ok: true, outcome: 'BUTTON_HANDLED' }; },
    async reconcile() { return { ok: true, outcome: 'BUTTON_RECONCILED' }; }
  } };
  const result = await coordinateTypedInboundEvent({ envelope, eventStore: store, modalityAdapters: adapters });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'BUTTON_HANDLED');
  assert.deepEqual(calls, [envelope.content]);
  const replay = await coordinateTypedInboundEvent({ envelope, eventStore: store, modalityAdapters: adapters });
  assert.equal(replay.replayed, true);
  assert.equal(calls.length, 1);
});

test('fails closed when a modality adapter is absent and never flattens the event to text', async () => {
  const result = await coordinateTypedInboundEvent({ envelope, eventStore: eventStore() });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INBOUND_MODALITY_ADAPTER_UNAVAILABLE');
});

test('preserves retryable modality outcomes in the durable recovery ledger', async () => {
  const store = eventStore();
  const result = await coordinateTypedInboundEvent({
    envelope, eventStore: store,
    modalityAdapters: {
      BUTTON: {
        async handle() { return { ok: false, code: 'PROVIDER_RESULT_UNKNOWN', retrySafe: true }; },
        async reconcile() { return { ok: true, outcome: 'RECONCILED' }; }
      }
    }
  });
  assert.equal(result.retrySafe, true);
  assert.equal(store.rows.get('GREEN_API:event-1').status, 'RECOVERY_REQUIRED');
});

test('passes trusted Worker adapter context to document handlers and recovery without putting it in the envelope', async () => {
  const store = eventStore();
  const trustedResolver = async ({ mediaRef }) => ({ ok: true, bytes: new Uint8Array([1, 2, 3]), mediaRef });
  const seen = [];
  const documentEnvelope = {
    ...envelope,
    eventId: 'document-event-1',
    content: { type: 'DOCUMENT', mediaRef: 'opaque:provider:media-1', mimeType: 'application/pdf', fileName: 'bid.pdf' }
  };
  const adapters = {
    DOCUMENT: {
      async handle(input) {
        seen.push(input.resolveDocumentMedia);
        const resolved = await input.resolveDocumentMedia({ mediaRef: input.envelope.content.mediaRef });
        assert.equal(resolved.ok, true);
        return { ok: true, outcome: 'DOCUMENT_CONTEXT_RECEIVED' };
      },
      async reconcile(input) {
        seen.push(input.resolveDocumentMedia);
        return { ok: true, outcome: 'DOCUMENT_RECOVERED' };
      }
    }
  };
  const result = await coordinateTypedInboundEvent({
    envelope: documentEnvelope,
    eventStore: store,
    modalityAdapters: adapters,
    adapterContext: { resolveDocumentMedia: trustedResolver }
  });
  assert.equal(result.outcome, 'DOCUMENT_CONTEXT_RECEIVED');
  assert.equal(seen[0], trustedResolver);
  assert.equal(Object.hasOwn(documentEnvelope, 'resolveDocumentMedia'), false);
});
