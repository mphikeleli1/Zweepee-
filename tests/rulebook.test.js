import test from 'node:test';
import assert from 'node:assert/strict';
import { startFlow, stepFlow, classifyProblem } from '../src/lib/ruleBookEngine.js';
import { NSFAS } from '../src/lib/nsfasRuleBook.js';

test('NSFAS: classification of typical messages', () => {
  assert.equal(classifyProblem(NSFAS, 'my nsfas application was rejected'), 'APPEAL');
  assert.equal(classifyProblem(NSFAS, 'my nsfas allowance never came'), 'ALLOWANCE');
  assert.equal(classifyProblem(NSFAS, 'nsfas landlord is not paid'), 'ALLOWANCE');
  assert.equal(classifyProblem(NSFAS, 'nsfas help'), null);
});

test('NSFAS appeal: draft uses only user answers, respects 1000 chars, cites sources, claims nothing', () => {
  let r = startFlow(NSFAS, 'nsfas rejected', 'B');
  let s = r.state;
  for (const a of ['2026', 'Household income too high', 'x'.repeat(790), 'skip']) { r = stepFlow(NSFAS, s, a); s = r.state; }
  assert.equal(r.done, true);
  const m = r.text.match(/Motivation \((\d+)\/1000/);
  assert.ok(m && Number(m[1]) <= 1000);
  assert.ok(r.text.includes('Household income too high') && r.text.includes('Stellenbosch') && r.text.includes('30 days'));
  assert.ok(r.text.includes('have *not* submitted'));
  assert.ok(!/R\d{3,}|approved|guarantee/i.test(r.text.replace(/\d+\/1000/, '')));
});

test('NSFAS: too-short answers are re-asked; optional can be skipped; unclear problem asks then falls back', () => {
  let r = startFlow(NSFAS, 'nsfas help', 'B');
  assert.equal(r.state.problem, null);
  r = stepFlow(NSFAS, r.state, 'hmm');
  assert.equal(r.state.problem, null);
  r = stepFlow(NSFAS, r.state, 'hmm again');
  assert.equal(r.state.problem, 'GENERAL');
  let r2 = startFlow(NSFAS, 'nsfas rejected', 'B');
  r2 = stepFlow(NSFAS, r2.state, '2');
  assert.ok(r2.text.startsWith('I need a bit more'));
});

test('NSFAS allowance output has no triple blank lines and reads naturally', () => {
  let r = startFlow(NSFAS, 'nsfas allowance never came', 'B');
  let s = r.state;
  for (const a of ['UJ', 'Book allowance', 'November', 'skip']) { r = stepFlow(NSFAS, s, a); s = r.state; }
  assert.ok(!/\n\n\n/.test(r.text));
  assert.ok(r.text.includes('I have not received my NSFAS payment for book allowance'));
});

import { polishInstitution, polishPhrase, polishSentence } from '../src/lib/textPolish.js';
test('Text polish: fixed lists only, never guesses', () => {
  assert.equal(polishInstitution('uj'), 'University of Johannesburg');
  assert.equal(polishInstitution('Wits'), 'University of the Witwatersrand');
  assert.equal(polishInstitution('mystery college'), 'Mystery college');
  assert.equal(polishPhrase('nov'), 'November');
  assert.equal(polishPhrase('sept and oct'), 'September and October');
  assert.equal(polishSentence('parent not working pls help cos i cant pay'), "Parent not working please help because I can't pay.");
  assert.equal(polishPhrase('may'), 'May');
  assert.equal(polishPhrase('book allowance'), 'Book allowance');
});
test('NSFAS drafts are tidied but the portal reason stays word for word', () => {
  let r = startFlow(NSFAS, 'nsfas allowance never came', 'B');
  let s = r.state;
  for (const a of ['uj', 'book', 'nov', 'skip']) { r = stepFlow(NSFAS, s, a); s = r.state; }
  assert.ok(r.text.includes('University of Johannesburg') && r.text.includes('November') && r.text.includes('payment for book allowance'));
  r = startFlow(NSFAS, 'nsfas rejected', 'B'); s = r.state;
  for (const a of ['2026', 'income reqs not met', 'parent not working pls help', 'skip']) { r = stepFlow(NSFAS, s, a); s = r.state; }
  assert.ok(r.text.includes('"income reqs not met"'));
  assert.ok(r.text.includes('Parent not working please help.'));
});

import { parseItemLine, parseItems, totals, fmt, QUOTE } from '../src/lib/quoteRuleBook.js';
import { startFlow as sf, stepFlow as stf } from '../src/lib/ruleBookEngine.js';
test('quote item lines parse and maths is exact', () => {
  assert.deepEqual(parseItemLine('Tiles 20 x R150'), { desc: 'Tiles', qty: 20, unit: 15000 });
  assert.deepEqual(parseItemLine('call-out fee R350'), { desc: 'Call-out fee', qty: 1, unit: 35000 });
  assert.deepEqual(parseItemLine('Labour 2 x 450,50'), { desc: 'Labour', qty: 2, unit: 45050 });
  assert.equal(parseItemLine('hello there'), null);
  const t = totals(parseItems('Tiles 20 x R150\nCall-out fee R350').items, true);
  assert.equal(t.sub, 335000); assert.equal(t.vat, 50250); assert.equal(t.total, 385250);
  assert.equal(fmt(385250), 'R3 852.50');
});
test('quote flow: rejects unreadable lines, adds VAT only with a VAT number, never sends', () => {
  let r = sf(QUOTE, 'make me a quote', 'B'); let st = r.state;
  for (const ans of ['sipho plumbing', 'no', 'mrs dlamini']) { r = stf(QUOTE, st, ans); st = r.state; }
  r = stf(QUOTE, st, 'some work'); assert.ok(/will not guess/.test(r.text)); st = r.state;
  r = stf(QUOTE, st, 'Geyser 1 x R4500\nLabour 3 x R450'); st = r.state;
  r = stf(QUOTE, st, 'skip');
  assert.ok(r.done && r.text.includes('R5 850.00') && r.text.includes('no VAT charged') && r.text.includes('Sipho Plumbing') && r.text.includes('not* sent'));
  r = sf(QUOTE, 'invoice please', 'B'); st = r.state;
  for (const ans of ['Acme', '4001234567', 'Thabo', 'Tiles 10 x R100', 'skip']) { r = stf(QUOTE, st, ans); st = r.state; }
  assert.ok(r.text.includes('VAT 15%: R150.00') && r.text.includes('Total: R1 150.00') && r.text.includes('INVOICE'));
});
test('quote names are capitalised without damaging acronyms', () => {
  let r = sf(QUOTE, 'quote', 'B'); let st = r.state;
  for (const ans of ['busani technology solutions pty ltd', 'no', 'pika mobile', 'Tiles 2 x R10']) { r = stf(QUOTE, st, ans); st = r.state; }
  r = stf(QUOTE, st, 'skip');
  assert.ok(r.text.includes('Busani Technology Solutions Pty Ltd') && r.text.includes('Pika Mobile'));
});

import { loadLedger, saveLedger, nextNumber, addDoc, owedText, markPaid, LEDGER_COMMANDS } from '../src/lib/bizLedger.js';
test('ledger: sequential numbers, owed list, mark paid by number and by customer', async () => {
  const l = await loadLedger(null, 'x1');
  assert.equal(nextNumber(l, 'INVOICE'), 'INV-0001');
  addDoc(l, { kind: 'INVOICE', no: 'INV-0001', customer: 'Pika Mobile', total: 115000, date: '2026-12-07', business: 'B' });
  addDoc(l, { kind: 'INVOICE', no: 'INV-0002', customer: 'Mrs Dlamini', total: 585000, date: '2026-12-07', business: 'B' });
  addDoc(l, { kind: 'QUOTE', no: 'QUO-0001', customer: 'Thabo', total: 1000, date: '2026-12-07', business: 'B' });
  assert.equal(nextNumber(l, 'INVOICE'), 'INV-0003'); assert.equal(nextNumber(l, 'QUOTE'), 'QUO-0002');
  assert.ok(owedText(l).includes('R6 999.00') === false && owedText(l).includes('R7 000.00'));
  assert.ok(markPaid(l, 'INV-0001 paid').changed);
  assert.ok(markPaid(l, 'mrs dlamini paid').changed);
  assert.ok(/Every invoice/.test(owedText(l)));
  assert.ok(markPaid(l, 'bob paid').nomatch);
  await saveLedger(null, 'x1', l); assert.equal((await loadLedger(null, 'x1')).docs.length, 3);
  assert.ok(LEDGER_COMMANDS.owed.test('who owes me?') && LEDGER_COMMANDS.paid.test('INV-0001 paid') && LEDGER_COMMANDS.paid.test('pika mobile paid'));
  assert.ok(!LEDGER_COMMANDS.paid.test('order kfc and pay'));
});

import { requestApproval, decide, normaliseZaNumber, readAudit } from '../src/lib/sentinelGate.js';
import { parseSend } from '../src/lib/bizLedger.js';
test('sentinel gate: normalises SA numbers, single use, expiry, voice blocked, audit', async () => {
  assert.equal(normaliseZaNumber('082 123 4567'), '27821234567');
  assert.equal(normaliseZaNumber('+27821234567'), '27821234567');
  assert.equal(normaliseZaNumber('12345'), null);
  assert.equal(normaliseZaNumber('0441234567890'), null);
  assert.deepEqual(parseSend('send INV-0001 to 0821234567'), { kind: 'INVOICE', no: 'INV-0001', to: '0821234567' });
  assert.equal(parseSend('send invoice 3 to 082 123 4567').no, 'INV-0003');
  assert.equal(parseSend('send quote 2 to 0821234567').no, 'QUO-0002');
  assert.equal(parseSend('send me a quote'), null);
  const p = { action: 'SEND_DOCUMENT', ref: 'INV-0001', to: '27821234567', text: 'hello' };
  assert.match((await decide(null, 'g1', 'YES INV-0001')).text, /no matching pending approval/i);
  await requestApproval(null, 'g1', p, 1000);
  const generic = await decide(null, 'g1', 'YES', { now: 2000 });
  assert.ok(/needs its reference/.test(generic.text));
  const wrong = await decide(null, 'g1', 'YES QUO-0001', { now: 2000 });
  assert.ok(/does not match/.test(wrong.text));
  assert.ok(/cannot accept an approval from a voice/.test((await decide(null, 'g1', 'YES INV-0001', { viaVoice: true })).text));
  const ok = await decide(null, 'g1', 'YES INV-0001', { now: 2000 });
  assert.ok(ok.approved && ok.payload.to === '27821234567');
  assert.equal(await decide(null, 'g1', 'yes'), null); // single use
  await requestApproval(null, 'g1', p, 1000);
  assert.ok(/expired/.test((await decide(null, 'g1', 'YES INV-0001', { now: 1000 + 11 * 60 * 1000 })).text));
  await requestApproval(null, 'g1', p, 1000);
  assert.ok(/not\* sent it/.test((await decide(null, 'g1', 'NO INV-0001')).text));
  assert.ok((await readAudit(null, 'g1')).some((e) => e.event === 'approved') && (await readAudit(null, 'g1')).some((e) => e.event === 'expired'));
});
test('send/paid commands tolerate spaces in INV numbers', () => {
  assert.equal(parseSend('Send inv -0003 to 0824620180').no, 'INV-0003');
  assert.equal(parseSend('send INV 3 to 0824620180').no, 'INV-0003');
  assert.ok(LEDGER_COMMANDS.paid.test('inv -0003 paid'));
});
test('accented keyboard typos are normalised before command matching', () => {
  const plain = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '');
  assert.equal(parseSend(plain('Send iñv-0003 to 0813769388')).no, 'INV-0003');
});

