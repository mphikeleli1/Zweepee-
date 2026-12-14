import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCandidateJourneyState, saveCandidateJourneyState,
  getCandidateIdentityIdForLegacyCandidate, CandidateIdentityJourneyKV
} from '../src/employment/candidateJourneyStore.js';

function fakeDb() {
  const identities = new Map([
    ['identity_candidate001', { identity_id: 'identity_candidate001', status: 'ACTIVE' }],
    ['identity_inactive001', { identity_id: 'identity_inactive001', status: 'DELETED' }]
  ]);
  const states = new Map();
  return {
    identities, states,
    prepare(sql) {
      return { bind(...values) {
        return {
          first: async () => {
            if (sql.includes('FROM employment_candidate_identities')) {
              if (sql.includes('legacy_candidate_id')) {
                return values[0] === 'candidate_legacy001'
                  ? { identity_id: 'identity_candidate001' } : null;
              }
              const row = identities.get(values[0]);
              return row?.status === 'ACTIVE' ? { identity_id: row.identity_id } : null;
            }
            if (sql.includes('FROM employment_candidate_journey_states')) {
              const row = states.get(values[0]);
              return row ? { ...row } : null;
            }
            return null;
          },
          run: async () => {
            if (sql.includes('INSERT INTO employment_candidate_journey_states')) {
              states.set(values[0], { identity_id: values[0], state_json: values[1], updated_at: values[2] });
            } else if (sql.includes('DELETE FROM employment_candidate_journey_states')) {
              const existed = states.delete(values[0]);
              return { meta: { changes: existed ? 1 : 0 } };
            }
            return { meta: { changes: 1 } };
          }
        };
      }};
    }
  };
}

test('candidate journey state is stored and restored by identity without a contact', async () => {
  const db = fakeDb();
  const state = { step: 'EXPERIENCE_SKILLS', data: { targetRole: 'Electrician' } };
  assert.equal((await saveCandidateJourneyState({ db, identityId: 'identity_candidate001', state, now: 100 })).success, true);
  const restored = await getCandidateJourneyState({ db, identityId: 'identity_candidate001' });
  assert.equal(restored.status, 'RESTORED');
  assert.deepEqual(restored.state, state);
  assert.equal(restored.updatedAt, 100);
});

test('new candidate identity starts with an empty journey and needs no phone or email', async () => {
  const result = await getCandidateJourneyState({ db: fakeDb(), identityId: 'identity_candidate001' });
  assert.equal(result.status, 'EMPTY');
  assert.deepEqual(result.state, { step: 'AWAITING_INTENT', data: {} });
});

test('identity-owned journey state rejects unknown, inactive and malformed identities', async () => {
  const db = fakeDb();
  assert.equal((await saveCandidateJourneyState({ db, identityId: 'identity_unknown001', state: { step: 'START', data: {} } })).status, 'CANDIDATE_NOT_FOUND');
  assert.equal((await getCandidateJourneyState({ db, identityId: 'identity_inactive001' })).status, 'CANDIDATE_NOT_FOUND');
  assert.equal((await saveCandidateJourneyState({ db, identityId: 'identity_candidate001', state: { data: {} } })).status, 'INVALID_STATE');
  assert.equal((await saveCandidateJourneyState({ db, identityId: 'identity_candidate001', state: { step: 'START', data: { blob: 'x'.repeat(140000) } } })).status, 'INVALID_STATE');
});

test('legacy candidates resolve through their migration link, not their phone number', async () => {
  const db = fakeDb();
  assert.deepEqual(await getCandidateIdentityIdForLegacyCandidate({ db, candidateId: 'candidate_legacy001' }), {
    success: true, status: 'IDENTITY_FOUND', identityId: 'identity_candidate001'
  });
  assert.equal((await getCandidateIdentityIdForLegacyCandidate({ db, candidateId: '27820000000' })).status, 'IDENTITY_NOT_FOUND');
});

test('KV adapter routes existing onboarding code through identity-owned D1 state only', async () => {
  const db = fakeDb();
  const kv = new CandidateIdentityJourneyKV(db);
  const key = 'job_onboard:identity_candidate001';
  await kv.put(key, JSON.stringify({ step: 'TARGET_ROLE', data: { locationAndTransport: 'Soweto' } }));
  assert.deepEqual(JSON.parse(await kv.get(key)), { step: 'TARGET_ROLE', data: { locationAndTransport: 'Soweto' } });
  assert.equal(await kv.get('job_onboard:27820000000'), null);
  await kv.delete(key);
  // Deleted state must read as absent so the onboarding engine starts a fresh journey.
  assert.equal(await kv.get(key), null);
});

test('KV adapter refuses to save identity state for unknown candidates or phone-number keys', async () => {
  const kv = new CandidateIdentityJourneyKV(fakeDb());
  await assert.rejects(() => kv.put('job_onboard:27820000000', JSON.stringify({ step: 'START', data: {} })));
  await assert.rejects(() => kv.put('job_onboard:identity_unknown001', JSON.stringify({ step: 'START', data: {} })));
});

test('KV adapter reports an empty identity journey as absent, not as saved progress', async () => {
  const kv = new CandidateIdentityJourneyKV(fakeDb());
  assert.equal(await kv.get('job_onboard:identity_candidate001'), null);
});
