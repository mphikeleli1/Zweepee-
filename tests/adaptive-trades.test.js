import test from 'node:test';
import assert from 'node:assert/strict';
import { TRADES } from '../src/lib/tradesRuleBook.js';
import { startFlow, stepFlow } from '../src/lib/ruleBookEngine.js';

test('trade is inferred from the opening message and is not asked twice', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote for my client", 'B');
  assert.equal(started.state.answers.trade, 'Plumber');
  assert.equal(started.state.i, 1);
  assert.match(started.text, /business name/i);
  assert.doesNotMatch(started.text, /Which trade are you/i);
});

test('advanced trade language gets a structured BOQ prompt', () => {
  const started = startFlow(TRADES, "I'm an electrician, prepare a BOQ and material take-off for my client", 'B');
  assert.equal(started.state.ctx.profile, 'ADVANCED');
  const state = started.state;
  const answers = ['My Electrical', 'no', 'Client', 'Install new distribution board in Midrand'];
  for (const answer of answers) {
    const next = stepFlow(TRADES, state, answer);
    Object.assign(state, next.state);
  }
  const itemsPrompt = stepFlow(TRADES, state, 'Install new distribution board in Midrand');
  assert.match(itemsPrompt.text, /BOQ\/material schedule/i);
});

test('job scope must include a location before the quote can proceed', () => {
  const started = startFlow(TRADES, "I'm a plumber, quote for my client", 'B');
  const state = started.state;
  for (const answer of ['My Plumbing', 'no', 'Client']) {
    const next = stepFlow(TRADES, state, answer);
    Object.assign(state, next.state);
  }
  const rejected = stepFlow(TRADES, state, 'Replace a 150L geyser');
  assert.match(rejected.text, /job location/i);
  const accepted = stepFlow(TRADES, state, 'Replace a 150L geyser in Midrand');
  assert.match(accepted.text, /List what you are charging|itemised/i);
});
