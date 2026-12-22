import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProfessionalVoiceNote } from '../src/core/profession/professionalVoiceNotePolicy.js';

const record = () => ({
  kind: 'UNIVERSAL_PROFESSIONAL_WORK_RECORD',
  actorId: 'actor-1',
  clientRecords: [{ clientRef: 'client-1', name: 'Client One' }],
  projects: [{ projectId: 'project-1', name: 'Site Survey' }]
});

test('accepts a dictated note linked to existing actor-owned client and project records', () => {
  const result = validateProfessionalVoiceNote(record(), {
    actorId: 'actor-1', inputModality: 'VOICE_TRANSCRIPT',
    transcript: 'Groundwater appeared at 4.2 metres.',
    clientReference: 'Client One', projectReference: 'Site Survey'
  });
  assert.equal(result.ok, true);
  assert.equal(result.note.sourceModality, 'VOICE_TRANSCRIPT');
  assert.equal(result.note.transcriptionStatus, 'NOT_HUMAN_VERIFIED');
  assert.equal(result.note.storedAudio, false);
});

test('rejects voice-note capture from typed input', () => {
  assert.equal(validateProfessionalVoiceNote(record(), {
    actorId: 'actor-1', inputModality: 'TEXT', transcript: 'Do this later'
  }).code, 'PROFESSIONAL_VOICE_NOTE_REQUIRES_VOICE_INPUT');
});

test('rejects cross-actor voice-note attachment', () => {
  assert.equal(validateProfessionalVoiceNote(record(), {
    actorId: 'actor-2', inputModality: 'VOICE_TRANSCRIPT', transcript: 'A note'
  }).code, 'PROFESSIONAL_VOICE_NOTE_SCOPE_INVALID');
});

test('rejects unknown client or project references rather than attaching to the wrong record', () => {
  const work = record();
  assert.equal(validateProfessionalVoiceNote(work, {
    actorId: 'actor-1', inputModality: 'VOICE_TRANSCRIPT',
    transcript: 'A note', clientReference: 'Unknown Client'
  }).code, 'PROFESSIONAL_VOICE_NOTE_CLIENT_REFERENCE_NOT_FOUND');
  assert.equal(validateProfessionalVoiceNote(work, {
    actorId: 'actor-1', inputModality: 'VOICE_TRANSCRIPT',
    transcript: 'A note', projectReference: 'Unknown Project'
  }).code, 'PROFESSIONAL_VOICE_NOTE_PROJECT_REFERENCE_NOT_FOUND');
});
