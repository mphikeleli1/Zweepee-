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


test('message wording cannot override the AI-selected intent or inject a destination', () => {
  const jobTask = buildOrchestrationTasks({ tasks: [{
    intent: 'JOB_SEEKING',
    evidence: 'I need work and help with a SASSA application',
    summary: 'find work and apply for SASSA',
    confidence: 0.97,
    missing: []
  }] });
  assert.equal(jobTask.length, 1);
  assert.equal(jobTask[0].intent, 'JOB_SEEKING');
  assert.notEqual(jobTask[0].destinationId, 'SASSA');
  assert.notEqual(jobTask[0].destination, 'SASSA');

  const foodTask = buildOrchestrationTasks({ tasks: [{
    intent: 'FOOD_GROCERY_ORDER',
    evidence: 'I want food delivered to the SASSA office',
    summary: 'SASSA support request',
    confidence: 0.97,
    missing: []
  }] });
  assert.equal(foodTask.length, 1);
  assert.equal(foodTask[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(foodTask[0].destination, 'Commerce');
  assert.notEqual(foodTask[0].destinationId, 'SASSA');
});

test('unregistered AI intents fail closed instead of falling back to phrase-matched destinations', () => {
  const plan = buildOrchestrationTasks({ tasks: [{
    intent: 'GOV_APPLICATION',
    evidence: 'I need help with my SASSA application',
    summary: 'SASSA application',
    confidence: 0.97,
    missing: []
  }] });
  assert.equal(plan.length, 1);
  assert.equal(plan[0].route, null);
  assert.equal(plan[0].destinationId, null);
  assert.equal(plan[0].providerStatus, 'NO_VERIFIED_ROUTE');
});
