import test from 'node:test';
import assert from 'node:assert/strict';
import { startFlow, stepFlow } from '../src/lib/ruleBookEngine.js';
import { TRADES } from '../src/lib/tradesRuleBook.js';

test('trade quote recognises the profession in the opening request', () => {
  const started = startFlow(TRADES, "I'm a plumber, quote for my client", 'B');
  assert.equal(started.state.answers.trade, 'Plumber');
  assert.equal(started.state.i, 1);
  assert.match(started.text, /business name/i);
  assert.doesNotMatch(started.text, /Which trade are you/i);
});

test('advanced trade language selects structured BOQ prompts', () => {
  const started = startFlow(TRADES, 'Prepare a plumber quote with a detailed BOQ and material take-off', 'B');
  assert.equal(started.state.ctx.profile, 'ADVANCED');
  let state = started.state;
  for (const answer of ['My Plumbing', 'no', 'Client', 'Replace 150L geyser at Midrand']) {
    const next = stepFlow(TRADES, state, answer);
    state = next.state;
  }
  const itemsPrompt = stepFlow(TRADES, state, 'Replace 150L geyser in Midrand');
  assert.match(itemsPrompt.text, /BOQ|material schedule/i);
});

test('job scope requires at least a suburb or area', () => {
  const started = startFlow(TRADES, "I'm a plumber quoting", 'B');
  let state = started.state;
  for (const answer of ['My Plumbing', 'no', 'Client']) state = stepFlow(TRADES, state, answer).state;
  const invalid = stepFlow(TRADES, state, 'Replace a 150L geyser');
  assert.match(invalid.text, /job location/i);
  assert.equal(invalid.state.i, 4);
});
