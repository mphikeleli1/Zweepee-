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

  return Object.freeze({
    ingest: intake.ingest,
    requestDeletion: deletion.requestScoped,
    retryDeletion: deletion.retry,
    recoverPendingDeletions: deletion.recoverPending,
    readAudit: applicationService.readEvidenceAudit,
    registerAvailable: applicationService.registerAvailableEvidence
  });
}