import { TRADES } from '../src/lib/tradesRuleBook.js';
test('trades quote: exact maths, CPA elements, validity date, sourced plumber note, no invented facts', () => {
  let r = sf(TRADES, "i'm a plumber, quote", 'B'); let st = r.state;
  const answers = ['plumber', 'sipho plumbing', 'no', 'mrs dlamini', 'replace a 150L geyser', '12 Vilakazi Street, Soweto', 'Geyser 150L 1 x R4500\nLabour 3 x R450', 'abc', '14', 'skip'];
  for (const ans of answers) { r = stf(TRADES, st, ans); st = r.state; }
  assert.ok(r.done && r.text.includes('R5 850.00') && r.text.includes('valid for 14 days') && r.text.includes('Work to be done:* Replace a 150L geyser')); assert.ok(!/PIRB certificates can only/.test(r.text));
  let e = sf(TRADES, 'x', 'B'); st = e.state;
  for (const ans of ['electrician', 'spark co', 'no', 'bob', 'rewire the kitchen plugs', '12 Vilakazi Street, Soweto', 'Cable 1 x R900', '7', 'skip']) { e = stf(TRADES, st, ans); st = e.state; }
  assert.ok(!/PIRB/.test(e.text));
});

import { WhatsAppSessionEngine as WSE } from '../src/whatsapp/sessionEngine.js';
test('typed YES cannot approve a checkout while the explicit checkout button is required', async () => {
  const engine = new WSE();
  engine.antiAbuse.screenInboundMessage = async () => ({ isBlocked: false });
  engine.getSession = async () => ({
    step: 'STATE_AWAITING_APPROVAL',
    transactionId: 'food-tx-1',
    cart: [{ id: 'item-1' }]
  });
  engine.saveSession = async () => {};
  const result = await engine.handleIncomingMessage('27829990002', 'YES');
  assert.match(result.text, /use the \*Approve\* or \*Cancel\* button/i);
  assert.match(result.text, /Nothing has been charged or submitted/i);
});
test('Sentinel reference approval is handled before active quote and job journeys', async () => {
  const engine = new WSE();
  let abuseScreened = false;
  engine.antiAbuse.screenInboundMessage = async () => {
    abuseScreened = true;
    return { isBlocked: false };
  };
  engine.getSession = async () => ({ flow: { rb: 'QUOTE', step: 2 }, jobOnboardingActive: true });
  const waId = '27829990001';
  await requestApproval(null, waId, {
    action: 'SEND_DOCUMENT',
    ref: 'INV-TEST-01',
    to: '27821234567',
    text: 'The exact approved invoice message'
  });
  const result = await engine.handleIncomingMessage(waId, 'YES INV-TEST-01');
  assert.equal(abuseScreened, true);
  assert.equal(result.outbound[0].ref, 'INV-TEST-01');
  assert.equal(result.outbound[0].text, 'The exact approved invoice message');
});

