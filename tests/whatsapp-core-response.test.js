import test from 'node:test';
import assert from 'node:assert/strict';
import { renderWhatsAppCoreOutcome } from '../src/core/transport/whatsappCoreResponse.js';

test('renders a durable onboarding question without exposing internal task data', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'EMPLOYMENT_ONBOARDING_STARTED',
    startedTask: { journey: { currentQuestion: { text: 'Which role are you looking for?' } } },
    tasks: [{ taskId: 'internal-id', actorId: '27820000000' }]
  });
  assert.equal(reply.text, 'Which role are you looking for?');
  assert.equal(reply.handled, true);
  assert.equal(reply.text.includes('27820000000'), false);
});

test('fails safely when a recognised capability has no deterministic adapter', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: false, code: 'CAPABILITY_ADAPTER_UNAVAILABLE'
  });
  assert.match(reply.text, /not connected/);
  assert.match(reply.text, /not been actioned/);
  assert.equal(reply.retrySafe, false);
});

test('does not claim completion for retryable uncertain outcomes', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: false, code: 'PROVIDER_OUTCOME_UNCERTAIN', retrySafe: true
  });
  assert.match(reply.text, /won't repeat an action/);
  assert.equal(reply.retrySafe, true);
});

test('renders pending journey clarification from the current question', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'EXPLAIN_PENDING_QUESTION',
    question: { text: 'What suburb should I search?' }
  });
  assert.match(reply.text, /What suburb should I search/);
});

test('confirms professional draft export to encrypted Vault without implying approval', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    command: 'EXPORT_WORK_PRODUCT_TO_VAULT',
    outcome: 'PROFESSIONAL_WORK_PRODUCT_EXPORTED_TO_VAULT',
    result: {
      outcome: 'PROFESSIONAL_WORK_PRODUCT_EXPORTED_TO_VAULT',
      item: { itemId: 'vault-item-123' },
      draftOnly: true,
      professionalSignOff: false
    }
  });
  assert.match(reply.text, /encrypted private Vault/);
  assert.match(reply.text, /vault-item-123/);
  assert.match(reply.text, /not been approved, signed or issued/);
  assert.equal(reply.retrySafe, false);
});

test('renders client intake with draft mandate and unrecorded consent boundaries', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    command: 'START_CLIENT_INTAKE',
    outcome: 'PROFESSIONAL_CLIENT_INTAKE_STARTED',
    result: {
      client: { clientRef: 'client-work-1', displayLabel: 'Acme Survey', consentStatus: 'NOT_RECORDED' },
      engagement: { title: 'Site investigation' }
    }
  });
  assert.match(reply.text, /Acme Survey/);
  assert.match(reply.text, /Draft mandate: Site investigation/);
  assert.match(reply.text, /consent status: not recorded/);
  assert.match(reply.text, /no contract has been executed/);
});


test('renders reminder opt-in without claiming scheduled or delivered WhatsApp messages', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true, command: 'ENABLE_REMINDERS', outcome: 'PROFESSIONAL_REMINDERS_ENABLED',
    result: {
      preference: { enabled: true },
      reminderPlan: { plans: [{ title: 'Submit geological report', scheduledAt: 1893456000000 }] }
    }
  });
  assert.match(reply.text, /preference is saved/);
  assert.match(reply.text, /Automatic WhatsApp delivery is not connected/);
  assert.match(reply.text, /no messages are scheduled or sent/);
  assert.match(reply.text, /Submit geological report/);
});

test('renders reminder revocation without claiming queued deliveries were cancelled', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true, command: 'DISABLE_REMINDERS', outcome: 'PROFESSIONAL_REMINDERS_DISABLED',
    result: { preference: { enabled: false }, reminderPlan: { plans: [] } }
  });
  assert.match(reply.text, /switched off/);
  assert.match(reply.text, /cannot be confirmed or cancelled/);
});


test('confirms dictated voice note capture without claiming human verification or execution', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true, command: 'CAPTURE_VOICE_NOTE', outcome: 'PROFESSIONAL_VOICE_NOTE_RECORDED',
    result: {
      task: { preparedActionRef: { voiceNotes: [{
        transcript: 'Client approved the revised site visit date.',
        clientReference: 'client-acme',
        projectReference: 'project-site-1',
        transcriptionStatus: 'NOT_HUMAN_VERIFIED'
      }] } }
    }
  });
  assert.match(reply.text, /Voice note saved/);
  assert.match(reply.text, /client-acme/);
  assert.match(reply.text, /project-site-1/);
  assert.match(reply.text, /not a verified instruction or completed action/);
});


test('renders the exact current government-service intake question on WhatsApp', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'SA_SERVICE_INFORMATION_REQUIRED',
    startedTask: {
      journey: { currentQuestion: { text: 'Which grant is this about: SRD, older persons, disability, child support or another grant?' } }
    }
  });
  assert.equal(reply.text, 'Which grant is this about: SRD, older persons, disability, child support or another grant?');
  assert.equal(reply.handled, true);
  assert.equal(reply.retrySafe, false);
});

test('resumed government journey renders its nested saved question ahead of wrapper status text', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'SA_SERVICE_PREPARATION_RESUMED',
    message: 'Your saved task is active.',
    startedTask: {
      result: {
        message: 'Your saved task is active.',
        journey: { currentQuestion: { text: 'Which tax year is this SARS request for?' } }
      }
    }
  });
  assert.equal(reply.text, 'Which tax year is this SARS request for?');
  assert.equal(reply.outcome, 'SA_SERVICE_PREPARATION_RESUMED');
});

test('repeats the government-service destination choices when destination is unclear', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: false,
    code: 'SA_SERVICE_DESTINATION_NOT_RECOGNISED'
  });
  assert.match(reply.text, /Home Affairs, SASSA, NSFAS, SARS, CIPC, municipal services or CCMA/);
  assert.equal(reply.handled, true);
});

test('renders only the saved government application summary, not internal task identifiers', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'SA_GOVERNMENT_APPLICATIONS_LISTED',
    startedTask: {
      outcome: 'SA_GOVERNMENT_APPLICATIONS_LISTED',
      applications: [
        { number: 1, destination: 'SASSA', status: 'PAUSED' },
        { number: 2, destination: 'CIPC', status: 'PREPARED' }
      ],
      task: { taskId: 'internal-task-secret' }
    }
  });
  assert.match(reply.text, /1\. SASSA — Paused/);
  assert.match(reply.text, /2\. CIPC — Prepared/);
  assert.match(reply.text, /tell me which service it is/);
  assert.equal(reply.text.includes('internal-task-secret'), false);
});
