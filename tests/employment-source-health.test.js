import test from 'node:test';
import assert from 'node:assert/strict';
import { getEmploymentSourceHealth } from '../src/employment/sourceHealth.js';

const adminToken = 'source-health-test-token';

function makeRequest(token = adminToken) {
  return new Request('https://example.test/api/v25/admin/employment/source-health', {
    headers: token ? { Authorization: 'Bearer ' + token } : {}
  });
}

function makeDb(rows = []) {
  let sql = '';
  let args = [];
  return {
    prepare(statement) {
      sql = statement;
      return {
        bind(...values) {
          args = values;
          return { all: async () => ({ results: rows }) };
        }
      };
    },
    inspect() { return { sql, args }; }
  };
}

test('employment source health requires configured admin authentication', async () => {
  const db = makeDb();
  const missing = await getEmploymentSourceHealth({
    request: makeRequest(),
    env: { DB: db }
  });
  assert.equal(missing.status, 503);
  assert.equal(missing.body.status, 'SOURCE_HEALTH_ADMIN_NOT_CONFIGURED');

  const denied = await getEmploymentSourceHealth({
    request: makeRequest('wrong-token'),
    env: { DB: db, EMPLOYER_INTEGRATION_ADMIN_TOKEN: adminToken }
  });
  assert.equal(denied.status, 401);
  assert.equal(denied.body.status, 'UNAUTHORISED');
});

test('employment source health reports provider configuration without exposing secrets', async () => {
  const db = makeDb([]);
  const result = await getEmploymentSourceHealth({
    request: makeRequest(),
    now: 1_800_000_000_000,
    env: {
      DB: db,
      SESSIONS_KV: {},
      AI: {},
      EMPLOYER_INTEGRATION_ADMIN_TOKEN: adminToken,
      GOVPOSTS_COMMERCIAL_PERMISSION: 'false',
      ADZUNA_COMMERCIAL_PERMISSION: 'true',
      ADZUNA_APP_ID: 'private-app-id',
      ADZUNA_APP_KEY: 'private-app-key',
      LEVER_JOB_SITES: 'exampleco:Example Co',
      GREENHOUSE_JOB_BOARDS: ''
    }
  });
  assert.equal(result.status, 200);
  const lanes = result.body.sourceNetwork;
  assert.deepEqual(lanes.map((lane) => lane.lane), [
    'GOVERNMENT_AND_PUBLIC_SERVICE', 'DIRECT_EMPLOYERS', 'RECRUITMENT_PLATFORMS',
    'JOB_BOARDS_AND_AGENCIES', 'EDUCATION_FUNDING_AND_FREE_TRAINING',
    'SCHOOL_ADMISSIONS_AND_PLACEMENT', 'SCHOOL_LEAVER_TRANSITIONS',
    'TERTIARY_ADMISSIONS_AND_STUDENT_LIFECYCLE', 'EARLY_CAREER_AND_SPECIALIST'
  ]);
  const allSources = lanes.flatMap((lane) => lane.sources);
  assert.equal(allSources.find((source) => source.id === 'ADZUNA').state, 'PERMISSION_GATED');
  assert.equal(allSources.find((source) => source.id === 'DPSA_CIRCULARS').state, 'INTEGRATED');
  assert.equal(allSources.find((source) => source.id === 'WORKDAY').state, 'PLANNED');
  for (const id of [
    'BURSARIES_AND_SCHOLARSHIPS', 'STUDY_GRANTS_AND_FINANCIAL_AID',
    'FREE_ONLINE_COURSES', 'FREE_VOCATIONAL_TRAINING', 'TVET_SETA_AND_PUBLIC_TRAINING'
  ]) assert.equal(allSources.find((source) => source.id === id).state, 'PLANNED');
  for (const id of [
    'PROVINCIAL_SCHOOL_ADMISSIONS', 'PUBLIC_HIGH_SCHOOL_ADMISSIONS',
    'INDEPENDENT_SCHOOL_ADMISSIONS', 'SCHOOL_ADMISSIONS_APPEALS',
    'SCHOOL_FEES_AND_ASSISTANCE', 'SCHOOL_ADMISSIONS_DOCUMENTS',
    'SCHOOL_TRANSFERS_AND_RELOCATIONS', 'SCHOOL_WAITLIST_AND_APPEALS',
    'SCHOOL_SUPPORT_SERVICES', 'GRADE_12_POSTSCHOOL_APPLICATIONS',
    'SCHOOL_LEAVER_BURSARIES', 'SCHOOL_LEAVER_TRAINING', 'SCHOOL_LEAVER_GAP_YEAR',
    'MATRIC_EXAM_AND_RESULTS', 'MATRIC_CERTIFICATE_SERVICES',
    'POSTSCHOOL_APPLICATION_TRACKING', 'UNIVERSITY_ADMISSIONS',
    'TVET_COLLEGE_ADMISSIONS', 'PRIVATE_COLLEGE_ADMISSIONS',
    'STUDENT_RESIDENCE_APPLICATIONS', 'STUDENT_REGISTRATION',
    'STUDENT_FINANCIAL_AID', 'STUDENT_APPLICATION_TRACKING'
  ]) assert.equal(allSources.find((source) => source.id === id).state, 'PLANNED');
  const bySource = Object.fromEntries(result.body.sources.map((item) => [item.source, item]));
  assert.equal(bySource.DPSA.state, 'NOT_RUN');
  assert.equal(bySource.GOVPOSTS.state, 'BLOCKED_PERMISSION');
  assert.equal(bySource.ADZUNA.state, 'NOT_RUN');
  assert.equal(bySource.LEVER.state, 'NOT_RUN');
  assert.equal(bySource.GREENHOUSE.state, 'NOT_CONFIGURED');
  assert.equal(JSON.stringify(result.body).includes('private-app-key'), false);
  assert.equal(db.inspect().args.length, 5);
  assert.match(db.inspect().sql, /FROM scheduled_job_runs/);
});