test('flights are off by default: no invented offer, no stale-button payment', async () => {
  const eng = new WSE();
  assert.equal(eng.flightsLive, false);
  const r = await eng.handleIncomingMessage('27820001111', 'search_flights_retry', null);
  assert.ok(/not switched on/.test(r.text) && !/R1,?250/.test(r.text));
  const b = await eng.handleIncomingMessage('27820001111', 'x', 'flight_concierge_abc');
  assert.ok(!/R1,?600|payment/i.test(b.text || ''));
});
import { flowExpired } from '../src/lib/ruleBookEngine.js';
test('flows expire when idle and the trade question rejects sentences', () => {
  const st = sf(TRADES, "i'm a plumber quote", 'B').state;
  assert.equal(flowExpired(st), false);
  assert.equal(flowExpired(st, Date.now() + 31 * 60 * 1000), true);
  const r = stf(TRADES, st, 'Book me flight to cpt');
  assert.ok(/word or two/.test(r.text) && r.state.i === 0);
  assert.ok(stf(TRADES, r.state, 'plumber').text.includes('business name'));
});

import { fastLane } from '../src/lib/quoteRuleBook.js';
import { loadBizProfile, saveBizProfile, clearBizProfile, CLEAR_PROFILE_COMMAND } from '../src/lib/bizProfile.js';
test('fast lane reads items, customer and validity from one message; never guesses', () => {
  const a = fastLane('Quote for Ndakes: Geyser 150L 1 x R4500; Labour 3 x R450; valid 14 days');
  assert.equal(a.prefill.customer, 'Ndakes'); assert.equal(a.prefill.valid, '14');
  assert.equal(parseItems(a.prefill.items).items.length, 2);
  const b = fastLane('quote for my customer: Tiles 10 x R100, Labour R500');
  assert.equal(b.prefill.customer, undefined); assert.equal(parseItems(b.prefill.items).items.length, 2);
  assert.deepEqual(fastLane('make me a quote').prefill, {});
  assert.deepEqual(fastLane('I need a plumber in randburg').prefill, {});
});
test('prefilled flow skips known questions and asks only what is missing', async () => {
  const pre = { business: 'Sipho Plumbing', vat: 'no', trade: 'plumber', customer: 'Ndakes', items: 'Geyser 1 x R4500.00', valid: '14' };
  let r = sf(TRADES, 'quote', 'B', pre);
  assert.ok(/Question 5 of 9/.test(r.text));
  r = stf(TRADES, r.state, 'replace a geyser at 12 vilakazi street');
  r = stf(TRADES, r.state, '12 Vilakazi Street, Soweto');
  assert.ok(/Any note/.test(r.text)); r = stf(TRADES, r.state, 'skip');
  assert.ok(r.done && r.text.includes('R4 500.00') && r.text.includes('Ndakes'));
});
test('business profile saves, loads, clears', async () => {
  assert.equal(await loadBizProfile(null, 'p1'), null);
  await saveBizProfile(null, 'p1', { business: 'Acme', vat: 'no', trade: 'plumber' });
  assert.equal((await loadBizProfile(null, 'p1')).business, 'Acme');
  assert.ok(CLEAR_PROFILE_COMMAND.test('change business details'));
  await clearBizProfile(null, 'p1'); assert.equal(await loadBizProfile(null, 'p1'), null);
});
test('fast lane handles a one-line message with commas and a trailing validity', () => {
  const f = fastLane('Send quote for Mrs Zulu: pipe 5×R80, labour R600, valid for 7 days');
  assert.equal(f.prefill.customer, 'Mrs Zulu'); assert.equal(f.prefill.valid, '7');
  const it = parseItems(f.prefill.items).items;
  assert.equal(it.length, 2); assert.equal(it[0].unit, 8000); assert.equal(it[1].unit, 60000);
});
test('messy real-world typing: no colons, no semicolons, caps, k prices, and/&/+ separators', () => {
  const t = (x) => fastLane(x).prefill;
  const f1 = t('send quote for Mrs Zulu pipe 5xR80 labour R600 valid for 7 days');
  assert.equal(f1.items, undefined); // cannot tell where the customer ends: asks instead of guessing
  assert.equal(f1.valid, '7');
  const f2 = t('QUOTE FOR ZULU - PIPE 5 X R80 AND LABOUR R600');
  assert.equal(parseItems(f2.items).items.length, 2); assert.equal(f2.customer.toLowerCase(), 'zulu');
  const f3 = t('make me a quote geyser R4k labour 3 x r450 callout R300');
  assert.deepEqual(parseItems(f3.items).items.map((i) => i.unit), [400000, 45000, 30000]);
  assert.equal(parseItemLine('geyser R4,500').unit, 450000);
  assert.equal(parseItemLine('tiles 10*R100').unit, 10000);
  assert.deepEqual(parseItems('pipe 5 x R80 & labour R600 + callout R300').items.length, 3);
  assert.equal(parseItems('Nuts and bolts R50').items.length, 1); // "and" inside a name is not a separator
});
import { customerValidate } from '../src/lib/quoteRuleBook.js';
test('glued "3 xr450" is a price; a sentence is not a customer name', () => {
  assert.equal(parseItems(fastLane('make me a quote geyser R4k labour 3 xr450').prefill.items).items.length, 2);
  assert.ok(fastLane('make me a quote geyser R4k labour 3 xr450').prefill.items);
  assert.ok(customerValidate('make me a quote geyser R4k labour 3 xr450'));
  assert.ok(customerValidate('please can you make the quote for me today before the end of the week'));
  assert.equal(customerValidate('Mrs Zulu'), null); assert.equal(customerValidate('Pika Mobile'), null);
});

