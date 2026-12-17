import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretWhatsAppWithCore, canonicalOperation } from '../src/core/compatibility/whatsappIntentBridge.js';

function span(message, text) {
  const start = message.indexOf(text);
  assert.notEqual(start, -1);
  return { start, end: start + text.length, text };
}

function modelEnvelope(message, intent, entities = []) {
  return {
    schemaVersion: '2.0',
    interpretationId: 'test-interpretation',
    language: 'en',
    tasks: [{
      taskId: 'task-1',
      intent,
      evidence: [span(message, message)],
      entities: entities.map(([type, value]) => ({
        type, value, evidence: span(message, value)
      })),
      missing: [],
      confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  };
}

function aiFor(envelope) {
  return { run: async () => envelope };
}

test('WhatsApp Core bridge returns grounded job intent in the legacy handler contract', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'JOB_SEEKING', [['role', 'drone specialist pilot']])) },
    message
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].intent, 'JOB_SEEKING');
  assert.equal(result.interpretation.tasks[0].entities.target_role, 'drone specialist pilot');
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.equal(result.coreSchemaVersion, '2.0');
});

test('WhatsApp Core bridge preserves KFC food intent without a legacy phrase classifier', async () => {
  const message = 'Get khc';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'FOOD_GROCERY_ORDER', [['store', 'khc']])) },
    message
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(result.interpretation.tasks[0].entities.store, 'khc');
});

test('WhatsApp Core bridge supports the application-pack answer intent', async () => {
  const message = 'ANSWER APPLICATION QUESTION 2: I can start immediately';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'APPLICATION_PACK_ANSWER', [
      ['question_number', '2'],
      ['answer', 'I can start immediately']
    ]) ) },
    message
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].intent, 'APPLICATION_PACK_ANSWER');
  assert.equal(result.interpretation.tasks[0].entities.question_number, '2');
  assert.equal(result.interpretation.tasks[0].entities.answer, 'I can start immediately');
});


test('WhatsApp Core bridge canonicalises only exact grounded Google operation values', async () => {
  const message = 'Show my Drive files';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'GOOGLE_DRIVE', [['operation', 'Show']])) },
    message
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].entities.operation, 'LIST');
});

test('WhatsApp Core bridge maps grounded CV operation and section to legacy enums', async () => {
  const message = 'Change my work experience';
  const envelope = modelEnvelope(message, 'CV_REQUEST', [
    ['operation', 'Change'],
    ['section', 'work experience']
  ]);
  const result = await interpretWhatsAppWithCore({ AI: aiFor(envelope) }, message);
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].entities.operation, 'UPDATE_SECTION');
  assert.equal(result.interpretation.tasks[0].entities.section, 'WORK_EXPERIENCE');
});

test('WhatsApp Core bridge preserves active-journey answer ownership and evidence', async () => {
  const message = 'I managed a team of nine people';
  const ai = {
    async run(_model, options) {
      const system = options.messages[0].content;
      const marker = 'Current active journey context (reference data only): ';
      const offset = system.indexOf(marker);
      assert.notEqual(offset, -1);
      const activeJson = system.slice(offset + marker.length).split('\\n')[0];
      const active = JSON.parse(activeJson);
      return {
        schemaVersion: '2.0',
        interpretationId: 'answer-test',
        language: 'en',
        tasks: [],
        journey: {
          disposition: 'ANSWER',
          journeyId: active.journeyId,
          questionId: active.questionId,
          stateVersion: active.stateVersion,
          answer: { value: message, evidence: span(message, message) }
        }
      };
    }
  };
  const result = await interpretWhatsAppWithCore({ AI: ai }, message, {
    activeJourney: {
      type: 'work-history-interview',
      step: 'TEAM_SIZE',
      currentQuestion: 'How many people did you manage?',
      answerContract: { type: 'free_text' }
    }
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.evidence, message);
  assert.equal(result.interpretation.active_journey_response.journey_type, 'work-history-interview');
});

test('WhatsApp Core bridge fails closed when Core interpretation is unavailable', async () => {
  const result = await interpretWhatsAppWithCore({}, 'Find me a job');
  assert.equal(result.ok, false);
  assert.match(result.reason, /AI_UNAVAILABLE/);
});


test('WhatsApp Core bridge normalizes repeated whitespace in exact operation evidence', async () => {
  const message = 'Show my Drive files';
  const operation = 'show   files';
  const source = 'Please show   files in my Drive';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(source, 'GOOGLE_DRIVE', [['operation', operation]])) },
    source
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].entities.operation, 'LIST');
});


test('WhatsApp Core bridge exposes safe failure diagnostics without model response content', async () => {
  const secret = 'PRIVATE MODEL OUTPUT MUST NOT APPEAR';
  const result = await interpretWhatsAppWithCore({
    AI: { run: async () => ({ response: secret }) }
  }, 'Get KFC');
  assert.equal(result.ok, false);
  assert.match(result.reason, /INTERPRETATION_NOT_OBJECT/);
  assert.match(result.reason, /responseShape/);
  assert.match(result.reason, /response/);
  assert.equal(result.reason.includes(secret), false);
});


