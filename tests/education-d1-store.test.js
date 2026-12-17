import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1EducationStore } from '../src/education/d1EducationStore.js';

const SECRET = 'test-only-education-encryption-secret-32-chars';

function memoryD1() {
  const profiles = new Map();
  const applications = new Map();
  return {
    profiles, applications,
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() {
          if (sql.includes('FROM education_profiles')) return profiles.get(values.join('|')) || null;
          if (sql.includes('FROM education_applications')) return applications.get(values.join('|')) || null;
          return null;
        },
        async all() {
          if (sql.includes('FROM education_profiles')) return { results: [...profiles.entries()].filter(([key]) => key.startsWith(values[0] + '|')).map(([key, row]) => ({ profile_id: key.split('|')[1], ...row })) };
          return { results: [] };
        },
        async run() {
          if (sql.includes('INSERT INTO education_profiles')) {
            const [owner, profileId, profileType, guardianId, record_ciphertext] = values;
            profiles.set(owner + '|' + profileId, { record_ciphertext, profile_type: profileType, guardian_profile_id: guardianId });
          } else if (sql.includes('INSERT INTO education_applications')) {
            const [owner, applicationId, subjectId, status, record_ciphertext] = values;
            applications.set(owner + '|' + applicationId, { subject_profile_id: subjectId, status, record_ciphertext, version: 1 });
          }
          if (sql.includes('UPDATE education_applications')) {\n            const [status, record_ciphertext, updated_at, owner, applicationId, expectedVersion] = values;\n            const key = owner + '|' + applicationId;\n            const row = applications.get(key);\n            if (!row || row.version !== expectedVersion) return { meta: { changes: 0 } };\n            applications.set(key, { ...row, status, record_ciphertext, updated_at, version: row.version + 1 });\n            return { meta: { changes: 1 } };\n          }\n          return { meta: { changes: 1 } };\n        }
      };
      return statement;
    }
  };
}

test('education profiles and applications are encrypted and owner-scoped', async () => {
  const db = memoryD1();
  const store = createD1EducationStore(db, SECRET);
  const guardian = await store.createProfile('actor-a', {
    profileId: 'guardian-1', profileType: 'PARENT_GUARDIAN', displayName: 'Parent'
  });
  assert.equal(guardian.ok, true);
  const learner = await store.createProfile('actor-a', {
    profileId: 'child-1', profileType: 'LEARNER', displayName: 'Child',
    guardianProfileId: 'guardian-1', guardianAuthorityConfirmed: true, guardianConsentAt: 1800000000000
  });
  assert.equal(learner.ok, true);
  const raw = db.profiles.get('actor-a|child-1').record_ciphertext;
  assert.match(raw, /^enc:v1:/);
  assert.equal(raw.includes('Child'), false);
  assert.equal(await store.getProfile('actor-b', 'child-1'), null);
  assert.equal((await store.getProfile('actor-a', 'child-1')).displayName, 'Child');

  const result = await store.createApplication('actor-a', {
    applicationId: 'app-1', ownerActorId: 'actor-a', subjectProfileId: 'child-1',
    providerId: 'prov', institutionId: 'school-1', applicationType: 'SCHOOL_ADMISSION',
    academicYear: 2027, createdAt: 1800000000000
  });
  assert.equal(result.ok, true);
  assert.match(db.applications.get('actor-a|app-1').record_ciphertext, /^enc:v1:/);
  assert.equal(await store.getApplication('actor-b', 'app-1'), null);
  assert.equal((await store.getApplication('actor-a', 'app-1')).subjectProfileId, 'child-1');\n  const reviewed = await store.transitionApplication('actor-a', 'app-1', 1, {\n    type: 'PREPARE_REVIEW', previewHash: 'preview-hash', now: 1800000001000\n  });\n  assert.equal(reviewed.ok, true);\n  assert.equal(reviewed.version, 2);\n  assert.equal((await store.transitionApplication('actor-a', 'app-1', 1, {\n    type: 'PREPARE_REVIEW', previewHash: 'replay', now: 1800000002000\n  })).code, 'EDUCATION_APPLICATION_VERSION_CONFLICT');\n  assert.equal((await store.transitionApplication('actor-b', 'app-1', 2, {\n    type: 'PREPARE_REVIEW', previewHash: 'other', now: 1800000002000\n  })).code, 'EDUCATION_APPLICATION_NOT_FOUND');
});

test('a learner cannot be created without a same-owner guardian profile', async () => {
  const db = memoryD1();
  const store = createD1EducationStore(db, SECRET);
  const result = await store.createProfile('actor-a', {
    profileId: 'child-1', profileType: 'LEARNER', displayName: 'Child',
    guardianProfileId: 'missing-guardian', guardianAuthorityConfirmed: true, guardianConsentAt: 1800000000000
  });
  assert.equal(result.code, 'GUARDIAN_PROFILE_NOT_FOUND');
});

test('missing or weak encryption key fails closed', () => {
  assert.throws(() => createD1EducationStore(memoryD1(), 'short'), /encryption key/i);
});

test('tampered ciphertext is rejected by authenticated decryption', async () => {
  const db = memoryD1();
  const store = createD1EducationStore(db, SECRET);
  await store.createProfile('actor-a', { profileId: 'adult-1', profileType: 'ADULT_LEARNER', displayName: 'Adult' });
  const row = db.profiles.get('actor-a|adult-1');
  row.record_ciphertext = row.record_ciphertext.slice(0, -2) + 'AA';
  await assert.rejects(() => store.getProfile('actor-a', 'adult-1'));
});