import { looksLikeNewRequest, reask } from '../src/lib/ruleBookEngine.js';
test('a question is a new request; an answer is not; a rejected answer counts fails', () => {
  assert.ok(looksLikeNewRequest('what is nsfas?') && looksLikeNewRequest('how much do I owe') && looksLikeNewRequest('Is it ready?'));
  assert.ok(looksLikeNewRequest('Find a plumber') && looksLikeNewRequest('Find me a plumber') && looksLikeNewRequest('Hire an electrician'));
  assert.ok(!looksLikeNewRequest('Mrs Zulu') && !looksLikeNewRequest('replace a geyser at 12 Vilakazi Street') && !looksLikeNewRequest('14'));
  let r = sf(TRADES, "i'm a plumber quote", 'B'); let st = r.state;
  r = stf(TRADES, st, 'a'); assert.equal(r.state.fails, 1); assert.ok(r.rejected);
  r = stf(TRADES, r.state, 'plumber'); assert.equal(r.state.fails, 0);
  assert.ok(/carry on/.test(reask(TRADES, r.state)));
});
import { fixQuoteWords } from '../src/lib/quoteRuleBook.js';
test('typos and local words are understood; sentences never become item names', () => {
  assert.equal(fixQuoteWords('make me a qoute'), 'make me a quote');
  assert.equal(fixQuoteWords('invioce pls'), 'invoice pls');
  assert.equal(fixQuoteWords('ngicela i-quote ye geyser'), 'ngicela quote ye geyser');
  assert.equal(fixQuoteWords('maak vir my a kwotasie'), 'maak vir my a quote');
  assert.equal(fastLane('ok so I need to do a quote for mrs zulu its pipe 5 x R80 and labour R600 valid 7 days').prefill.items, undefined);
  assert.ok(fastLane('make me a quote geyser R4k labour 3 xr450').prefill.items);
});

