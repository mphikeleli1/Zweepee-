/**
 * Actor-scoped, single-use approval for the exact candidate CV draft version.
 * Approval records use Core's shared approval store; task metadata remains the
 * authoritative pointer to the candidate-owned draft and its content hash.
 */
import { consumeApproval } from '../policy/approvalManager.js';

const PREFIX = 'core:v1:candidate-cv-approve:';
const fail = (code, extra = {}) => ({ ok:false, code, ...extra });

function readApprovalId(value) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return null;
  const id = value.slice(PREFIX.length);
  return /^[A-Za-z0-9_-]{16,128}$/.test(id) ? id : null;
}

export function createCandidateCvReviewButtonAdapter({
  db, approvalStore, taskStore, assertWriteOwnership = null
} = {}) {
  if (!db?.prepare || !approvalStore || typeof approvalStore.get !== 'function' ||
      typeof approvalStore.compareAndSwap !== 'function' ||
      !taskStore || typeof taskStore.get !== 'function' ||
      typeof taskStore.compareAndSwap !== 'function') {
    throw new TypeError('Candidate CV review requires the shared Core approval and task stores');
  }

  async function handle({ envelope, actorId, now = Date.now() } = {}) {
    const approvalId = readApprovalId(envelope?.content?.buttonId);
    if (!approvalId || envelope?.content?.type !== 'BUTTON' ||
        !['GREEN_API','META_WEBHOOK'].includes(envelope.provider) ||
        typeof envelope.eventId !== 'string' || !envelope.eventId ||
        typeof actorId !== 'string' || !actorId.trim() || envelope.actorId !== actorId ||
        !/^\d{7,15}$/.test(envelope.authenticatedRecipientPhone || '')) {
      return fail('CANDIDATE_CV_APPROVAL_BUTTON_INVALID');
    }
    const assertOwned = async () => {
      if (typeof assertWriteOwnership !== 'function') return false;
      try { await assertWriteOwnership(); return true; }
      catch (_) { return false; }
    };
    if (!await assertOwned()) return fail('WHATSAPP_SENDER_OWNERSHIP_LOST',{retrySafe:true});

    let approval;
    let task;
    try {
      approval = await approvalStore.get(actorId, approvalId);
      if (!approval || approval.actorId !== actorId || approval.approvalId !== approvalId ||
          approval.actionId !== 'candidate.cv.approve') return fail('CANDIDATE_CV_APPROVAL_NOT_FOUND');
      task = await taskStore.get(actorId, approval.taskId);
    } catch (_) {
      return fail('CANDIDATE_CV_APPROVAL_LOOKUP_FAILED',{retrySafe:true});
    }
    if (!task || task.actorId !== actorId || task.taskId !== approval.taskId ||
        task.status !== 'PREPARED' || task.preparedActionRef?.kind !== 'CANDIDATE_CV_DRAFT' ||
        task.preparedActionRef.approvalId !== approvalId ||
        task.preparedActionRef.cvSha256 !== approval.payloadHash ||
        task.preparedActionRef.cvSha256 !== approval.previewHash ||
        task.preparedActionRef.cvObjectKey !== approval.targetRef ||
        task.preparedActionRef.approvalStateVersion !== approval.stateVersion) {
      return fail('CANDIDATE_CV_APPROVAL_BINDING_MISMATCH');
    }
    let currentProfile;
    try {
      currentProfile = await db.prepare("SELECT c.updated_at,c.phone_number FROM employment_candidates c JOIN employment_candidate_identities i ON i.identity_id=? AND i.legacy_candidate_id=c.candidate_id AND i.status='ACTIVE' WHERE c.candidate_id=? AND c.status='ACTIVE' LIMIT 1")
        .bind(task.preparedActionRef.identityId,task.preparedActionRef.candidateId).first();
    } catch (_) { return fail('CANDIDATE_CV_PROFILE_REVISION_LOOKUP_FAILED',{retrySafe:true}); }
    if (!currentProfile ||
        String(currentProfile.phone_number || '').replace(/[^0-9]/g,'') !== envelope.authenticatedRecipientPhone) {
      return fail('CANDIDATE_CV_CANDIDATE_BINDING_MISMATCH');
    }
    if (!Number.isSafeInteger(Number(task.preparedActionRef.candidateProfileUpdatedAt)) ||
        Number(currentProfile.updated_at) !== Number(task.preparedActionRef.candidateProfileUpdatedAt)) {
      return fail('CANDIDATE_CV_VERSION_SUPERSEDED');
    }
    if (task.preparedActionRef.approvalStatus === 'APPROVED' &&
        task.preparedActionRef.candidateApprovedCvSha256 === approval.payloadHash) {
      return {ok:true,outcome:'CANDIDATE_CV_ALREADY_APPROVED',taskId:task.taskId,cvSha256:approval.payloadHash};
    }
    if (task.preparedActionRef.approvalStatus !== 'PENDING_CANDIDATE_REVIEW') {
      return fail('CANDIDATE_CV_NOT_AWAITING_REVIEW');
    }

    if (approval.status === 'PENDING') {
      // Revalidate the sender fence after all lookups and immediately before
      // consuming the single-use approval. The inbound lease may have expired
      // while D1 reads were in flight.
      if (!await assertOwned()) return fail('WHATSAPP_SENDER_OWNERSHIP_LOST',{retrySafe:true});
      const consumed = await consumeApproval(approvalStore,{
        actorId,approvalId,taskId:task.taskId,actionId:'candidate.cv.approve',
        targetRef:task.preparedActionRef.cvObjectKey,
        payloadHash:task.preparedActionRef.cvSha256,
        previewHash:task.preparedActionRef.cvSha256,
        stateVersion:task.preparedActionRef.approvalStateVersion
      },now);
      if (!consumed.ok) {
        if (consumed.code === 'APPROVAL_EXPIRED') {
          return {ok:true,outcome:'CANDIDATE_CV_REVIEW_EXPIRED',taskId:task.taskId,cvSha256:approval.payloadHash};
        }
        return consumed;
      }
      approval = consumed.approval;
    } else if (approval.status !== 'CONSUMED' || !Number.isSafeInteger(approval.consumedAt)) {
      return fail(approval.status === 'EXPIRED' ? 'CANDIDATE_CV_APPROVAL_EXPIRED' : 'CANDIDATE_CV_APPROVAL_NOT_ACTIONABLE');
    }

    if (!await assertOwned()) return fail('WHATSAPP_SENDER_OWNERSHIP_LOST',{retrySafe:true});
    const current = await taskStore.get(actorId,task.taskId);
    if (!current || current.version !== task.version ||
        current.preparedActionRef?.cvSha256 !== approval.payloadHash) {
      // A consumed approval is recoverable only against the same immutable CV version.
      if (current?.preparedActionRef?.approvalStatus === 'APPROVED' &&
          current.preparedActionRef?.candidateApprovedCvSha256 === approval.payloadHash) {
        return {ok:true,outcome:'CANDIDATE_CV_APPROVAL_RECOVERED',taskId:task.taskId,cvSha256:approval.payloadHash};
      }
      return fail('CANDIDATE_CV_APPROVAL_STATE_CHANGED',{retrySafe:true});
    }
    const next = {
      ...current,
      preparedActionRef: {
        ...current.preparedActionRef,
        approvalStatus:'APPROVED',
        candidateApprovedAt:now,
        candidateApprovalId:approvalId,
        candidateApprovedCvSha256:approval.payloadHash
      },
      version:current.version+1,
      updatedAt:now
    };
    try {
      const saved = await taskStore.compareAndSwap(actorId,task.taskId,current.version,current.status,next);
      if (!saved) {
        const latest = await taskStore.get(actorId,task.taskId);
        if (latest?.preparedActionRef?.approvalStatus === 'APPROVED' &&
            latest.preparedActionRef?.candidateApprovedCvSha256 === approval.payloadHash) {
          return {ok:true,outcome:'CANDIDATE_CV_APPROVAL_RECOVERED',taskId:task.taskId,cvSha256:approval.payloadHash};
        }
        return fail('CANDIDATE_CV_APPROVAL_STATE_SYNC_PENDING',{retrySafe:true});
      }
    } catch (_) {
      return fail('CANDIDATE_CV_APPROVAL_STATE_SYNC_PENDING',{retrySafe:true});
    }
    return {ok:true,outcome:'CANDIDATE_CV_APPROVED',taskId:task.taskId,cvSha256:approval.payloadHash};
  }

  return Object.freeze({handle,reconcile:handle});
}
