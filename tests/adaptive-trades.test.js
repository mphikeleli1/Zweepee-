import test from 'node:test';
import assert from 'node:assert/strict';
import { TRADES } from '../src/lib/tradesRuleBook.js';
import { startFlow, stepFlow } from '../src/lib/ruleBookEngine.js';
import { totals } from '../src/lib/quoteRuleBook.js';

test('trade already identified in the opening message is not asked again', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote for my client", 'B', { trade: 'plumber' }, 'QUOTE');
  assert.equal(started.state.answers.trade, 'plumber');
  assert.match(started.text, /business name/i);
  assert.doesNotMatch(started.text, /What trade are you/i);
});

test('advanced engineer receives technical scope and BOQ prompts', () => {
  const started = startFlow(TRADES, "I'm a civil engineer preparing a quote for a client", 'B', null, 'QUOTE');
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
  assert.match(next.text, /Where is the job/i);
  next = stepFlow(TRADES, next.state, 'Midrand');
  assert.match(next.text, /BOQ\/material schedule/i);
});

test('ordinary tradesperson receives plain-language scope prompt', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote", 'B', { trade: 'plumber' }, 'QUOTE');
  assert.equal(started.state.ctx.profile, 'TRADE');
  assert.match(started.text, /business name/i);
  let state = started.state;
  state = stepFlow(TRADES, state, 'My Plumbing').state;
  state = stepFlow(TRADES, state, 'no').state;
  const next = stepFlow(TRADES, state, 'Client');
  assert.match(next.text, /What exactly needs doing/i);
});

test('job scope and site location are collected as separate required answers', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote", 'B', { trade: 'plumber' }, 'QUOTE');
  let state = started.state;
  state = stepFlow(TRADES, state, 'My Plumbing').state;
  state = stepFlow(TRADES, state, 'no').state;
  state = stepFlow(TRADES, state, 'Client').state;
  const scope = stepFlow(TRADES, state, 'Replace a 150L geyser');
  assert.equal(scope.rejected, undefined);
  const location = stepFlow(TRADES, scope.state, 'near me');
  assert.equal(location.rejected, true);
  assert.match(location.text, /job location/i);
});

test('quote arithmetic remains exact and independent of conversation profile', () => {
  assert.equal(totals([{ desc: 'test', qty: 2, unit: 2 }], false).total, 4);
  assert.deepEqual(totals([{ desc: 'test', qty: 2, unit: 2 }], true), { sub: 4, vat: 1, total: 5 });
});


test('advanced concrete scope is accepted and prompts for site details next', () => {
  const started = startFlow(TRADES, 'I am a civil engineer preparing a quote', 'B', null, 'QUOTE');
  let state = started.state;
  state = stepFlow(TRADES, state, 'civil engineer').state;
  state = stepFlow(TRADES, state, 'Engineering Works').state;
  state = stepFlow(TRADES, state, 'no').state;
  state = stepFlow(TRADES, state, 'Client').state;
  const scope = stepFlow(TRADES, state, 'Reinforced concrete foundation, 25 MPa, 300mm thick');
  assert.equal(scope.rejected, undefined);
  assert.match(scope.text, /Where is the job/i);
});

test('ambiguous scope is rejected instead of silently quoted', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote", 'B', { trade: 'plumber' }, 'QUOTE');
  let state = started.state;
  state = stepFlow(TRADES, state, 'My Plumbing').state;
  state = stepFlow(TRADES, state, 'no').state;
  state = stepFlow(TRADES, state, 'Client').state;
  const rejected = stepFlow(TRADES, state, 'sort it out');
  assert.equal(rejected.rejected, true);
  assert.match(rejected.text, /What exactly needs doing|actual work/i);
});

test('vague location such as near me is rejected, while a suburb is accepted', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote", 'B', { trade: 'plumber' }, 'QUOTE');
  let state = started.state;
  state = stepFlow(TRADES, state, 'My Plumbing').state;
  state = stepFlow(TRADES, state, 'no').state;
  state = stepFlow(TRADES, state, 'Client').state;
  state = stepFlow(TRADES, state, 'Replace a leaking kitchen pipe').state;
  const rejected = stepFlow(TRADES, state, 'near me');
  assert.equal(rejected.rejected, true);
  const accepted = stepFlow(TRADES, state, 'Midrand');
  assert.equal(accepted.rejected, undefined);
  assert.match(accepted.text, /List what you are charging/i);
});

test('validity cannot be skipped and common spoken periods are deterministic', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote", 'B', { trade: 'plumber' }, 'QUOTE');
  let state = started.state;
  state = stepFlow(TRADES, state, 'My Plumbing').state;
  state = stepFlow(TRADES, state, 'no').state;
  state = stepFlow(TRADES, state, 'Client').state;
  state = stepFlow(TRADES, state, 'Replace a leaking kitchen pipe').state;
  state = stepFlow(TRADES, state, 'Midrand').state;
  state = stepFlow(TRADES, state, 'Pipe 1 x R500').state;
  const missing = stepFlow(TRADES, state, 'skip');
  assert.equal(missing.rejected, true);
  assert.match(missing.text, /will not choose a period/i);
  const valid = stepFlow(TRADES, state, 'fortnight');
  assert.equal(valid.rejected, undefined);
  assert.match(valid.text, /optional, say \*skip\* to skip/i);
});

test('completed quote includes separately captured site location and no invented validity', () => {
  const started = startFlow(TRADES, "I'm a plumber, prepare a quote", 'B', { trade: 'plumber' }, 'QUOTE');
  let state = started.state;
  state = stepFlow(TRADES, state, 'My Plumbing').state;
  state = stepFlow(TRADES, state, 'no').state;
  state = stepFlow(TRADES, state, 'Client').state;
  state = stepFlow(TRADES, state, 'Replace a 150L geyser').state;
  state = stepFlow(TRADES, state, '71 Kelvin Road, Midrand').state;
  state = stepFlow(TRADES, state, 'Geyser 1 x R4000\nLabour 3 x R450\nCallout fee R300').state;
  state = stepFlow(TRADES, state, '14 days').state;
  const done = stepFlow(TRADES, state, 'skip');
  assert.equal(done.done, true);
  assert.match(done.text, /Job location:\* 71 Kelvin Road, Midrand/i);
  assert.match(done.text, /valid for 14 days/i);
  assert.match(done.text, /R5 650\.00/);
  assert.doesNotMatch(done.text, /14 days.*default/i);
  assert.doesNotMatch(done.text, /Consumer Protection Act|PIRB certificates can only/i);
});


test('common plumbing and electrical slang is understood without guessing', () => {
  const examples = [
    'the geyser is not heating',
    'the DB board keeps tripping',
    'the kitchen tap is dripping',
    'the toilet is blocked'
  ];
  for (const scopeText of examples) {
    const started = startFlow(TRADES, "I'm a plumber, prepare a quote", 'B', { trade: 'plumber' }, 'QUOTE');
    let state = started.state;
    state = stepFlow(TRADES, state, 'My Plumbing').state;
    state = stepFlow(TRADES, state, 'no').state;
    state = stepFlow(TRADES, state, 'Client').state;
    const result = stepFlow(TRADES, state, scopeText);
    assert.equal(result.rejected, undefined, scopeText);
    assert.match(result.text, /Where is the job/i);
  }
});
