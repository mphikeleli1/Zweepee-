import { inventoryLegacySnapshot } from './legacyStateInventory.js';
import { planLegacyJourneyHandover } from './legacyJourneyHandoverPlanner.js';

/**
 * Atomic D1 ownership transfer from the legacy WhatsApp checkpoint to Core.
 *
 * The caller supplies the Core journey record and verified identity/claim.
 * This adapter recomputes the continuity policy from the exact source payload,
 * then rechecks the snapshot and provider-authenticated Worker claim in one batch.
 */
const PHONE = /^\d{7,15}$/;
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);

function validTime(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function senderVariants(phone) {
  return [phone, phone + '@c.us', phone + '@s.whatsapp.net'];
}

function containsLegacyField(value, fields) {
  if (!value || typeof value !== 'object') return false;
  for (const [key, child] of Object.entries(value)) {
    if (fields.has(key) || containsLegacyField(child, fields)) return true;
  }
  return false;
}

export function createD1LegacyJourneyHandoverStore(db) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('A D1 database with prepare() and batch() is required');
  }

  return Object.freeze({
    async transfer({
      legacyPhoneNumber, sourceVersion, sourcePayload, identity, inboundClaim,
      coreJourney, messageHash, now
    } = {}) {
      if (!Number.isSafeInteger(sourceVersion) || sourceVersion < 0 ||
          typeof sourcePayload !== 'string' ||
          typeof legacyPhoneNumber !== 'string' || !PHONE.test(legacyPhoneNumber) ||
          typeof identity?.actorId !== 'string' || !ID.test(identity.actorId) ||
          identity.verified !== true || identity.channel !== 'WHATSAPP' ||
          identity.address !== legacyPhoneNumber + '@c.us' ||
          !PROVIDERS.has(identity.provider) ||
          typeof identity.identityVersion !== 'string' || !identity.identityVersion ||
          !inboundClaim || inboundClaim.ok !== true ||
          inboundClaim.authority !== 'SHARED_INBOUND_EVENT_STORE' ||
          inboundClaim.status !== 'PROCESSING' ||
          inboundClaim.actorId !== identity.actorId ||
          typeof inboundClaim.eventId !== 'string' || !inboundClaim.eventId ||
          typeof inboundClaim.messageId !== 'string' || !inboundClaim.messageId ||
          inboundClaim.provider !== identity.provider ||
          typeof inboundClaim.fencingToken !== 'string' || inboundClaim.fencingToken.length < 16 ||
          !HASH.test(messageHash || '') ||
          !coreJourney || coreJourney.schemaVersion !== 1 ||
          coreJourney.actorId !== identity.actorId ||
          coreJourney.status !== 'ACTIVE' ||
          !ID.test(coreJourney.journeyId || '') ||
          !ID.test(coreJourney.taskId || '') ||
          coreJourney.version !== 1 ||
          !validTime(coreJourney.createdAt) || !validTime(coreJourney.updatedAt) ||
          coreJourney.createdAt !== now || coreJourney.updatedAt !== now ||
          !validTime(now)) {
        return { ok: false, code: 'LEGACY_HANDOVER_TRANSFER_INPUT_INVALID', retrySafe: false };
      }

      let state;
      try { state = JSON.parse(sourcePayload); }
      catch (_) { return { ok: false, code: 'LEGACY_HANDOVER_SOURCE_PAYLOAD_INVALID', retrySafe: false }; }
      if (!state || typeof state !== 'object' || Array.isArray(state)) {
        return { ok: false, code: 'LEGACY_HANDOVER_SOURCE_PAYLOAD_INVALID', retrySafe: false };
      }
      let inventory;
      try {
        inventory = await inventoryLegacySnapshot({
          ok: true, source: 'mrai_journey_state', actorId: identity.actorId,
          sourceVersion, sourcePayload, state
        });
      } catch (_) {
        return { ok: false, code: 'LEGACY_HANDOVER_INVENTORY_UNAVAILABLE', retrySafe: true };
      }
      const plan = planLegacyJourneyHandover(inventory);
      if (plan.ok !== true || plan.automaticTransferAllowed !== true) {
        return { ok: false, code: plan.code || 'LEGACY_HANDOVER_REQUIRES_REVIEW', retrySafe: false };
      }
      const legacyFields = new Set(plan.actions.map((action) => action.field));
      if (containsLegacyField(coreJourney, legacyFields)) {
        return { ok: false, code: 'LEGACY_HANDOVER_CORE_RECORD_CONTAINS_LEGACY_STATE', retrySafe: false };
      }

      const eventPrefix = identity.provider + ':';
      const messageId = inboundClaim.eventId.startsWith(eventPrefix)
        ? inboundClaim.eventId.slice(eventPrefix.length) : '';
      if (!messageId || messageId !== inboundClaim.messageId) {
        return { ok: false, code: 'LEGACY_HANDOVER_EVENT_ID_INVALID', retrySafe: false };
      }
      const senders = senderVariants(legacyPhoneNumber);
      if (identity.provider === 'META_WEBHOOK' && identity.actorId !== legacyPhoneNumber) {
        return { ok: false, code: 'LEGACY_HANDOVER_META_ACTOR_MISMATCH', retrySafe: false };
      }

      const recordJson = JSON.stringify(coreJourney);
      if (typeof recordJson !== 'string' || recordJson.length > 256_000) {
        return { ok: false, code: 'LEGACY_HANDOVER_CORE_RECORD_INVALID', retrySafe: false };
      }

      try {
        const results = await db.batch([
          db.prepare(`INSERT INTO core_v2_journeys
            (journey_id, actor_id, task_id, status, version, record_json, created_at, updated_at)
            SELECT ?, ?, ?, 'ACTIVE', 1, ?, ?, ?
            WHERE EXISTS (
              SELECT 1 FROM mrai_journey_state s
              WHERE s.phone_number=? AND s.journey_owner='LEGACY'
                AND s.updated_at=? AND s.state_json=?
            )
            AND EXISTS (
              SELECT 1 FROM whatsapp_inbound_events e
              WHERE e.provider=? AND e.message_id=? AND e.status='PROCESSING'
                AND e.processing_token=? AND e.identity_verified=1
                AND e.actor_id IN (?, ?, ?)
                AND (e.core_actor_id IS NULL OR e.core_actor_id=?)
            )`)
            .bind(coreJourney.journeyId, coreJourney.actorId, coreJourney.taskId,
              recordJson, now, now, legacyPhoneNumber, sourceVersion,
              sourcePayload, identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId),
          db.prepare(`SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('not-json', '
            SET journey_owner='CORE', updated_at=updated_at
            WHERE phone_number=? AND journey_owner='LEGACY'
              AND updated_at=? AND state_json=?
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )
              AND EXISTS (
                SELECT 1 FROM whatsapp_inbound_events e
                WHERE e.provider=? AND e.message_id=? AND e.status='PROCESSING'
                  AND e.processing_token=? AND e.identity_verified=1
                  AND e.actor_id IN (?, ?, ?)
                  AND (e.core_actor_id IS NULL OR e.core_actor_id=?)
              )`)
            .bind(legacyPhoneNumber, sourceVersion, sourcePayload,
              coreJourney.actorId, coreJourney.journeyId, recordJson,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId),
          db.prepare(`SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('not-json', '
            SET core_actor_id=?, core_message_hash=?, core_updated_at=?
            WHERE provider=? AND message_id=? AND status='PROCESSING'
              AND processing_token=? AND identity_verified=1
              AND actor_id IN (?, ?, ?)
              AND (core_actor_id IS NULL OR core_actor_id=?)
              AND EXISTS (
                SELECT 1 FROM mrai_journey_state s
                WHERE s.phone_number=? AND s.journey_owner='CORE'
                  AND s.updated_at=? AND s.state_json=?
              )
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )`)
            .bind(identity.actorId, messageHash, now,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId, legacyPhoneNumber, sourceVersion,
              sourcePayload, coreJourney.actorId, coreJourney.journeyId, recordJson),
          db.prepare(`SELECT CASE WHEN changes()=1 THEN 1 ELSE json_extract('not-json', '
          return {
            ok: true,
            outcome: 'LEGACY_OWNERSHIP_TRANSFERRED',
            actorId: identity.actorId,
            journeyId: coreJourney.journeyId,
            eventId: inboundClaim.eventId,
            writesPerformed: true
          };
        }
        return {
          ok: false,
          code: 'LEGACY_HANDOVER_CONFLICT',
          retrySafe: true,
          writesPerformed: false,
          statementChanges: changes
        };
      } catch (_) {
        // D1 batch is transactional: a statement error rolls the batch back.
        return { ok: false, code: 'LEGACY_HANDOVER_TRANSACTION_FAILED', retrySafe: true, writesPerformed: false };
      }
    }
  });
}
) END AS handover_guard`),
          db.prepare(`UPDATE mrai_journey_state
            SET journey_owner='CORE', updated_at=updated_at
            WHERE phone_number=? AND journey_owner='LEGACY'
              AND updated_at=? AND state_json=?
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )
              AND EXISTS (
                SELECT 1 FROM whatsapp_inbound_events e
                WHERE e.provider=? AND e.message_id=? AND e.status='PROCESSING'
                  AND e.processing_token=? AND e.identity_verified=1
                  AND e.actor_id IN (?, ?, ?)
                  AND (e.core_actor_id IS NULL OR e.core_actor_id=?)
              )`)
            .bind(legacyPhoneNumber, sourceVersion, sourcePayload,
              coreJourney.actorId, coreJourney.journeyId, recordJson,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId),
          db.prepare(`UPDATE whatsapp_inbound_events
            SET core_actor_id=?, core_message_hash=?, core_updated_at=?
            WHERE provider=? AND message_id=? AND status='PROCESSING'
              AND processing_token=? AND identity_verified=1
              AND actor_id IN (?, ?, ?)
              AND (core_actor_id IS NULL OR core_actor_id=?)
              AND EXISTS (
                SELECT 1 FROM mrai_journey_state s
                WHERE s.phone_number=? AND s.journey_owner='CORE'
                  AND s.updated_at=? AND s.state_json=?
              )
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )`)
            .bind(identity.actorId, messageHash, now,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId, legacyPhoneNumber, sourceVersion,
              sourcePayload, coreJourney.actorId, coreJourney.journeyId, recordJson)
        ]);

        const changes = results.map((result) => Number(result?.meta?.changes || 0));
        if (changes.every((count) => count === 1)) {
          return {
            ok: true,
            outcome: 'LEGACY_OWNERSHIP_TRANSFERRED',
            actorId: identity.actorId,
            journeyId: coreJourney.journeyId,
            eventId: inboundClaim.eventId,
            writesPerformed: true
          };
        }
        return {
          ok: false,
          code: 'LEGACY_HANDOVER_CONFLICT',
          retrySafe: true,
          writesPerformed: false,
          statementChanges: changes
        };
      } catch (_) {
        // D1 batch is transactional: a statement error rolls the batch back.
        return { ok: false, code: 'LEGACY_HANDOVER_TRANSACTION_FAILED', retrySafe: true, writesPerformed: false };
      }
    }
  });
}
) END AS handover_guard`),
          db.prepare(`UPDATE whatsapp_inbound_events
            SET core_actor_id=?, core_message_hash=?, core_updated_at=?
            WHERE provider=? AND message_id=? AND status='PROCESSING'
              AND processing_token=? AND identity_verified=1
              AND actor_id IN (?, ?, ?)
              AND (core_actor_id IS NULL OR core_actor_id=?)
              AND EXISTS (
                SELECT 1 FROM mrai_journey_state s
                WHERE s.phone_number=? AND s.journey_owner='CORE'
                  AND s.updated_at=? AND s.state_json=?
              )
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )`)
            .bind(identity.actorId, messageHash, now,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId, legacyPhoneNumber, sourceVersion,
              sourcePayload, coreJourney.actorId, coreJourney.journeyId, recordJson)
        ]);

        const changes = results.map((result) => Number(result?.meta?.changes || 0));
        if (changes.every((count) => count === 1)) {
          return {
            ok: true,
            outcome: 'LEGACY_OWNERSHIP_TRANSFERRED',
            actorId: identity.actorId,
            journeyId: coreJourney.journeyId,
            eventId: inboundClaim.eventId,
            writesPerformed: true
          };
        }
        return {
          ok: false,
          code: 'LEGACY_HANDOVER_CONFLICT',
          retrySafe: true,
          writesPerformed: false,
          statementChanges: changes
        };
      } catch (_) {
        // D1 batch is transactional: a statement error rolls the batch back.
        return { ok: false, code: 'LEGACY_HANDOVER_TRANSACTION_FAILED', retrySafe: true, writesPerformed: false };
      }
    }
  });
}
) END AS handover_guard`),
          db.prepare(`UPDATE mrai_journey_state
            SET journey_owner='CORE', updated_at=updated_at
            WHERE phone_number=? AND journey_owner='LEGACY'
              AND updated_at=? AND state_json=?
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )
              AND EXISTS (
                SELECT 1 FROM whatsapp_inbound_events e
                WHERE e.provider=? AND e.message_id=? AND e.status='PROCESSING'
                  AND e.processing_token=? AND e.identity_verified=1
                  AND e.actor_id IN (?, ?, ?)
                  AND (e.core_actor_id IS NULL OR e.core_actor_id=?)
              )`)
            .bind(legacyPhoneNumber, sourceVersion, sourcePayload,
              coreJourney.actorId, coreJourney.journeyId, recordJson,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId),
          db.prepare(`UPDATE whatsapp_inbound_events
            SET core_actor_id=?, core_message_hash=?, core_updated_at=?
            WHERE provider=? AND message_id=? AND status='PROCESSING'
              AND processing_token=? AND identity_verified=1
              AND actor_id IN (?, ?, ?)
              AND (core_actor_id IS NULL OR core_actor_id=?)
              AND EXISTS (
                SELECT 1 FROM mrai_journey_state s
                WHERE s.phone_number=? AND s.journey_owner='CORE'
                  AND s.updated_at=? AND s.state_json=?
              )
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )`)
            .bind(identity.actorId, messageHash, now,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId, legacyPhoneNumber, sourceVersion,
              sourcePayload, coreJourney.actorId, coreJourney.journeyId, recordJson)
        ]);

        const changes = results.map((result) => Number(result?.meta?.changes || 0));
        if (changes.every((count) => count === 1)) {
          return {
            ok: true,
            outcome: 'LEGACY_OWNERSHIP_TRANSFERRED',
            actorId: identity.actorId,
            journeyId: coreJourney.journeyId,
            eventId: inboundClaim.eventId,
            writesPerformed: true
          };
        }
        return {
          ok: false,
          code: 'LEGACY_HANDOVER_CONFLICT',
          retrySafe: true,
          writesPerformed: false,
          statementChanges: changes
        };
      } catch (_) {
        // D1 batch is transactional: a statement error rolls the batch back.
        return { ok: false, code: 'LEGACY_HANDOVER_TRANSACTION_FAILED', retrySafe: true, writesPerformed: false };
      }
    }
  });
}
) END AS handover_guard`)
        ]);

        const changes = [0, 2, 4].map((index) => Number(results?.[index]?.meta?.changes || 0));
        if (changes.every((count) => count === 1)) {
          return {
            ok: true,
            outcome: 'LEGACY_OWNERSHIP_TRANSFERRED',
            actorId: identity.actorId,
            journeyId: coreJourney.journeyId,
            eventId: inboundClaim.eventId,
            writesPerformed: true
          };
        }
        return {
          ok: false,
          code: 'LEGACY_HANDOVER_CONFLICT',
          retrySafe: true,
          writesPerformed: false,
          statementChanges: changes
        };
      } catch (_) {
        // D1 batch is transactional: a statement error rolls the batch back.
        return { ok: false, code: 'LEGACY_HANDOVER_TRANSACTION_FAILED', retrySafe: true, writesPerformed: false };
      }
    }
  });
}
) END AS handover_guard`),
          db.prepare(`UPDATE mrai_journey_state
            SET journey_owner='CORE', updated_at=updated_at
            WHERE phone_number=? AND journey_owner='LEGACY'
              AND updated_at=? AND state_json=?
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )
              AND EXISTS (
                SELECT 1 FROM whatsapp_inbound_events e
                WHERE e.provider=? AND e.message_id=? AND e.status='PROCESSING'
                  AND e.processing_token=? AND e.identity_verified=1
                  AND e.actor_id IN (?, ?, ?)
                  AND (e.core_actor_id IS NULL OR e.core_actor_id=?)
              )`)
            .bind(legacyPhoneNumber, sourceVersion, sourcePayload,
              coreJourney.actorId, coreJourney.journeyId, recordJson,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId),
          db.prepare(`UPDATE whatsapp_inbound_events
            SET core_actor_id=?, core_message_hash=?, core_updated_at=?
            WHERE provider=? AND message_id=? AND status='PROCESSING'
              AND processing_token=? AND identity_verified=1
              AND actor_id IN (?, ?, ?)
              AND (core_actor_id IS NULL OR core_actor_id=?)
              AND EXISTS (
                SELECT 1 FROM mrai_journey_state s
                WHERE s.phone_number=? AND s.journey_owner='CORE'
                  AND s.updated_at=? AND s.state_json=?
              )
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )`)
            .bind(identity.actorId, messageHash, now,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId, legacyPhoneNumber, sourceVersion,
              sourcePayload, coreJourney.actorId, coreJourney.journeyId, recordJson)
        ]);

        const changes = results.map((result) => Number(result?.meta?.changes || 0));
        if (changes.every((count) => count === 1)) {
          return {
            ok: true,
            outcome: 'LEGACY_OWNERSHIP_TRANSFERRED',
            actorId: identity.actorId,
            journeyId: coreJourney.journeyId,
            eventId: inboundClaim.eventId,
            writesPerformed: true
          };
        }
        return {
          ok: false,
          code: 'LEGACY_HANDOVER_CONFLICT',
          retrySafe: true,
          writesPerformed: false,
          statementChanges: changes
        };
      } catch (_) {
        // D1 batch is transactional: a statement error rolls the batch back.
        return { ok: false, code: 'LEGACY_HANDOVER_TRANSACTION_FAILED', retrySafe: true, writesPerformed: false };
      }
    }
  });
}
) END AS handover_guard`),
          db.prepare(`UPDATE whatsapp_inbound_events
            SET core_actor_id=?, core_message_hash=?, core_updated_at=?
            WHERE provider=? AND message_id=? AND status='PROCESSING'
              AND processing_token=? AND identity_verified=1
              AND actor_id IN (?, ?, ?)
              AND (core_actor_id IS NULL OR core_actor_id=?)
              AND EXISTS (
                SELECT 1 FROM mrai_journey_state s
                WHERE s.phone_number=? AND s.journey_owner='CORE'
                  AND s.updated_at=? AND s.state_json=?
              )
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )`)
            .bind(identity.actorId, messageHash, now,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId, legacyPhoneNumber, sourceVersion,
              sourcePayload, coreJourney.actorId, coreJourney.journeyId, recordJson)
        ]);

        const changes = results.map((result) => Number(result?.meta?.changes || 0));
        if (changes.every((count) => count === 1)) {
          return {
            ok: true,
            outcome: 'LEGACY_OWNERSHIP_TRANSFERRED',
            actorId: identity.actorId,
            journeyId: coreJourney.journeyId,
            eventId: inboundClaim.eventId,
            writesPerformed: true
          };
        }
        return {
          ok: false,
          code: 'LEGACY_HANDOVER_CONFLICT',
          retrySafe: true,
          writesPerformed: false,
          statementChanges: changes
        };
      } catch (_) {
        // D1 batch is transactional: a statement error rolls the batch back.
        return { ok: false, code: 'LEGACY_HANDOVER_TRANSACTION_FAILED', retrySafe: true, writesPerformed: false };
      }
    }
  });
}
) END AS handover_guard`),
          db.prepare(`UPDATE mrai_journey_state
            SET journey_owner='CORE', updated_at=updated_at
            WHERE phone_number=? AND journey_owner='LEGACY'
              AND updated_at=? AND state_json=?
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )
              AND EXISTS (
                SELECT 1 FROM whatsapp_inbound_events e
                WHERE e.provider=? AND e.message_id=? AND e.status='PROCESSING'
                  AND e.processing_token=? AND e.identity_verified=1
                  AND e.actor_id IN (?, ?, ?)
                  AND (e.core_actor_id IS NULL OR e.core_actor_id=?)
              )`)
            .bind(legacyPhoneNumber, sourceVersion, sourcePayload,
              coreJourney.actorId, coreJourney.journeyId, recordJson,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId),
          db.prepare(`UPDATE whatsapp_inbound_events
            SET core_actor_id=?, core_message_hash=?, core_updated_at=?
            WHERE provider=? AND message_id=? AND status='PROCESSING'
              AND processing_token=? AND identity_verified=1
              AND actor_id IN (?, ?, ?)
              AND (core_actor_id IS NULL OR core_actor_id=?)
              AND EXISTS (
                SELECT 1 FROM mrai_journey_state s
                WHERE s.phone_number=? AND s.journey_owner='CORE'
                  AND s.updated_at=? AND s.state_json=?
              )
              AND EXISTS (
                SELECT 1 FROM core_v2_journeys j
                WHERE j.actor_id=? AND j.journey_id=? AND j.record_json=?
              )`)
            .bind(identity.actorId, messageHash, now,
              identity.provider, messageId, inboundClaim.fencingToken,
              ...senders, identity.actorId, legacyPhoneNumber, sourceVersion,
              sourcePayload, coreJourney.actorId, coreJourney.journeyId, recordJson)
        ]);

        const changes = results.map((result) => Number(result?.meta?.changes || 0));
        if (changes.every((count) => count === 1)) {
          return {
            ok: true,
            outcome: 'LEGACY_OWNERSHIP_TRANSFERRED',
            actorId: identity.actorId,
            journeyId: coreJourney.journeyId,
            eventId: inboundClaim.eventId,
            writesPerformed: true
          };
        }
        return {
          ok: false,
          code: 'LEGACY_HANDOVER_CONFLICT',
          retrySafe: true,
          writesPerformed: false,
          statementChanges: changes
        };
      } catch (_) {
        // D1 batch is transactional: a statement error rolls the batch back.
        return { ok: false, code: 'LEGACY_HANDOVER_TRANSACTION_FAILED', retrySafe: true, writesPerformed: false };
      }
    }
  });
}
