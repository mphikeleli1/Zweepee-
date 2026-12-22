/**
 * Dedicated encrypted D1 persistence for education profiles and applications.
 * Every read/write is scoped by the authenticated WhatsApp actor. No generic
 * Core journey/task/approval/passport table is used for education payloads.
 */
import { validateEducationProfile, createEducationApplication, transitionEducationApplication } from './domain.js';

const encode = (bytes) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};
const decode = (value) => Uint8Array.from(
  atob(value.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0)
);

async function keyFromSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new Error('EDUCATION_DATA_ENCRYPTION_KEY must be at least 32 characters.');
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptRecord(record, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFromSecret(secret);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(record))
  );
  return 'enc:v1:' + encode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
}

async function decryptRecord(value, secret) {
  if (typeof value !== 'string' || !value.startsWith('enc:v1:')) throw new Error('EDUCATION_CIPHERTEXT_INVALID');
  const bytes = decode(value.slice(7));
  if (bytes.length < 29) throw new Error('EDUCATION_CIPHERTEXT_INVALID');
  const key = await keyFromSecret(secret);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)
  );
  const record = JSON.parse(new TextDecoder().decode(plaintext));
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('EDUCATION_RECORD_INVALID');
  return record;
}

const actor = (value) => typeof value === 'string' ? value.trim().slice(0, 160) : '';
const id = (value) => typeof value === 'string' ? value.trim().slice(0, 180) : '';

