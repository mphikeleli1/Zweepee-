import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGoogleConnectionResultMessage } from '../src/worker.js';
import { WhatsAppUIBuilder } from '../src/whatsapp/uiBuilder.js';
import { renderRuleBook } from '../src/whatsapp/ruleBookRender.js';
import { formatOrchestrationPlan, formatOrchestrationStatus } from '../src/intentLayer.js';
import { HEAVYWEIGHT_GUIDES } from '../src/lib/heavyweightGuides.js';
import { P2PCommerceEngine } from '../src/trust/p2pFeatures.js';
import { renderWhatsAppCoreOutcome } from '../src/core/transport/whatsappCoreResponse.js';
import { formatProjectReminderStatus, formatProjectReminderCount } from '../src/core/presentation/plainLanguage.js';
import { getCustomerFoodOrderStatus } from '../src/commerce/foodOrderOperations.js';
import { AgentFactory } from '../src/agents/factory.js';

test('Google connection messages explain access in everyday language', () => {
  const connected = buildGoogleConnectionResultMessage({
    email: 'person@example.com',
    requestedCapabilities: ['gmail', 'drive'],
    grantedCapabilities: ['gmail', 'drive']
  });
  assert.match(connected, /Your Gmail, Google Drive and Docs access is ready/);
  assert.match(connected, /ask you first/);
  assert.doesNotMatch(connected, /permission|identity linked|OAuth|API/i);

  const partial = buildGoogleConnectionResultMessage({
    email: 'person@example.com',
    requestedCapabilities: ['gmail', 'calendar'],
    grantedCapabilities: ['gmail']
  });
  assert.match(partial, /I can use: Gmail/);
  assert.match(partial, /I can't use: Google Calendar yet/);
});

test('flight and order screens avoid internal booking and delivery terms', () => {
  const ui = new WhatsAppUIBuilder();
  const options = ui.renderFlightOptionsScreen({
    flight: { priceCents: 100000, airline: 'Airlink', route: 'JNB to CPT', departureTime: '08:00', offerId: 'offer-1' }
  });
  assert.match(options.text, /Booking help/);
  assert.doesNotMatch(options.text, /concierge|provider/i);
  assert.match(options.buttons[1].reply.title, /Booking help/);

  const booked = ui.renderFlightBookedScreen({ pnr: 'ABC123', eTicketUrl: null });
  assert.match(booked.text, /booking is confirmed/);
  assert.doesNotMatch(booked.text, /provider/i);

  const live = ui.renderLiveOrderScreen({
    orderId: 'order-1', status: 'PAYMENT_PENDING', courierName: 'Courier', driverName: 'Driver', etaMinutes: 5
  });
  assert.match(live.text, /Waiting for payment/);
  assert.match(live.text, /Estimated arrival/);
  assert.doesNotMatch(live.text, /PAYMENT_PENDING|ETA/i);

  const confirm = ui.renderConfirmScreen({ transactionId: 'order-1', totalCustomerPaysCents: 10000, isP2P: true });
  assert.match(confirm.text, /Both the buyer and seller must approve/);
  assert.match(confirm.text, /payment release code/);
  assert.doesNotMatch(confirm.text, /escrow|authorize/i);
});

test('employment screens use job-seeker language, not recruitment jargon', () => {
  const ui = new WhatsAppUIBuilder();
  const screen = ui.renderEmploymentPackScreen({ candidateName: 'Sam', transactionId: null });
  assert.match(screen.text, /Job seeker/);
  assert.match(screen.text, /Job-seeker service: FREE/);
  assert.doesNotMatch(screen.text, /Candidate service|vacancy-specific|Phase 1/i);
});

test('older preparation routes never display internal rule-book or connection labels', () => {
  const rendered = renderRuleBook({
    fourVerbs: {
      understand: 'SARS Schedule 3 customs duty rebate pack',
      locate: 'SARS EDI Gateway API',
      prepare: 'Customs payload',
      track: 'Provider status'
    },
    fetcherOutputOrGap: 'SARS API (DECLARED_GAP)',
    sentinelPause: 'Y',
    sentinelPauseLocation: 'Before filing'
  });
  assert.match(rendered, /I can help organise the information/);
  assert.match(rendered, /Nothing has been filed, sent or paid/);
  assert.doesNotMatch(rendered, /Schedule 3|Gateway|API|Provider|DECLARED_GAP|Sentinel/i);
});

test('multi-request summaries translate internal service states into plain language', () => {
  const plan = { tasks: [{
    id: 1, summary: 'Prepare my tax documents', destination: 'INTERNAL_DESTINATION',
    providerStatus: 'NO_VERIFIED_ROUTE', missing: ['tax year']
  }] };
  const formatted = formatOrchestrationPlan(plan);
  assert.match(formatted, /No working connection is ready yet/);
  assert.match(formatted, /I still need: tax year/);
  assert.doesNotMatch(formatted, /INTERNAL_DESTINATION|NO_VERIFIED_ROUTE|Execution status|Destination:/);

  const status = formatOrchestrationStatus({ tasks: [{
    id: 1, summary: 'Prepare my tax documents', destination: 'INTERNAL_DESTINATION',
    providerStatus: 'INTERNAL_STATE', status: 'PREPARATION_READY', missing: []
  }] });
  assert.match(status, /Ready for you to review/);
  assert.doesNotMatch(status, /INTERNAL_DESTINATION|INTERNAL_STATE|PREPARATION_READY/);
});

test('public-service guides explain common short forms instead of assuming prior knowledge', () => {
  assert.match(HEAVYWEIGHT_GUIDES.SASSA.steps[0].question, /Social Relief of Distress \(SRD\)/);
  assert.match(HEAVYWEIGHT_GUIDES.TENDERS.steps[2].question, /government's supplier list/);
  assert.match(HEAVYWEIGHT_GUIDES.HEALTH.steps[0].question, /essential medical treatment/);
  assert.match(HEAVYWEIGHT_GUIDES.BUSINESS_REGULATORY.steps[0].question, /Construction Industry Development Board \(CIDB\)/);
});

test('professional questions explain specialist short forms when first introduced', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const architect = getWorkHistoryQuestions({ data: { targetRole: 'architect' } }).map(item => item.prompt).join(' ');
  assert.match(architect, /computer-aided design \(CAD\)/);
  assert.match(architect, /South African National Standards \(SANS\)/);
  assert.match(architect, /South African Council for the Architectural Profession \(SACAP\)/);

  const factory = getWorkHistoryQuestions({ data: { targetRole: 'factory manager' } }).map(item => item.prompt).join(' ');
  assert.match(factory, /enterprise resource planning \(ERP\)/);
  assert.match(factory, /manufacturing execution systems \(MES\)/);
});

test('payment messages use everyday language and do not claim identity verification', () => {
  const engine = new P2PCommerceEngine(null);
  const hold = engine.createP2PEscrowHold({
    transactionId: 'deal-1', buyerId: 'buyer-1', sellerId: 'seller-1', amountCents: 25000
  });
  assert.match(hold.noticeText, /Payment protection is active/);
  assert.match(hold.noticeText, /approved courier must deliver/);
  assert.doesNotMatch(hold.noticeText, /escrow|Paystack Pure|transaction workflow/i);

  for (let i = 0; i < 5; i++) engine.recordCompletedDeal('seller-1');
  const seller = engine.getSellerTrustProfile('seller-1');
  assert.equal(seller.isVerifiedSeller, false);
  assert.equal(seller.hasStrongTransactionHistory, true);
  assert.match(seller.badgeText, /strong transaction history/i);
  assert.doesNotMatch(seller.badgeText, /verified|100% safety/i);
});

test('saved-request replies do not expose internal task wording', () => {
  const result = renderWhatsAppCoreOutcome({ ok: true, outcome: 'INBOUND_EVENT_TASK_QUEUED' });
  assert.match(result.text, /saved your new request/);
  assert.doesNotMatch(result.text, /task/i);
});

test('project reminder updates translate internal reminder states into plain language', () => {
  const latest = formatProjectReminderStatus({
    reminderKind: 'LEAD_TIME', state: 'SENT', deliveryStatus: 'DELIVERED'
  });
  assert.equal(latest, 'Before the due date — Sent — Delivered');
  const count = formatProjectReminderCount({ deliveryStatus: 'READ', count: 2 });
  assert.equal(count, 'Opened: 2');
  assert.doesNotMatch(latest + count, /LEAD_TIME|DELIVERED|READ|SENT/);
});

test('food order updates avoid payment and delivery jargon', () => {
  const waiting = getCustomerFoodOrderStatus({
    status: 'PAYMENT_PENDING', payment_status: 'PENDING', quote_expires_at: 9999999999999
  }, 1000);
  assert.match(waiting.message, /payment service to confirm your payment/);
  assert.doesNotMatch(waiting.message, /Paystack|verified/i);

  const paid = getCustomerFoodOrderStatus({ status: 'PAID', payment_status: 'PAID' }, 1000);
  assert.match(paid.message, /payment is confirmed/);

  const failed = getCustomerFoodOrderStatus({ status: 'DELIVERY_FAILED' }, 1000);
  assert.match(failed.message, /Support needs to help/);
  assert.doesNotMatch(failed.message, /intervention/i);
});


test('business setup errors use ordinary language', () => {
  const factory = new AgentFactory(null);
  assert.throws(() => factory.activate('missing'), /I couldn't find the saved business setup/);
  assert.throws(() => factory.collectData('missing', {}), /I couldn't find the saved business setup/);
  assert.doesNotThrow(() => {
    try { factory.activate('missing'); } catch (error) {
      assert.doesNotMatch(error.message, /Draft agent|not found|agentId/i);
      throw error;
    }
  }, /I couldn't find the saved business setup/);
});
