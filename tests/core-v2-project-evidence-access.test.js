import test from 'node:test';
import assert from 'node:assert/strict';
import { redactProjectForRead } from '../src/core/projects/d1ProjectApplicationService.js';

const project = {
  projectId: 'project-1',
  evidenceRecords: [
    { evidenceId: 'internal-1', classification: 'INTERNAL', title: 'Public progress photo' },
    { evidenceId: 'confidential-1', classification: 'CONFIDENTIAL', title: 'Commercial quotation' },
    { evidenceId: 'restricted-1', classification: 'RESTRICTED', title: 'Personnel investigation' }
  ],
  events: [
    { eventId: 'event-1', type: 'EVIDENCE_REGISTER', fingerprint: '{"private":"command payload"}' }
  ]
};

test('project.read reveals internal evidence only by default', () => {
  const result = redactProjectForRead(project);
  assert.deepEqual(result.evidenceRecords.map(item => item.evidenceId), ['internal-1']);
  assert.equal('fingerprint' in result.events[0], false);
  assert.equal(result.events[0].eventId, 'event-1');
});

test('confidential evidence requires its own explicit permission', () => {
  const result = redactProjectForRead(project, { canReadConfidentialEvidence: true });
  assert.deepEqual(result.evidenceRecords.map(item => item.evidenceId), ['internal-1', 'confidential-1']);
  assert.equal(result.evidenceRecords.some(item => item.classification === 'RESTRICTED'), false);
});

test('restricted evidence requires a separate explicit permission', () => {
  const result = redactProjectForRead(project, {
    canReadConfidentialEvidence: true,
    canReadRestrictedEvidence: true
  });
  assert.equal(result.evidenceRecords.length, 3);
});

test('does not mutate the authoritative stored project', () => {
  const before = structuredClone(project);
  redactProjectForRead(project);
  assert.deepEqual(project, before);
});
