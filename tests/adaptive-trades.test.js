import test from 'node:test';
import assert from 'node:assert/strict';
import { TRADES } from '../src/lib/tradesRuleBook.js';
import { startFlow, stepFlow } from '../src/lib/ruleBookEngine.js';
import { totals } from '../src/lib/quoteRuleBook.js';

test('trade already identified in the opening message is not asked again', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote for my client", 'B', { trade: 'plumber' });
  assert.equal(started.state.answers.trade, 'plumber');
  assert.match(started.text, /business name/i);
  assert.doesNotMatch(started.text, /What trade are you/i);
});

test('advanced engineer receives technical scope and BOQ prompts', () => {
  const started = startFlow(TRADES, "I'm a civil engineer preparing a quote for a client", 'B');
  assert.equal(started.state.ctx.profile, 'ADVANCED');
  assert.match(started.text, /What trade are you/i);
  let state = started.state;
  let next = stepFlow(TRADES, state, 'civil engineer');
  state = next.state;
  next = stepFlow(TRADES, state, 'Engineering Works');
  state = next.state;
  next = stepFlow(TRADES, state, 'no');
  state = next.state;
  next = stepFlow(TRADES, state, 'Client');
  state = next.state;
  assert.match(next.text, /technical specifications|dimensions/i);
  next = stepFlow(TRADES, state, 'Reinforced concrete work in Midrand, 25 MPa concrete');
  assert.match(next.text, /BOQ\/material schedule/i);
});

test('ordinary tradesperson receives plain-language scope prompt', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote", 'B', { trade: 'plumber' });
  assert.equal(started.state.ctx.profile, 'TRADE');
  assert.match(started.text, /business name/i);
  let state = started.state;
  state = stepFlow(TRADES, state, 'My Plumbing').state;
  state = stepFlow(TRADES, state, 'no').state;
  const next = stepFlow(TRADES, state, 'Client');
  assert.match(next.text, /suburb or area/i);
});

test('job scope cannot proceed without a site area', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote", 'B', { trade: 'plumber' });
  let state = started.state;
  state = stepFlow(TRADES, state, 'My Plumbing').state;
  state = stepFlow(TRADES, state, 'no').state;
  state = stepFlow(TRADES, state, 'Client').state;
  const rejected = stepFlow(TRADES, state, 'Replace a 150L geyser');
  assert.equal(rejected.rejected, true);
  assert.match(rejected.text, /job location/i);
});

test('quote arithmetic remains exact and independent of conversation profile', () => {
  assert.equal(totals([{ desc: 'test', qty: 2, unit: 2 }], false).total, 4);
  assert.deepEqual(totals([{ desc: 'test', qty: 2, unit: 2 }], true), { sub: 4, vat: 1, total: 5 });
});
