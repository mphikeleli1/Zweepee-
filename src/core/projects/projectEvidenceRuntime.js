/**
 * Composition root for the project evidence lifecycle.
 *
 * This factory is deliberately dependency-injected: no scanner, R2 bucket,
 * encryption secret, authority policy or system identity is invented here.
 * A Worker may expose these operations only after supplying trusted bindings.
 */
import { createD1ProjectEvidenceAuditStore } from './d1ProjectEvidenceAudit.js';
import { createD1ProjectEvidenceLedger } from './d1ProjectEvidenceLedger.js';
import { createProjectEvidenceStorage } from './projectEvidenceStorage.js';
import { createProjectEvidenceIntake } from './projectEvidenceIntake.js';
import { createProjectEvidenceDeletion } from './projectEvidenceDeletion.js';

export function createProjectEvidenceRuntime({
  db, encryptionSecret, quarantineBucket, evidenceBucket, scanner,
  applicationService, systemActorId, now = () => Date.now()
} = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A durable D1 database is required');
  if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) throw new TypeError('A dedicated evidence encryption secret is required');
  if (!quarantineBucket || typeof quarantineBucket.put !== 'function' || typeof quarantineBucket.get !== 'function' || typeof quarantineBucket.delete !== 'function') throw new TypeError('A private quarantine R2 bucket with delete support is required');
  if (!evidenceBucket || typeof evidenceBucket.put !== 'function' || typeof evidenceBucket.get !== 'function' || typeof evidenceBucket.delete !== 'function') throw new TypeError('A private evidence R2 bucket with delete support is required');
  if (!scanner || typeof scanner.scan !== 'function') throw new TypeError('A trusted malware scanner is required');
  if (!applicationService || typeof applicationService.authorizeEvidenceAction !== 'function' || typeof applicationService.authorizeEvidenceRecovery !== 'function' || typeof applicationService.finalizePendingEvidenceDeletion !== 'function' || typeof applicationService.readEvidenceAudit !== 'function' || typeof applicationService.registerAvailableEvidence !== 'function') throw new TypeError('The trusted project application service is required');
  if (!/^[A-Za-z0-9:_-]{1,128}$/.test(systemActorId || '')) throw new TypeError('A configured system actor identity is required');
  if (typeof now !== 'function') throw new TypeError('A trusted clock is required');

  const auditStore = createD1ProjectEvidenceAuditStore(db);
  const ledger = createD1ProjectEvidenceLedger(db, { auditStore });
  if (typeof ledger.listPendingRegistrations !== 'function' || typeof ledger.markRegistered !== 'function') throw new TypeError('Durable evidence registration recovery is required');
  const quarantineStorage = createProjectEvidenceStorage({ bucket:quarantineBucket, encryptionSecret });
  const finalStorage = createProjectEvidenceStorage({ bucket:evidenceBucket, encryptionSecret });
  const intake = createProjectEvidenceIntake({
    ledger, quarantineStorage, finalStorage, scanner,
    authorize:({ actorId, workspaceId, projectId, permission }) => applicationService.authorizeEvidenceAction({ actorId, workspaceId, projectId, permission }),
    registerEvidence: applicationService.registerAvailableEvidence,
    systemActorId, now
  });
  const deletion = createProjectEvidenceDeletion({
    ledger, quarantineStorage, finalStorage,
    authorize:({ actorId, workspaceId, projectId, permission }) => applicationService.authorizeEvidenceAction({ actorId, workspaceId, projectId, permission }),
    authorizeRecovery:({ actorId, workspaceId, projectId, evidenceId }) => applicationService.authorizeEvidenceRecovery({ actorId, workspaceId, projectId, evidenceId }),
    finalizeDeletion:({ projectId, evidenceId }) => applicationService.finalizePendingEvidenceDeletion({ actorId:systemActorId, projectId, evidenceId }),
    now
  });

  async function recoverPendingRegistrations({ limit = 50 } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) return { ok:false, code:'PROJECT_EVIDENCE_RECOVERY_INPUT_INVALID' };
    let pending;
    try { pending = await ledger.listPendingRegistrations({ limit }); }
    catch (_) { return { ok:false, code:'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE', retrySafe:true }; }
    if (pending?.ok !== true || !Array.isArray(pending.records)) return pending || { ok:false, code:'PROJECT_EVIDENCE_LEDGER_UNAVAILABLE', retrySafe:true };
    const results = [];
    for (const record of pending.records) {
      if (record.status !== 'AVAILABLE' || record.registrationStatus !== 'PENDING' ||
          !record.ownerActorId || !record.registrationTitle || !record.registrationKind) {
        results.push({ ok:false, code:'PROJECT_EVIDENCE_REGISTRATION_METADATA_INVALID', evidenceId:record.evidenceId });
        continue;
      }
      let registered;
      try {
        // Resume only the original uploader's already-authorized registration
        // intent. The application service rechecks current project.read and
        // project.evidence.register grants before changing the aggregate.
        registered = await applicationService.registerAvailableEvidence({
          actorId:record.ownerActorId, projectId:record.projectId, evidenceId:record.evidenceId,
          commandId:'evidence-register-' + record.evidenceId, title:record.registrationTitle,
          kind:record.registrationKind, workItemId:record.registrationWorkItemId || null
        });
      } catch (_) { registered = { ok:false, code:'PROJECT_EVIDENCE_REGISTRATION_UNCERTAIN' }; }
      if (registered?.ok !== true) {
        results.push({ ok:false, code:registered?.code || 'PROJECT_EVIDENCE_REGISTRATION_PENDING', evidenceId:record.evidenceId });
        continue;
      }
      let marked;
      try { marked = await ledger.markRegistered({ evidenceId:record.evidenceId, projectId:record.projectId, workspaceId:record.workspaceId }); }
      catch (_) { marked = null; }
      results.push(marked?.ok === true
        ? { ok:true, evidenceId:record.evidenceId, status:'REGISTERED' }
        : { ok:false, code:marked?.code || 'PROJECT_EVIDENCE_REGISTRATION_STATE_UNCERTAIN', evidenceId:record.evidenceId });
    }
    return { ok:true, processed:results.length, registered:results.filter(item=>item.ok).length, results };
  }

  return Object.freeze({
    ingest: intake.ingest,
    requestDeletion: deletion.requestScoped,
    retryDeletion: deletion.retry,
    recoverPendingDeletions: deletion.recoverPending,
    readAudit: applicationService.readEvidenceAudit,
    registerAvailable: applicationService.registerAvailableEvidence,
    recoverPendingRegistrations
  });
}
