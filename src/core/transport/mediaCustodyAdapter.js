/**
 * Shared Core media-custody adapter.
 *
 * This is a deterministic custody boundary, not a document/image interpreter.
 * Provider URLs and credentials remain inside resolveProviderMedia; Core sees
 * only an opaque mediaRef and a bounded byte payload. Domain workflows must
 * supply an explicit purpose/category and consent authorizer.
 *
 * mediaCustodyStore is deliberately an idempotent abstraction: putOnce must
 * atomically bind (provider,eventId,actorId) to one private object, and
 * findBySourceEvent must recover that exact binding. A plain Vault put() is
 * not sufficient because a crash after object creation could duplicate files.
 */
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const MAX_MEDIA_REF = 1024;

async function sourceEventKey(provider, eventId, secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new TypeError('MEDIA_CUSTODY_KEY_REQUIRED');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey('raw', digest, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(provider + ':' + eventId)));
  return btoa(String.fromCharCode(...signed)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}

/** Adapt the existing encrypted Vault to the idempotent custody-store contract. */
export function createVaultMediaCustodyStore({ vaultStore, encryptionSecret } = {}) {
  if (typeof vaultStore?.put !== 'function' || typeof vaultStore?.findBySourceEvent !== 'function' ||
      typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
    throw new TypeError('ENCRYPTED_VAULT_MEDIA_STORE_REQUIRED');
  }
  return Object.freeze({
    async putOnce(input = {}) {
      const key = await sourceEventKey(input.provider, input.eventId, encryptionSecret);
      const description = 'Inbound media purpose: ' + String(input.purpose || '').slice(0, 96);
      const custody = {
        purpose: String(input.purpose || '').slice(0, 96),
        consentId: String(input.consentId || '').slice(0, 180),
        workflowRef: input.workflowRef || null,
        provider: input.provider
      };
      const saved = await vaultStore.put(input.actorId, {
        category: input.category,
        fileName: input.fileName,
        contentType: input.contentType,
        bytes: input.bytes,
        description,
        custody,
        sourceEventKey: key
      });
      if (!saved?.ok || !saved.item) return saved || { ok: false, code: 'VAULT_MEDIA_WRITE_FAILED' };
      if (saved.item.category !== input.category || saved.item.contentType !== input.contentType ||
          saved.item.fileName !== input.fileName || saved.item.description !== description ||
          saved.item.size !== input.bytes?.byteLength ||
          saved.item.custody?.purpose !== custody.purpose ||
          saved.item.custody?.consentId !== custody.consentId ||
          saved.item.custody?.workflowRef !== custody.workflowRef ||
          saved.item.custody?.provider !== custody.provider) {
        return { ok: false, code: 'MEDIA_CUSTODY_SOURCE_EVENT_CONFLICT' };
      }
      return {
        ok: true,
        replayed: saved.replayed === true,
        item: {
          itemRef: 'mrai-vault:' + saved.item.itemId,
          fileName: saved.item.fileName,
          contentType: saved.item.contentType,
          category: saved.item.category,
          size: saved.item.size,
          createdAt: saved.item.createdAt
        }
      };
    },
    async findBySourceEvent({ provider, eventId, actorId } = {}) {
      const key = await sourceEventKey(provider, eventId, encryptionSecret);
      const found = await vaultStore.findBySourceEvent(actorId, key);
      if (!found?.item) return { ok: true, item: null };
      return {
        ok: true,
        item: {
          itemRef: 'mrai-vault:' + found.item.itemId,
          fileName: found.item.fileName,
          contentType: found.item.contentType,
          category: found.item.category,
          size: found.item.size,
          createdAt: found.item.createdAt
        }
      };
    }
  });
}

const DOCUMENT_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown'
]);
const CATEGORIES = new Set(['CV', 'IDENTITY_DOCUMENT', 'QUALIFICATION', 'TRANSCRIPT', 'SCHOOL_RECORD', 'PROOF_OF_ADDRESS', 'CERTIFICATE', 'REFERENCE', 'APPLICATION_DOCUMENT', 'OTHER']);

function clean(value, max) {
  if (typeof value !== 'string') return '';
  const result = value.trim();
  return result && result.length <= max ? result : '';
}
function bytesOf(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}
function safeFileName(value) {
  const name = clean(value, 160);
  if (!name || name.includes('/') || name.includes(String.fromCharCode(92)) ||
      Array.from(name).some((char) => char.charCodeAt(0) < 32)) return '';
  return name;
}
function allowedMedia(type, mimeType, fileName) {
  const mime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  const ext = fileName.toLowerCase().split('.').pop();
  if (type === 'IMAGE') {
    return (mime === 'image/jpeg' && ['jpg', 'jpeg'].includes(ext)) ||
      (mime === 'image/png' && ext === 'png');
  }
  if (type === 'DOCUMENT') {
    return DOCUMENT_TYPES.has(mime) &&
      ((mime === 'application/pdf' && ext === 'pdf') ||
       (mime === 'application/msword' && ext === 'doc') ||
       (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && ext === 'docx') ||
       (mime === 'text/plain' && ext === 'txt') ||
       (mime === 'text/markdown' && ext === 'md'));
  }
  return false;
}

/**
 * Dependencies are supplied by the authenticated Worker/Core bridge:
 * - resolveProviderMedia: provider-specific download, URL allowlisting,
 *   redirect rejection and bounded streaming; returns {bytes,mimeType,fileName}.
 * - authorizeConsent: verifies a recorded, event-bound permission for this
 *   actor and purpose. A truthy boolean is intentionally insufficient.
 * - mediaCustodyStore: private encrypted storage with atomic source-event
 *   idempotency and lookup. It must not expose public object URLs.
 * - assertWriteOwnership: verifies the active sender fence before each write.
 * - resolvePurpose: maps the verified workflow context to an explicit purpose
 *   and vault category. No purpose is inferred from a filename or caption.
 */
