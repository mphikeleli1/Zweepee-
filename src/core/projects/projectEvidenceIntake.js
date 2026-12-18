/**
 * Trusted project evidence intake orchestrator.
 *
 * Both object adapters must encrypt bytes at rest. The quarantine adapter must
 * target a private quarantine bucket; the final adapter targets the private
 * evidence bucket. Scanner is a trusted server-side integration, never caller input.
 * This module does not expose public URLs or accept object keys from users.
 */
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const CLASSIFICATIONS = new Set(['INTERNAL','CONFIDENTIAL','RESTRICTED']);
const TYPES = new Set(['application/pdf','image/jpeg','image/png','image/webp','text/plain','text/csv']);
const HASH = /^[a-f0-9]{64}$/;
const KINDS = new Set(['DOCUMENT','IMAGE','CERTIFICATE','INSPECTION','PHOTO','REPORT','RECEIPT','OTHER']);
function detectContentType(bytes, declaredType) {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return 'application/pdf';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP') return 'image/webp';
  try {
    const value = new TextDecoder('utf-8', { fatal:true }).decode(bytes);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) return null;
    if (declaredType === 'text/csv' && value.includes(',')) return 'text/csv';
    return 'text/plain';
  } catch (_) { return null; }
}
async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2,'0')).join('');
}