export function createD1EducationStore(db, encryptionSecret) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A D1 database binding is required');
  if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
    throw new TypeError('Education data encryption key is required');
  }

  return Object.freeze({
    async healthCheck() {
      try {
        await db.prepare('SELECT profile_id FROM education_profiles LIMIT 0').all();
        await db.prepare('SELECT application_id FROM education_applications LIMIT 0').all();
        return { ok: true, schemaVersion: 1 };
      } catch (_) {
        return { ok: false, code: 'EDUCATION_SCHEMA_NOT_READY' };
      }
    },

    async createProfile(ownerActorId, input) {
      const owner = actor(ownerActorId);
      if (!owner || !input || typeof input !== 'object') return { ok: false, code: 'EDUCATION_OWNER_REQUIRED' };
      const validated = validateEducationProfile({ ...input, actorId: owner });
      if (!validated.ok) return validated;
      const profile = validated.profile;

      if (profile.profileType === 'LEARNER') {
        const guardianRow = await db.prepare(
          'SELECT record_ciphertext FROM education_profiles WHERE owner_actor_id = ? AND profile_id = ? LIMIT 1'
        ).bind(owner, profile.guardianProfileId).first();
        if (!guardianRow) return { ok: false, code: 'GUARDIAN_PROFILE_NOT_FOUND' };
        const guardian = await decryptRecord(guardianRow.record_ciphertext, encryptionSecret);
        if (guardian.profileType !== 'PARENT_GUARDIAN' || guardian.profileId !== profile.guardianProfileId || guardian.actorId !== owner) {
          return { ok: false, code: 'GUARDIAN_PROFILE_INVALID' };
        }
      }

      const now = Number.isSafeInteger(profile.createdAt) && profile.createdAt > 0 ? profile.createdAt : Date.now();
      const ciphertext = await encryptRecord(profile, encryptionSecret);
      await db.prepare(
        `INSERT INTO education_profiles
         (owner_actor_id, profile_id, profile_type, guardian_profile_id, record_ciphertext, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(owner, profile.profileId, profile.profileType,
        profile.profileType === 'LEARNER' ? profile.guardianProfileId : null,
        ciphertext, now, now).run();
      return { ok: true, profile };
    },

    async getProfile(ownerActorId, profileId) {
      const owner = actor(ownerActorId);
      const profileKey = id(profileId);
      if (!owner || !profileKey) return null;
      const row = await db.prepare(
        'SELECT record_ciphertext FROM education_profiles WHERE owner_actor_id = ? AND profile_id = ? LIMIT 1'
      ).bind(owner, profileKey).first();
      if (!row) return null;
      const profile = await decryptRecord(row.record_ciphertext, encryptionSecret);
      if (profile.profileId !== profileKey || profile.actorId !== owner) throw new Error('EDUCATION_RECORD_OWNERSHIP_MISMATCH');
      return profile;
    },

    async listProfiles(ownerActorId) {
      const owner = actor(ownerActorId);
      if (!owner) return [];
      const rows = await db.prepare(
        'SELECT profile_id, record_ciphertext FROM education_profiles WHERE owner_actor_id = ? ORDER BY updated_at DESC'
      ).bind(owner).all();
      const output = [];
      for (const row of rows?.results || []) {
        const profile = await decryptRecord(row.record_ciphertext, encryptionSecret);
        if (profile.profileId === row.profile_id && profile.actorId === owner) output.push(profile);
      }
      return output;
    },

    async createApplication(ownerActorId, input) {
      const owner = actor(ownerActorId);
      if (!owner || !input || input.ownerActorId !== owner) return { ok: false, code: 'EDUCATION_OWNER_MISMATCH' };
      const profile = await this.getProfile(owner, input.subjectProfileId);
      if (!profile) return { ok: false, code: 'EDUCATION_SUBJECT_PROFILE_NOT_FOUND' };
      if (profile.profileType === 'LEARNER') {
        const guardian = await this.getProfile(owner, profile.guardianProfileId);
        if (!guardian || guardian.profileType !== 'PARENT_GUARDIAN' ||
            profile.guardianAuthorityConfirmed !== true || !Number.isSafeInteger(profile.guardianConsentAt)) {
          return { ok: false, code: 'EDUCATION_GUARDIAN_CONSENT_INVALID' };
        }
      }
      const created = createEducationApplication({ ...input, ownerActorId: owner });
      if (!created.ok) return created;
      const application = created.application;
      const ciphertext = await encryptRecord(application, encryptionSecret);
      const now = Number.isSafeInteger(application.createdAt) && application.createdAt > 0 ? application.createdAt : Date.now();
      await db.prepare(
        `INSERT INTO education_applications
         (owner_actor_id, application_id, subject_profile_id, status, record_ciphertext, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(owner, application.applicationId, application.subjectProfileId,
        application.status, ciphertext, now, now).run();
      return { ok: true, application };
    },

    async getApplication(ownerActorId, applicationId) {
      const owner = actor(ownerActorId);
      const applicationKey = id(applicationId);
      if (!owner || !applicationKey) return null;
      const row = await db.prepare(
        'SELECT subject_profile_id, record_ciphertext, version FROM education_applications WHERE owner_actor_id = ? AND application_id = ? LIMIT 1'
      ).bind(owner, applicationKey).first();
      if (!row) return null;
      const application = await decryptRecord(row.record_ciphertext, encryptionSecret);
      if (application.applicationId !== applicationKey || application.ownerActorId !== owner ||
          application.subjectProfileId !== row.subject_profile_id) throw new Error('EDUCATION_APPLICATION_OWNERSHIP_MISMATCH');
      return Object.freeze({ ...application, version: Number(row.version) });
    },

    async transitionApplication(ownerActorId, applicationId, expectedVersion, command) {
      const owner = actor(ownerActorId);
      const applicationKey = id(applicationId);
      if (!owner || !applicationKey || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
        return { ok: false, code: 'EDUCATION_TRANSITION_INPUT_INVALID' };
      }
      const row = await db.prepare(
        'SELECT record_ciphertext, version FROM education_applications WHERE owner_actor_id = ? AND application_id = ? LIMIT 1'
      ).bind(owner, applicationKey).first();
      if (!row) return { ok: false, code: 'EDUCATION_APPLICATION_NOT_FOUND' };
      if (Number(row.version) !== expectedVersion) return { ok: false, code: 'EDUCATION_APPLICATION_VERSION_CONFLICT' };
      const current = await decryptRecord(row.record_ciphertext, encryptionSecret);
      if (current.ownerActorId !== owner || current.applicationId !== applicationKey) {
        throw new Error('EDUCATION_APPLICATION_OWNERSHIP_MISMATCH');
      }
      const transitioned = transitionEducationApplication(current, { ...command, applicationId: applicationKey });
      if (!transitioned.ok) return transitioned;
      const ciphertext = await encryptRecord(transitioned.application, encryptionSecret);
      const result = await db.prepare(
        'UPDATE education_applications SET status = ?, record_ciphertext = ?, version = version + 1, updated_at = ? WHERE owner_actor_id = ? AND application_id = ? AND version = ?'
      ).bind(transitioned.application.status, ciphertext, transitioned.application.updatedAt,
        owner, applicationKey, expectedVersion).run();
      if (Number(result?.meta?.changes || 0) !== 1) {
        return { ok: false, code: 'EDUCATION_APPLICATION_VERSION_CONFLICT' };
      }
      return { ok: true, application: transitioned.application, version: expectedVersion + 1 };
    }
  });
}
