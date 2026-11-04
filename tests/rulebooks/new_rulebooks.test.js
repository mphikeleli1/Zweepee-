import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentFactory } from '../../src/agents/factory.js';

const newRuleBookCodes = [
  'CLAIMS',
  'JOB_TASK_SUPPORT',
  'PROFESSIONAL_PLATFORM',
  'GROUP_PRACTICE_PLATFORM',
  'EMPLOYED_PROFESSIONAL_SUPPORT',
  'CONVENIENCE_LAYER',
  'STICKINESS_LAYER',
  'TENDERS_FUNCTION',
  'MUSIC_ENGINE',
  'VOICE_ENGINE',
  'VIDEO_ENGINE',
  'IMAGE_ENGINE',
  'RURAL_DEPTH_LAYER',
  'QR_DOOR',
  'WHATSAPP_NUMBER_FRONT_DOOR',
  'SHARE_EXTENSION',
  'CREATOR_PROTECTION',
  'EDUCATION_JOURNEY',
  'NSFAS_A_Z',
  'BOOKMYTABLE_ABSORPTION'
];

for (const code of newRuleBookCodes) {
  test(`Rule Book Unit Verification: ${code}`, () => {
    const factory = new AgentFactory();
    const rb = factory.getRuleBook(code);
    assert.ok(rb, `Rule book ${code} must load successfully`);
    assert.strictEqual(rb.code, code);
    assert.ok(rb.problem.length > 0);
    assert.ok(rb.core_functions.length > 0);
    assert.ok(rb.boundary.includes('mrAI'));
    assert.strictEqual(rb.cost_ceiling, 500000);
    assert.strictEqual(rb.cohort_consent, 'per_request');
  });
}