export function createProjectEvidenceIntake({
  ledger, quarantineStorage, finalStorage, scanner, authorize, registerEvidence = null, systemActorId, now = () => Date.now(), idFactory = () => crypto.randomUUID()
} = {}) {
  if (!ledger || typeof ledger.create !== 'function' || typeof ledger.transition !== 'function' || typeof ledger.get !== 'function') {
    throw new TypeError('A durable evidence ledger is required');
  }
  if (!quarantineStorage || typeof quarantineStorage.put !== 'function' || typeof quarantineStorage.get !== 'function' ||
      !finalStorage || typeof finalStorage.put !== 'function' || typeof finalStorage.get !== 'function') {
    throw new TypeError('Encrypted quarantine and final storage adapters are required');
  }
  if (!scanner || typeof scanner.scan !== 'function') throw new TypeError('A trusted malware scanner is required');
  if (typeof authorize !== 'function') throw new TypeError('A trusted evidence-upload authorization callback is required');
  if (registerEvidence != null && typeof registerEvidence !== 'function') throw new TypeError('Evidence registration must be a trusted callback');
  if (registerEvidence && typeof ledger.markRegistered !== 'function') throw new TypeError('Durable evidence registration status tracking is required');
  if (!ID.test(systemActorId || '')) throw new TypeError('A trusted system actor ID is required for automated lifecycle transitions');
  if (typeof now !== 'function' || typeof idFactory !== 'function') throw new TypeError('Trusted clock and ID factory are required');

  async function transition(record, next) {
    const timestamp = now();
    if (!Number.isSafeInteger(timestamp) || timestamp < 0) return { ok:false, code:'PROJECT_CLOCK_INVALID' };
    let result;
    try {
      result = await ledger.transition({
        evidenceId:record.evidenceId, projectId:record.projectId, workspaceId:record.workspaceId,
        expectedVersion:record.version, next, now:timestamp, actorId:systemActorId
      });
    } catch (_) {
      return { ok:false, code:'PROJECT_EVIDENCE_TRANSITION_UNCERTAIN', retrySafe:false };
    }
    if (!result || result.ok !== true) return result || { ok:false, code:'PROJECT_EVIDENCE_TRANSITION_UNCERTAIN', retrySafe:false };
    if (!result.record || result.record.evidenceId !== record.evidenceId || result.record.projectId !== record.projectId || result.record.workspaceId !== record.workspaceId || result.record.version !== record.version + 1 || result.record.status !== next.status) {
      return { ok:false, code:'PROJECT_EVIDENCE_TRANSITION_RESULT_INVALID', retrySafe:false };
    }
    return result;
  }

  return Object.freeze({
    async ingest({ actorId, workspaceId, projectId, classification='INTERNAL', bytes, contentType, title='Project evidence', kind=null, workItemId=null } = {}) {
      if (![actorId,workspaceId,projectId].every(v => ID.test(v || '')) ||
          !CLASSIFICATIONS.has(classification) || !TYPES.has(contentType) || typeof title !== 'string' || title.trim().length < 1 || title.trim().length > 240 || (kind != null && !KINDS.has(kind)) || (workItemId != null && !ID.test(workItemId)) ||
          !(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > 20*1024*1024 ||
          detectContentType(bytes, contentType) !== contentType) {
        return { ok:false, code:'PROJECT_EVIDENCE_UPLOAD_INVALID' };
      }
      let allowed = false;
      try {
        allowed = await authorize({ actorId, workspaceId, projectId, permission:'project.evidence.upload', classification }) === true;
      } catch (_) { allowed = false; }
      if (!allowed) return { ok:false, code:'PROJECT_EVIDENCE_UPLOAD_NOT_AUTHORIZED' };
      const evidenceId = idFactory();
      if (!ID.test(evidenceId || '')) return { ok:false, code:'PROJECT_EVIDENCE_ID_INVALID' };
      const createdAt = now();
      if (!Number.isSafeInteger(createdAt) || createdAt < 0) return { ok:false, code:'PROJECT_CLOCK_INVALID' };
      let created;
      try {
        created = await ledger.create({
          evidenceId, projectId, workspaceId, ownerActorId:actorId, classification,
          status:'INITIATED', version:1, registrationStatus:registerEvidence ? 'PENDING' : 'NOT_REQUIRED',
          registrationTitle:registerEvidence ? title.trim() : null,
          registrationKind:registerEvidence ? (kind || (contentType.startsWith('image/') ? 'IMAGE' : contentType === 'application/pdf' ? 'DOCUMENT' : 'REPORT')) : null,
          registrationWorkItemId:registerEvidence ? (workItemId || null) : null, createdAt, updatedAt:createdAt
        });
      } catch (_) {
        return { ok:false, code:'PROJECT_EVIDENCE_CREATE_UNCERTAIN', retrySafe:false, evidenceId };
      }
      if (!created || created.ok !== true || !created.record || created.record.evidenceId !== evidenceId || created.record.projectId !== projectId || created.record.workspaceId !== workspaceId || created.record.ownerActorId !== actorId || created.record.status !== 'INITIATED' || created.record.version !== 1 || (registerEvidence && (created.record.registrationStatus !== 'PENDING' || created.record.registrationTitle !== title.trim()))) {
        return { ok:false, code:created && created.code || 'PROJECT_EVIDENCE_CREATE_UNCERTAIN', retrySafe:false, evidenceId };
      }

      let staged;
      try { staged = await quarantineStorage.put({
        actorId, workspaceId, projectId, evidenceId, classification, bytes, contentType
      }); } catch (_) { staged = { ok:false, code:'PROJECT_EVIDENCE_QUARANTINE_FAILED' }; }
      if (!staged?.ok || !staged.evidence || !/^ev:[A-Za-z0-9_-]{16,128}$/.test(staged.evidence.storageRef || '') || !HASH.test(staged.evidence.sha256 || '') || staged.evidence.byteLength !== bytes.byteLength || staged.evidence.contentType !== contentType) {
        const rejected = await transition(created.record, { status:'REJECTED', rejectionCode:staged?.code || 'QUARANTINE_WRITE_FAILED' });
        if (rejected?.ok !== true) return { ok:false, code:'PROJECT_EVIDENCE_REJECTION_STATE_UNCERTAIN', retrySafe:false, evidenceId };
        return { ok:false, code:staged?.code || 'PROJECT_EVIDENCE_QUARANTINE_FAILED' };
      }
      const quarantined = await transition(created.record, { status:'QUARANTINED', quarantineRef:staged.evidence.storageRef });
      if (quarantined?.ok !== true || !quarantined.record) return { ok:false, code:'PROJECT_EVIDENCE_QUARANTINE_STATE_UNCERTAIN', retrySafe:false, evidenceId };
      let current = quarantined.record;

      const scanning = await transition(current, { status:'SCANNING' });
      if (!scanning.ok) return { ok:false, code:'PROJECT_EVIDENCE_SCAN_STATE_UNCERTAIN', retrySafe:false, evidenceId };
      current = scanning.record;

      let stagedRead;
      try { stagedRead = await quarantineStorage.get({
        actorId, workspaceId, projectId, evidenceId, classification,
        storageRef:current.quarantineRef, expectedSha256:staged.evidence.sha256
      }); } catch (_) { stagedRead = null; }
      if (!stagedRead?.ok || !(stagedRead.bytes instanceof Uint8Array) ||
          stagedRead.contentType !== contentType || stagedRead.byteLength !== bytes.byteLength ||
          stagedRead.sha256 !== staged.evidence.sha256 || await sha256(stagedRead.bytes) !== staged.evidence.sha256) {
        const reset = await transition(current, { status:'QUARANTINED' });
        if (reset?.ok !== true) return { ok:false, code:'PROJECT_EVIDENCE_RECOVERY_STATE_UNCERTAIN', retrySafe:false, evidenceId };
        return { ok:false, code:'PROJECT_EVIDENCE_QUARANTINE_READ_FAILED', retrySafe:true, evidenceId };
      }

      let verdict;
      try {
        verdict = await scanner.scan({
          bytes:stagedRead.bytes, contentType:stagedRead.contentType,
          sha256:stagedRead.sha256, evidenceId, projectId
        });
      } catch (_) {
        const reset = await transition(current, { status:'QUARANTINED' });
        if (reset?.ok !== true) return { ok:false, code:'PROJECT_EVIDENCE_RECOVERY_STATE_UNCERTAIN', retrySafe:false, evidenceId };
        return { ok:false, code:'PROJECT_EVIDENCE_SCANNER_UNAVAILABLE', retrySafe:true, evidenceId };
      }
      if (!verdict || verdict.clean !== true || typeof verdict.provider !== 'string' || !verdict.provider.trim()) {
        const rejected = await transition(current, {
          status:'REJECTED', scanProvider:typeof verdict?.provider === 'string' ? verdict.provider : 'unknown',
          scanResult:verdict?.clean === false ? 'MALICIOUS' : 'UNSCANNABLE',
          rejectionCode:verdict?.clean === false ? 'MALWARE_DETECTED' : 'SCAN_NOT_CLEAN'
        });
        return { ok:false, code:'PROJECT_EVIDENCE_REJECTED', evidenceId, stateRecorded:rejected?.ok === true, retrySafe:rejected?.ok !== true };
      }

      let promoted;
      try { promoted = await finalStorage.put({
        actorId, workspaceId, projectId, evidenceId, classification,
        bytes:stagedRead.bytes, contentType:stagedRead.contentType
      }); } catch (_) { promoted = null; }
      if (promoted?.ok !== true) {
        const reset = await transition(current, { status:'QUARANTINED' });
        if (reset?.ok !== true) return { ok:false, code:'PROJECT_EVIDENCE_RECOVERY_STATE_UNCERTAIN', retrySafe:false, evidenceId };
        return { ok:false, code:'PROJECT_EVIDENCE_PROMOTION_FAILED', retrySafe:true, evidenceId };
      }
      if (!promoted.evidence || !/^ev:[A-Za-z0-9_-]{16,128}$/.test(promoted.evidence.storageRef || '') ||
          promoted.evidence.sha256 !== stagedRead.sha256 || promoted.evidence.byteLength !== stagedRead.byteLength ||
          promoted.evidence.contentType !== stagedRead.contentType) {
        return { ok:false, code:'PROJECT_EVIDENCE_PROMOTION_INTEGRITY_MISMATCH', retrySafe:false, evidenceId };
      }
      let finalRead;
      try { finalRead = await finalStorage.get({
        actorId, workspaceId, projectId, evidenceId, classification,
        storageRef:promoted.evidence.storageRef, expectedSha256:promoted.evidence.sha256
      }); } catch (_) { finalRead = null; }
      if (!finalRead?.ok || !(finalRead.bytes instanceof Uint8Array) ||
          finalRead.contentType !== stagedRead.contentType || finalRead.sha256 !== stagedRead.sha256 ||
          finalRead.byteLength !== stagedRead.byteLength || await sha256(finalRead.bytes) !== stagedRead.sha256) {
        return { ok:false, code:'PROJECT_EVIDENCE_FINAL_READBACK_FAILED', retrySafe:false, evidenceId };
      }
      const available = await transition(current, {
        status:'AVAILABLE', storageRef:promoted.evidence.storageRef, sha256:promoted.evidence.sha256,
        contentType:promoted.evidence.contentType, byteLength:promoted.evidence.byteLength,
        scanProvider:verdict.provider, scanResult:'CLEAN'
      });
      if (!available.ok) {
        return { ok:false, code:'PROJECT_EVIDENCE_PERSISTENCE_UNCERTAIN', retrySafe:false, evidenceId };
      }
      const evidence = {
        evidenceId, projectId, classification, status:'AVAILABLE', version:available.record.version,
        sha256:available.record.sha256, contentType:available.record.contentType,
        byteLength:available.record.byteLength
      };
      if (registerEvidence) {
        const inferredKind = kind || (contentType.startsWith('image/') ? 'IMAGE' : contentType === 'application/pdf' ? 'DOCUMENT' : 'REPORT');
        let registered;
        try { registered = await registerEvidence({ actorId, projectId, evidenceId, commandId:'evidence-register-' + evidenceId, title:title.trim(), kind:inferredKind, workItemId }); }
        catch (_) { registered = { ok:false, code:'PROJECT_EVIDENCE_REGISTRATION_UNCERTAIN' }; }
        if (registered?.ok !== true) return { ok:false, code:'PROJECT_EVIDENCE_REGISTRATION_PENDING', retrySafe:true, evidence, registrationCode:registered?.code || 'PROJECT_EVIDENCE_REGISTRATION_UNCERTAIN' };
        let marked;
        try { marked = await ledger.markRegistered({ evidenceId, projectId, workspaceId }); } catch (_) { marked = null; }
        if (marked?.ok !== true) return { ok:false, code:'PROJECT_EVIDENCE_REGISTRATION_PENDING', retrySafe:true, evidence, registrationCode:marked?.code || 'PROJECT_EVIDENCE_REGISTRATION_STATE_UNCERTAIN' };
      }
      return { ok:true, evidence };
    }
  });
}