import { tidyQualification } from '../src/lib/textPolish.js';
import { buildCv } from '../src/employment/cvBuilder.js';
test('CV tidies the qualification and never copies the complaint sentence', () => {
  assert.equal(tidyQualification('I said I hav a BCom degree'), 'BCom degree');
  assert.equal(tidyQualification('my qualification is a diploma in IT'), 'Diploma in IT');
  assert.equal(tidyQualification('BSc CompSci at Wits'), 'BSc CompSci at Wits');
  const cv = buildCv({ name: 'Busani', jobProfile: { qualification: 'I said I hav a BCom degree', cvVerification: { qualification: true }, noticePeriod: 'Immediately' } });
  assert.ok(cv.includes('BCom degree') && !cv.includes('I said'));
});


test('phone-call approval: preview names the destination and purpose; typed YES is single-use', async () => {
  const preview = await requestApproval(null, 'call-user', {
    action: 'PLACE_PHONE_CALL',
    ref: 'CALL-test',
    to: '+27821234567',
    text: 'Confirm the appointment'
  });
  assert.match(preview, /place a phone call/i);
  assert.match(preview, /\+27821234567/);
  assert.match(preview, /Confirm the appointment/);
  const approved = await decide(null, 'call-user', 'YES CALL-TEST');
  assert.equal(approved.approved, true);
  assert.equal(approved.payload.action, 'PLACE_PHONE_CALL');
  assert.equal(await decide(null, 'call-user', 'YES'), null);
});
