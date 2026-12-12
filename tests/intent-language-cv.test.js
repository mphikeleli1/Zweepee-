import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessages, INTENT_WHITELIST, normalizeInterpretation, buildOrchestrationTasks } from '../src/intentLayer.js';

test('AI interpretation receives active journey context without changing the user message', () => {
  const messages = buildMessages('I need something else now', {
    activeJourney: { type: 'employment', step: 'EXPERIENCE_SKILLS', knownFields: ['targetRole'] }
  });
  assert.match(messages[0].content, /Current conversation state/);
  assert.match(messages[0].content, /EXPERIENCE_SKILLS/);
  assert.equal(messages[1].content, 'I need something else now');
  assert.ok(INTENT_WHITELIST.includes('CV_REQUEST'));
});

test('CV intent output retains grounded operation and missing information for deterministic handling', () => {
  const message = 'Please change my CV and add my new job at Shoprite';
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'CV_REQUEST',
      summary: 'update CV with a new job',
      evidence: 'change my CV and add my new job at Shoprite',
      entities: { operation: 'change and add work history', section: 'work experience', change: 'new job at Shoprite' },
      missing: ['job title', 'dates', 'main duties'],
      confidence: 0.98
    }]
  }, message);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].intent, 'CV_REQUEST');
  assert.equal(result.tasks[0].entities.change, 'new job at Shoprite');
  assert.deepEqual(result.tasks[0].missing, ['job title', 'dates', 'main duties']);
});


test('Google account actions receive dedicated AI intents, not phrase-based command parsing', () => {
  const prompt = buildMessages('Please check which Google accounts are connected')[0].content;
  assert.match(prompt, /GOOGLE_STATUS/);
  assert.match(prompt, /GOOGLE_CONNECT/);
  assert.ok(INTENT_WHITELIST.includes('GOOGLE_STATUS'));
  assert.ok(INTENT_WHITELIST.includes('GOOGLE_CONNECT'));
  const connected = normalizeInterpretation({
    language: 'en',
    tasks: [{ intent: 'GOOGLE_STATUS', summary: 'check connected accounts', evidence: 'check which Google accounts are connected', confidence: 0.96 }]
  }, 'Please check which Google accounts are connected');
  assert.equal(connected.tasks[0].intent, 'GOOGLE_STATUS');
  const connect = normalizeInterpretation({
    language: 'en',
    tasks: [{ intent: 'GOOGLE_CONNECT', summary: 'connect Google', evidence: 'link my Google account', confidence: 0.96 }]
  }, 'Could you link my Google account?');
  assert.equal(connect.tasks[0].intent, 'GOOGLE_CONNECT');
});


test('AI-generated summaries cannot invent or select a destination', () => {
  const plan = buildOrchestrationTasks({ tasks: [{
    intent: 'TRAVEL_BOOKING',
    evidence: 'I need help with a trip',
    summary: 'Book a hotel in Cape Town',
    confidence: 0.95,
    missing: []
  }] });
  assert.equal(plan.length, 1);
  assert.notEqual(plan[0].destinationId, 'ACCOMMODATION');
  assert.notEqual(plan[0].destination, 'Hotels and short-stay accommodation');
});


test('AI distinguishes CV delivery and job-search controls from other employment requests', () => {
  const prompt = buildMessages('Please send my CV and pause my job search')[0].content;
  assert.match(prompt, /CV_DELIVERY/);
  assert.match(prompt, /JOB_SEARCH_CONTROL/);
  assert.ok(INTENT_WHITELIST.includes('CV_DELIVERY'));
  assert.ok(INTENT_WHITELIST.includes('JOB_SEARCH_CONTROL'));
  const delivery = normalizeInterpretation({
    language: 'en',
    tasks: [{ intent: 'CV_DELIVERY', summary: 'send existing CV', evidence: 'send my CV', confidence: 0.97 }]
  }, 'Please send my CV');
  assert.equal(delivery.tasks[0].intent, 'CV_DELIVERY');
  const control = normalizeInterpretation({
    language: 'en',
    tasks: [{ intent: 'JOB_SEARCH_CONTROL', summary: 'pause job search', evidence: 'pause my job search', entities: { action: 'PAUSE' }, confidence: 0.97 }]
  }, 'Please pause my job search');
  assert.equal(control.tasks[0].entities.action, 'PAUSE');
});


test('Google Workspace operations are classified by distinct typed intents', () => {
  const prompt = buildMessages('Find the project proposal in my Google Drive')[0].content;
  for (const intent of ['GOOGLE_GMAIL_SEND','GOOGLE_GMAIL_SEARCH','GOOGLE_CALENDAR_CREATE','GOOGLE_CALENDAR_LIST','GOOGLE_DOC_CREATE','GOOGLE_DRIVE_SEARCH','GOOGLE_DRIVE_BROWSE','GOOGLE_DRIVE_FILE_CREATE','GOOGLE_DRIVE_FOLDER_CREATE','GOOGLE_DRIVE_EDIT','GOOGLE_DRIVE_RENAME','GOOGLE_DRIVE_SHARE','GOOGLE_DRIVE_MOVE','GOOGLE_DRIVE_DELETE']) {
    assert.ok(INTENT_WHITELIST.includes(intent), intent);
    assert.match(prompt, new RegExp(intent));
  }
  const result = normalizeInterpretation({
    language:'en',
    tasks:[{ intent:'GOOGLE_DRIVE_SEARCH', evidence:'Find the project proposal in my Google Drive', confidence:0.99, entities:{ query:'project proposal' } }]
  },'Find the project proposal in my Google Drive');
  assert.equal(result.tasks[0].intent,'GOOGLE_DRIVE_SEARCH');
  assert.equal(result.tasks[0].entities.query,'project proposal');
});