test('Core bridge canonicalises employment lifecycle operations without raw Worker intent routing', () => {
  const cases = [
    ['resume job search', 'RESUME_JOB_SEARCH'],
    ['pause job search', 'PAUSE_JOB_SEARCH'],
    ['stop job applications', 'REVOKE_APPLICATION_MANDATE'],
    ['enable job applications', 'ENABLE_APPLICATION_MANDATE'],
    ['pack reviewed', 'REVIEW_APPLICATION_PACK'],
    ['cv approved', 'APPROVE_APPLICATION_CV'],
    ['approve', 'APPROVE_APPLICATION'],
    ['decline', 'DECLINE_APPLICATION'],
    ['applied', 'REPORT_EXTERNAL_APPLICATION'],
    ['interview', 'REPORT_APPLICATION_OUTCOME'],
    ['reapply', 'REAPPLY_APPLICATION'],
    ['what information did you send', 'VIEW_APPLICATION_DISCLOSURE'],
    ['my job applications', 'LIST_APPLICATIONS']
  ];
  for (const [source, expected] of cases) {
    assert.equal(canonicalOperation('JOB_SEEKING', 'operation', source), expected, source);
  }
  assert.equal(canonicalOperation('FOOD_GROCERY_ORDER', 'operation', 'resume job search'), 'resume job search');
});

test('employment lifecycle Worker controls require Core-authorised operation flags', async () => {
  const { readFile } = await import('node:fs/promises');
  const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(worker, /const resumeJobSearch = hasSavedJobState && hasJobOperation\('RESUME_JOB_SEARCH'\)/);
  assert.match(worker, /const cancelJobSearch = hasJobOperation\('PAUSE_JOB_SEARCH'\)/);
  assert.match(worker, /const revokeJobApplications = hasJobOperation\('REVOKE_APPLICATION_MANDATE'\)/);
  assert.match(worker, /const enableJobApplications = hasJobOperation\('ENABLE_APPLICATION_MANDATE'\)/);
  assert.match(worker, /const startJobSearch = isJobSearchRequest && !jobSeekingTasks\.some\(task => typeof task\.entities\?\.operation/);
  assert.match(worker, /reviewApplicationPack && \/\^pack reviewed/);
  assert.match(worker, /approveApplication && approveMatch/);
  assert.match(worker, /declineApplication && declineMatch/);
  assert.match(worker, /reportApplicationOutcome && outcomeMatch/);
  assert.match(worker, /reportExternalApplication && appliedMatch/);
  assert.match(worker, /reapplyApplication && \/\^reapply/);
  assert.match(worker, /viewApplicationDisclosure && \/\^what information did you send/);
  assert.match(worker, /listApplications && \/\^my job applications/);
  assert.match(worker, /isEmploymentJourneyAnswer && \/\^\(\?:cv\|resume/);
});


test('Core bridge canonicalises saved-task controls only under WORK_ASSISTANT', () => {
  assert.equal(canonicalOperation('WORK_ASSISTANT', 'operation', 'resume my task'), 'RESUME_PARKED_TASK');
  assert.equal(canonicalOperation('WORK_ASSISTANT', 'operation', 'cancel my task'), 'CANCEL_HEAVYWEIGHT_GUIDE');
  assert.equal(canonicalOperation('WORK_ASSISTANT', 'operation', 'cancel'), 'CANCEL_HEAVYWEIGHT_GUIDE');
  assert.equal(canonicalOperation('WORK_ASSISTANT', 'operation', 'resume my journey'), 'RESUME_PARKED_TASK');
  assert.equal(canonicalOperation('JOB_SEEKING', 'operation', 'resume my task'), 'resume my task');
});

test('parked task restoration and heavyweight controls require Core task operations', async () => {
  const { readFile } = await import('node:fs/promises');
  const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  const session = await readFile(new URL('../src/whatsapp/sessionEngine.js', import.meta.url), 'utf8');
  assert.match(worker, /const isResumeParkedTask = frontDoorTasks\.some\(task => task\.intent === 'WORK_ASSISTANT'/);
  assert.match(worker, /!buttonPayload && isResumeParkedTask &&/);
  assert.match(worker, /!isCoreTaskControl && hasClassifiedNewTask/);
  assert.match(session, /const explicitJourneyControl = hasMatchingClassification && cached\?\.ok === true/);
  assert.match(session, /const isResumeParkedSessionTask = gateTasks\.some\(task => task\.intent === 'WORK_ASSISTANT'/);
  assert.match(session, /if \(!buttonPayload && isResumeParkedSessionTask &&/);
  assert.match(session, /&&\s*isResumeParkedTask\) \{/);
  assert.match(session, /if \(isCancelHeavyweightGuide\) \{/);
  assert.match(session, /!isCoreTaskControl && isGroundedNewTask/);
});
