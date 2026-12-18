/**
 * Only a validated Core CV/job intent may authorize the legacy CV document
 * intake path. A file attachment by itself is not permission to store it as a
 * candidate document.
 */
export function isCoreAuthorizedCvDocumentIntake(result) {
  if (result?.ok !== true || !Array.isArray(result?.interpretation?.tasks)) return false;
  return result.interpretation.tasks.some(task =>
    ['CV_REQUEST', 'JOB_SEEKING'].includes(task?.intent) &&
    Number.isFinite(task?.confidence) && task.confidence >= 0.6
  );
}