test('employment source health reports failed, active and stale scheduled sources', async () => {
  const now = 1_800_000_000_000;
  const rows = [
    { task_name: 'official_dpsa_document_index', status: 'SUCCEEDED', scheduled_at: now - 60_000, finished_at: now - 30_000 },
    { task_name: 'adzuna_feed', status: 'FAILED', scheduled_at: now - 60_000, finished_at: now - 30_000, error_code: 'PARTIAL_FEED_FAILURE', error_message: 'Provider unavailable', result_summary_json: JSON.stringify({ fetched: 8, stored: 6, errorCount: 2 }) },
    { task_name: 'lever_feed', status: 'SUCCEEDED', scheduled_at: now - 13 * 60 * 60 * 1000, finished_at: now - 13 * 60 * 60 * 1000 },
    { task_name: 'greenhouse_feed', status: 'RUNNING', scheduled_at: now - 31 * 60 * 1000 }
  ];
  const result = await getEmploymentSourceHealth({
    request: makeRequest(),
    now,
    env: {
      DB: makeDb(rows),
      SESSIONS_KV: {},
      AI: {},
      EMPLOYER_INTEGRATION_ADMIN_TOKEN: adminToken,
      GOVPOSTS_COMMERCIAL_PERMISSION: 'true',
      ADZUNA_COMMERCIAL_PERMISSION: 'true',
      ADZUNA_APP_ID: 'id',
      ADZUNA_APP_KEY: 'key',
      LEVER_JOB_SITES: 'exampleco:Example Co',
      GREENHOUSE_JOB_BOARDS: 'example-board:Example Board'
    }
  });
  const bySource = Object.fromEntries(result.body.sources.map((item) => [item.source, item]));
  assert.equal(bySource.DPSA.state, 'ACTIVE');
  assert.equal(bySource.ADZUNA.state, 'FAILED');
  assert.equal(bySource.ADZUNA.lastError, 'Provider unavailable');
  assert.deepEqual(bySource.ADZUNA.lastMetrics, { fetched: 8, stored: 6, errorCount: 2 });
  assert.equal(bySource.LEVER.state, 'STALE');
  assert.equal(bySource.GREENHOUSE.state, 'STALE');
});

test('employment source health returns a controlled error when history cannot be read', async () => {
  const result = await getEmploymentSourceHealth({
    request: makeRequest(),
    env: {
      DB: { prepare() { throw new Error('database unavailable'); } },
      EMPLOYER_INTEGRATION_ADMIN_TOKEN: adminToken
    }
  });
  assert.equal(result.status, 503);
  assert.equal(result.body.status, 'SOURCE_HEALTH_HISTORY_UNAVAILABLE');
});
