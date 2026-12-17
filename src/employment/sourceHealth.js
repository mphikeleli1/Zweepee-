import { getEmploymentSourceNetwork } from './sourceRegistry.js';

const clean = (value) => typeof value === 'string' ? value.trim() : '';

function constantTimeEqual(a, b) {
  if (!a || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function sourceConfiguration(env = {}) {
  const hasDb = Boolean(env.DB?.prepare);
  const leverSites = clean(env.LEVER_JOB_SITES).split(',').map((item) => item.trim()).filter(Boolean);
  const greenhouseBoards = clean(env.GREENHOUSE_JOB_BOARDS).split(',').map((item) => item.trim()).filter(Boolean);
  return [
    {
      id: 'DPSA',
      taskName: 'official_dpsa_document_index',
      configured: hasDb && Boolean(env.SESSIONS_KV) && Boolean(env.AI),
      blockedReason: !hasDb || !env.SESSIONS_KV || !env.AI ? 'REQUIRED_BINDING_MISSING' : null
    },
    {
      id: 'GOVPOSTS',
      taskName: 'govposts_feed',
      configured: hasDb && env.GOVPOSTS_COMMERCIAL_PERMISSION === 'true',
      blockedReason: env.GOVPOSTS_COMMERCIAL_PERMISSION !== 'true' ? 'PERMISSION_REQUIRED' : (!hasDb ? 'D1_UNAVAILABLE' : null)
    },
    {
      id: 'ADZUNA',
      taskName: 'adzuna_feed',
      configured: hasDb && env.ADZUNA_COMMERCIAL_PERMISSION === 'true' && Boolean(clean(env.ADZUNA_APP_ID)) && Boolean(clean(env.ADZUNA_APP_KEY)),
      blockedReason: env.ADZUNA_COMMERCIAL_PERMISSION !== 'true' ? 'PERMISSION_REQUIRED' :
        (!clean(env.ADZUNA_APP_ID) || !clean(env.ADZUNA_APP_KEY) ? 'CREDENTIALS_MISSING' : (!hasDb ? 'D1_UNAVAILABLE' : null))
    },
    {
      id: 'LEVER',
      taskName: 'lever_feed',
      configured: hasDb && leverSites.length > 0,
      blockedReason: leverSites.length === 0 ? 'NO_EMPLOYER_BOARDS_CONFIGURED' : (!hasDb ? 'D1_UNAVAILABLE' : null)
    },
    {
      id: 'GREENHOUSE',
      taskName: 'greenhouse_feed',
      configured: hasDb && greenhouseBoards.length > 0,
      blockedReason: greenhouseBoards.length === 0 ? 'NO_EMPLOYER_BOARDS_CONFIGURED' : (!hasDb ? 'D1_UNAVAILABLE' : null)
    }
  ];
}

function freshnessState(config, latest, now, maxAgeMs) {
  if (!config.configured) {
    if (config.blockedReason === 'PERMISSION_REQUIRED') return 'BLOCKED_PERMISSION';
    return 'NOT_CONFIGURED';
  }
  if (!latest) return 'NOT_RUN';
  const age = Math.max(0, now - Number(latest.scheduled_at || 0));
  if (latest.status === 'RUNNING') return age > 30 * 60 * 1000 ? 'STALE' : 'RUNNING';
  if (latest.status === 'FAILED') return 'FAILED';
  if (latest.status !== 'SUCCEEDED') return 'UNKNOWN';
  return age > maxAgeMs ? 'STALE' : 'ACTIVE';
}

export async function getEmploymentSourceHealth({ request, env, now = Date.now(), maxAgeMs = 12 * 60 * 60 * 1000 }) {
  const adminToken = clean(env?.EMPLOYER_INTEGRATION_ADMIN_TOKEN);
  if (!adminToken) return { status: 503, body: { success: false, status: 'SOURCE_HEALTH_ADMIN_NOT_CONFIGURED' } };
  const supplied = clean(request?.headers?.get('authorization')).replace(/^Bearer\s+/i, '');
  if (!constantTimeEqual(supplied, adminToken)) {
    return { status: 401, body: { success: false, status: 'UNAUTHORISED' } };
  }
  if (!env?.DB?.prepare) return { status: 503, body: { success: false, status: 'D1_UNAVAILABLE' } };

  const configs = sourceConfiguration(env);
  let rows;
  try {
    const names = configs.map((item) => item.taskName);
    const placeholders = names.map(() => '?').join(', ');
    const result = await env.DB.prepare(`
      SELECT task_name, status, scheduled_at, started_at, finished_at, error_code, error_message, result_summary_json
      FROM scheduled_job_runs
      WHERE task_name IN (${placeholders})
      ORDER BY scheduled_at DESC
      LIMIT 100
    `).bind(...names).all();
    rows = Array.isArray(result?.results) ? result.results : [];
  } catch {
    return { status: 503, body: { success: false, status: 'SOURCE_HEALTH_HISTORY_UNAVAILABLE' } };
  }

  const latestByTask = new Map();
  for (const row of rows) {
    if (!latestByTask.has(row.task_name)) latestByTask.set(row.task_name, row);
  }
  const sources = configs.map((config) => {
    const latest = latestByTask.get(config.taskName) || null;
    const state = freshnessState(config, latest, now, maxAgeMs);
    let metrics = null;
    if (latest?.result_summary_json) {
      try {
        const parsed = JSON.parse(latest.result_summary_json);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) metrics = parsed;
      } catch { /* Ignore malformed legacy or manually edited summaries. */ }
    }
    return {
      source: config.id,
      taskName: config.taskName,
      state,
      configured: config.configured,
      configurationReason: config.blockedReason,
      lastAttemptAt: latest?.scheduled_at ?? null,
      lastFinishedAt: latest?.finished_at ?? null,
      lastRunStatus: latest?.status ?? null,
      lastErrorCode: latest?.error_code ?? null,
      lastError: latest?.status === 'FAILED' ? clean(latest.error_message).slice(0, 240) : null,
      lastMetrics: metrics
    };
  });
  return {
    status: 200,
    body: {
      success: true,
      generatedAt: now,
      freshnessWindowMs: maxAgeMs,
      sourceNetwork: getEmploymentSourceNetwork(),
      sources
    }
  };
}
