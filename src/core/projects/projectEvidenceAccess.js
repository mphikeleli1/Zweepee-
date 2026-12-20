/**
 * Classification-aware project evidence retrieval.
 * Storage references are obtained only from the authoritative project record;
 * callers cannot choose arbitrary object keys or weaken the classification.
 */
const ID = /^[A-Za-z0-9:_-]{1,128}$/;

export async function readProjectEvidence({
  actorId, project, evidenceId, authorize, storage
} = {}) {
  if (!ID.test(actorId || '') || !ID.test(evidenceId || '') ||
      !project || !ID.test(project.projectId || '') || !ID.test(project.workspaceId || '') ||
      typeof authorize !== 'function') {
    return { ok: false, code: 'PROJECT_EVIDENCE_READ_INVALID' };
  }
  if (!storage || typeof storage.get !== 'function') {
    return { ok: false, code: 'PROJECT_EVIDENCE_STORAGE_NOT_CONFIGURED' };
  }
  let allowed = false;
  try { allowed = await authorize('project.read') === true; }
  catch (_) { return { ok: false, code: 'PROJECT_AUTHORITY_CHECK_UNAVAILABLE', retrySafe: true }; }
  if (!allowed) return { ok: false, code: 'PROJECT_ACCESS_NOT_AUTHORIZED' };

  const evidence = (Array.isArray(project.evidenceRecords) ? project.evidenceRecords : [])
    .find(item => item?.evidenceId === evidenceId);
  if (!evidence) return { ok: false, code: 'PROJECT_EVIDENCE_NOT_FOUND' };

  const permission = evidence.classification === 'CONFIDENTIAL'
    ? 'project.evidence.read.confidential'
    : evidence.classification === 'RESTRICTED'
      ? 'project.evidence.read.restricted'
      : evidence.classification === 'INTERNAL'
        ? null : 'project.evidence.read.restricted';
  if (permission) {
    try { allowed = await authorize(permission) === true; }
    catch (_) { return { ok: false, code: 'PROJECT_AUTHORITY_CHECK_UNAVAILABLE', retrySafe: true }; }
    if (!allowed) return { ok: false, code: 'PROJECT_EVIDENCE_ACCESS_NOT_AUTHORIZED' };
  }

  const result = await storage.get({
    actorId, workspaceId: project.workspaceId, projectId: project.projectId,
    evidenceId: evidence.evidenceId, classification: evidence.classification,
    storageRef: evidence.storageRef, expectedSha256: evidence.sha256
  });
  if (!result?.ok) return result || { ok: false, code: 'PROJECT_EVIDENCE_READ_FAILED' };
  return {
    ok: true,
    evidence: {
      evidenceId: evidence.evidenceId,
      title: evidence.title,
      kind: evidence.kind,
      classification: evidence.classification,
      contentType: result.contentType,
      byteLength: result.byteLength,
      sha256: result.sha256,
      bytes: result.bytes
    }
  };
}
