const MAX_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function validText(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
}

function encodeBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * D1-backed, actor-scoped client intake bearer tokens.
 * Only a SHA-256 digest is persisted. The raw token is returned once to the
 * authenticated professional and must never be logged or stored in work records.
 */
export function createProfessionalClientIntakeTokenStore({ db, now = () => Date.now(), random = (bytes) => crypto.getRandomValues(bytes) } = {}) {
  if (!db?.prepare) throw new TypeError('PROFESSIONAL_CLIENT_INTAKE_D1_REQUIRED');

  return Object.freeze({
    async issue({ actorId, workTaskId, clientRef, engagementId, ttlMs = DEFAULT_TTL_MS, maxSubmissions = 1 } = {}) {
      if (!validText(actorId, 160) || !validText(workTaskId, 180) ||
          !validText(clientRef, 180) || !validText(engagementId, 180) ||
          !Number.isSafeInteger(ttlMs) || ttlMs < 60_000 || ttlMs > MAX_TTL_MS ||
          !Number.isSafeInteger(maxSubmissions) || maxSubmissions < 1 || maxSubmissions > 10) {
        return { ok: false, code: 'PROFESSIONAL_CLIENT_INTAKE_TOKEN_INPUT_INVALID' };
      }
      const bytes = random(new Uint8Array(32));
      if (!(bytes instanceof Uint8Array) || bytes.length !== 32) {
        return { ok: false, code: 'PROFESSIONAL_CLIENT_INTAKE_TOKEN_RANDOM_FAILED' };
      }
      const token = encodeBase64Url(bytes);
      const tokenHash = await hashToken(token);
      const createdAt = now();
      const expiresAt = createdAt + ttlMs;
      await db.prepare(`INSERT INTO mrai_professional_client_intake_tokens
        (token_hash, actor_id, work_task_id, client_ref, engagement_id,
         expires_at, max_submissions, submission_count, revoked_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`)
        .bind(tokenHash, actorId.trim(), workTaskId.trim(), clientRef.trim(),
          engagementId.trim(), expiresAt, maxSubmissions, createdAt).run();
      return {
        ok: true, token, expiresAt, maxSubmissions,
        submissionLimit: maxSubmissions
      };
    },

    async claim({ token, now: claimTime = now() } = {}) {
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(token) ||
          !Number.isSafeInteger(claimTime)) {
        return { ok: false, code: 'PROFESSIONAL_CLIENT_INTAKE_TOKEN_INVALID' };
      }
      const tokenHash = await hashToken(token);
      const result = await db.prepare(`UPDATE mrai_professional_client_intake_tokens
        SET submission_count = submission_count + 1
        WHERE token_hash = ? AND expires_at > ? AND revoked_at IS NULL
          AND submission_count < max_submissions
        RETURNING actor_id, work_task_id, client_ref, engagement_id,
                  expires_at, submission_count, max_submissions`)
        .bind(tokenHash, claimTime).first();
      if (!result) return { ok: false, code: 'PROFESSIONAL_CLIENT_INTAKE_TOKEN_EXPIRED_INVALID_OR_USED' };
      return {
        ok: true,
        intake: {
          actorId: result.actor_id,
          workTaskId: result.work_task_id,
          clientRef: result.client_ref,
          engagementId: result.engagement_id,
          expiresAt: result.expires_at,
          submissionCount: result.submission_count,
          maxSubmissions: result.max_submissions
        }
      };
    },

    async revokeForWork({ actorId, workTaskId } = {}) {
      if (!validText(actorId, 160) || !validText(workTaskId, 180)) {
        return { ok: false, code: 'PROFESSIONAL_CLIENT_INTAKE_REVOKE_INPUT_INVALID' };
      }
      const result = await db.prepare(`UPDATE mrai_professional_client_intake_tokens
        SET revoked_at = ?
        WHERE actor_id = ? AND work_task_id = ? AND revoked_at IS NULL`)
        .bind(now(), actorId.trim(), workTaskId.trim()).run();
      return { ok: true, revokedCount: Number(result?.meta?.changes || 0) };
    },

    async revoke({ actorId, token } = {}) {
      if (!validText(actorId, 160) || typeof token !== 'string' ||
          !/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
        return { ok: false, code: 'PROFESSIONAL_CLIENT_INTAKE_REVOKE_INPUT_INVALID' };
      }
      const tokenHash = await hashToken(token);
      const result = await db.prepare(`UPDATE mrai_professional_client_intake_tokens
        SET revoked_at = ?
        WHERE token_hash = ? AND actor_id = ? AND revoked_at IS NULL`)
        .bind(now(), tokenHash, actorId.trim()).run();
      return Number(result?.meta?.changes || 0) === 1
        ? { ok: true, revoked: true }
        : { ok: false, code: 'PROFESSIONAL_CLIENT_INTAKE_TOKEN_NOT_FOUND' };
    }
  });
}