export function createCoreMediaCustodyAdapter({
  resolveProviderMedia,
  authorizeConsent,
  mediaCustodyStore,
  assertWriteOwnership,
  resolvePurpose
} = {}) {
  if (typeof resolveProviderMedia !== 'function' ||
      typeof authorizeConsent !== 'function' ||
      typeof resolvePurpose !== 'function' ||
      typeof assertWriteOwnership !== 'function' ||
      typeof mediaCustodyStore?.putOnce !== 'function' ||
      typeof mediaCustodyStore?.findBySourceEvent !== 'function') {
    throw new TypeError('CORE_MEDIA_CUSTODY_DEPENDENCIES_REQUIRED');
  }

  async function reconcile({ envelope, actorId, provider, eventId, previousResult } = {}) {
    if (!envelope || !['DOCUMENT', 'IMAGE'].includes(envelope.content?.type) ||
        envelope.actorId !== actorId || envelope.provider !== provider || envelope.eventId !== eventId) {
      return fail('MEDIA_CUSTODY_RECONCILIATION_IDENTITY_MISMATCH');
    }
    const existing = await mediaCustodyStore.findBySourceEvent({ provider, eventId, actorId });
    if (!existing?.ok) return fail('MEDIA_CUSTODY_RECONCILIATION_LOOKUP_PENDING', { retrySafe: true });
    if (!existing.item) {
      // Never download/store again after an uncertain write. A workflow-specific
      // operator or user retry must create a new inbound event.
      return fail('MEDIA_CUSTODY_OUTCOME_UNRESOLVED', {
        retrySafe: false,
        previousCode: clean(previousResult?.code, 96) || 'UNKNOWN'
      });
    }
    return {
      ok: true,
      code: 'MEDIA_CUSTODY_RECOVERED',
      item: existing.item,
      replayed: true
    };
  }

  async function handle({ envelope, actorId, provider, eventId } = {}) {
    const content = envelope?.content;
    if (!envelope || !['DOCUMENT', 'IMAGE'].includes(content?.type) ||
        envelope.actorId !== actorId || envelope.provider !== provider || envelope.eventId !== eventId ||
        !clean(actorId, 128) || !clean(provider, 32) || !clean(eventId, 256)) {
      return fail('MEDIA_CUSTODY_EVENT_INVALID');
    }
    const mediaRef = clean(content.mediaRef, MAX_MEDIA_REF);
    if (!mediaRef) return fail('MEDIA_CUSTODY_REFERENCE_INVALID');
    let purpose;
    try { purpose = await resolvePurpose({ actorId, envelope }); }
    catch (_) { return fail('MEDIA_CUSTODY_WORKFLOW_PURPOSE_UNAVAILABLE'); }
    if (!purpose?.ok || !clean(purpose.purpose, 96) ||
        !CATEGORIES.has(String(purpose.category || '').toUpperCase())) {
      return fail('MEDIA_CUSTODY_WORKFLOW_PURPOSE_REQUIRED');
    }

    let consent;
    try {
      consent = await authorizeConsent({
        actorId, provider, eventId, purpose: purpose.purpose,
        workflowRef: clean(purpose.workflowRef, 180) || null
      });
    } catch (_) {
      return fail('MEDIA_CUSTODY_CONSENT_CHECK_UNAVAILABLE');
    }
    if (!consent?.ok || !clean(consent.consentId, 180)) {
      return fail('MEDIA_CUSTODY_EXPLICIT_CONSENT_REQUIRED');
    }

    try { await assertWriteOwnership(); }
    catch (_) { return fail('MEDIA_CUSTODY_OWNERSHIP_LOST', { retrySafe: true }); }

    let downloaded;
    try {
      downloaded = await resolveProviderMedia({
        provider, eventId, actorId, mediaRef,
        expectedType: content.type
      });
    } catch (_) {
      return fail('MEDIA_CUSTODY_DOWNLOAD_FAILED', { retrySafe: false });
    }
    const bytes = bytesOf(downloaded?.bytes);
    const mimeType = clean(downloaded?.mimeType, 128).toLowerCase().split(';')[0].trim();
    const fileName = safeFileName(downloaded?.fileName || content.fileName);
    if (!bytes?.length || bytes.byteLength > MAX_MEDIA_BYTES ||
        !fileName || !allowedMedia(content.type, mimeType, fileName)) {
      return fail('MEDIA_CUSTODY_FILE_VALIDATION_FAILED');
    }

    // Re-check the live owner fence immediately before the durable write.
    try { await assertWriteOwnership(); }
    catch (_) { return fail('MEDIA_CUSTODY_OWNERSHIP_LOST', { retrySafe: true }); }

    let saved;
    try {
      saved = await mediaCustodyStore.putOnce({
        provider, eventId, actorId,
        mediaType: content.type,
        purpose: purpose.purpose,
        category: String(purpose.category).toUpperCase(),
        workflowRef: clean(purpose.workflowRef, 180) || null,
        consentId: consent.consentId,
        fileName, contentType: mimeType, bytes
      });
    } catch (_) {
      return fail('MEDIA_CUSTODY_WRITE_UNCERTAIN', { retrySafe: true });
    }
    if (!saved?.ok || !saved.item) {
      return fail(saved?.code || 'MEDIA_CUSTODY_WRITE_FAILED', {
        retrySafe: saved?.retrySafe === true
      });
    }
    return {
      ok: true,
      code: 'MEDIA_CUSTODY_STORED',
      item: saved.item
    };
  }

  return Object.freeze({ handle, reconcile });
}
