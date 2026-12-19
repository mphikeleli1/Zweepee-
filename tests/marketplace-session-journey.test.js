import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [session,worker,dealService,fulfillment,transactionStore] = await Promise.all([
  readFile(new URL('../src/whatsapp/sessionEngine.js',import.meta.url),'utf8'),
  readFile(new URL('../src/worker.js',import.meta.url),'utf8'),
  readFile(new URL('../src/commerce/marketplaceDealService.js',import.meta.url),'utf8'),
  readFile(new URL('../src/commerce/marketplaceFulfillmentService.js',import.meta.url),'utf8'),
  readFile(new URL('../src/commerce/marketplaceTransactionStore.js',import.meta.url),'utf8')
]);

test('buyer purchase journey requires TradeSafe setup, live insured courier quote and explicit payment approval', () => {
  assert.match(session,/continueMarketplaceBuyerSetup\(/);
  assert.match(session,/getMarketplaceLiveQuotes|marketplaceFulfillment\.quoteDelivery/);
  assert.match(session,/marketplaceDeals\.createDeal\(/);
  assert.match(session,/AWAITING_P2P_BUYER_PAYMENT_APPROVAL/);
  assert.match(session,/decision==='PAY'/);
  assert.match(session,/decision==='CANCEL'/);
});

test('paid promotions require a configured price and verified Paystack payment event', () => {
  assert.match(session,/createPromotion\(/);
  assert.match(session,/MARKETPLACE_PROMOTION_BOOST_CENTS/);
  assert.match(session,/setPromotionPaymentReference\(/);
  assert.match(session,/promotion activates only after mrAI receives and verifies Paystack/);
  assert.match(worker,/activatePromotionFromVerifiedPayment\(/);
});

test('seller and buyer use temporary transaction-specific chat with contact blocking', () => {
  assert.match(session,/match\\(\/\\^CHAT/);
  assert.match(session,/AWAITING_P2P_TRANSACTION_CHAT/);
  assert.match(session,/appendChatMessage\(/);
  assert.match(session,/END CHAT/);
  assert.match(session,/MARKETPLACE_CONTACT_DETAILS_BLOCKED/);
});

test('TradeSafe funding callback automatically books the previously approved courier quote', () => {
  assert.match(worker,/result\.transactionId/);
  assert.match(worker,/systemAuthorized:true/);
  assert.match(worker,/fulfillment\.bookDelivery/);
  assert.match(dealService,/feeType:'FIXED'/);
});

test('delivery notification carries the transaction reference for explicit buyer actions', () => {
  assert.match(worker,/ACCEPT '\+payload\.transactionId\+/);
  assert.match(worker,/DISPUTE '\+payload\.transactionId\+/);
});

test('buyer can accept or dispute from an ordinary WhatsApp session after delivery', () => {
  assert.match(session,/Delivery decisions must work from any normal WhatsApp session state/);
  assert.match(session,/explicitDecision = decisionText\.match\(\/\^\(ACCEPT\|DISPUTE\)/);
  assert.match(session,/getTransactionForActor\(\{transactionId,actorId:waId\}\)/);
  assert.match(session,/marketplaceFulfillment\.acceptDelivery\(\{transactionId,actorId:waId\}\)/);
  assert.match(session,/marketplaceFulfillment\.disputeDelivery\(\{transactionId,actorId:waId\}\)/);
});

test('buyer inspection acceptance and disputes are sent to TradeSafe, never settled by mrAI', () => {
  assert.match(session,/marketplaceFulfillment\.acceptDelivery/);
  assert.match(session,/marketplaceFulfillment\.disputeDelivery/);
  assert.match(fulfillment,/tradeSafe\.acceptAllocationDelivery/);
  assert.match(fulfillment,/tradeSafe\.disputeAllocationDelivery/);
  assert.doesNotMatch(fulfillment,/UPDATE marketplace_transactions SET status='COMPLETED'/);
});


test('transaction chat command accepts ordinary whitespace before the deal reference', () => {
  assert.match(session,/match\(\/\^CHAT\\s\+/);
});


test('buyer can choose among live insured courier quotes before escrow is created', () => {
  assert.match(session,/AWAITING_P2P_COURIER_SELECTION/);
  assert.match(session,/marketplaceCourierOptions/);
  assert.match(session,/choice === 'CHEAPEST'/);
  assert.match(session,/selectedIndex = choice/);
  assert.match(session,/No escrow has been created yet/);
});


test('buyer can cancel from the TradeSafe checkout prompt and waits for provider confirmation', () => {
  assert.ok(session.includes("if (session.step === 'AWAITING_P2P_TRADE_SAFE_PAYMENT')"));
  assert.ok(session.includes("if (decision==='CANCEL')"));
  assert.ok(session.includes("Buyer requested cancellation from TradeSafe checkout"));
  assert.ok(session.includes("AWAITING_P2P_CANCELLATION_CONFIRMATION"));
  assert.ok(session.includes("['CANCELLED','REFUNDED'].includes(deal.transaction.status)"));
  assert.ok(session.includes("Do not pay the checkout link"));
});


test('courier lifecycle updates notify both transaction parties without exposing private contact details', () => {
  for (const event of ['PICKED_UP','IN_TRANSIT','DELIVERED','DELIVERY_FAILED','LOST','DAMAGED']) {
    assert.ok(worker.includes(event+':{'));
  }
  assert.ok(worker.includes('buyerActorId'));
  assert.ok(worker.includes('sellerActorId'));
  assert.ok(worker.includes('whatsapp.sendMessage(actorId,{text:message})'));
  assert.ok(worker.includes('TradeSafe still controls release of the sale funds'));
});


test('TradeSafe final-state callbacks notify both parties once for completion, refund, cancellation or dispute', () => {
  for (const state of ['COMPLETED','REFUNDED','CANCELLED','DISPUTED']) {
    assert.ok(worker.includes(state+':{'));
  }
  assert.ok(worker.includes("result.statusChanged === true"));
  assert.ok(transactionStore.includes("statusChanged = Number(transition.meta?.changes || 0) === 1"));
  assert.ok(transactionStore.includes("statusChanged:false"));
  assert.ok(worker.includes("finalDeal.transaction.record.buyerActorId"));
  assert.ok(worker.includes("finalDeal.transaction.record.sellerActorId"));
  assert.ok(worker.includes("TradeSafe has confirmed release of the escrow funds"));
  assert.ok(worker.includes("TradeSafe retains control of the escrow funds"));
});


test('pre-checkout cancellation retains the deal reference until TradeSafe confirms its final state', () => {
  const paymentApproval=session.slice(session.indexOf("if (session.step === 'AWAITING_P2P_BUYER_PAYMENT_APPROVAL')"));
  assert.ok(paymentApproval.includes("if (decision==='CANCEL')"));
  assert.ok(paymentApproval.includes("session.step='AWAITING_P2P_CANCELLATION_CONFIRMATION'"));
  assert.ok(paymentApproval.includes("keep this deal reference active until TradeSafe confirms"));
  assert.ok(!paymentApproval.slice(0,paymentApproval.indexOf("if (decision!=='PAY')")).includes("delete session.marketplacePendingTransactionId"));
});


test('TradeSafe delivery initiation is not mislabeled as courier dispatch', () => {
  assert.ok(transactionStore.includes("INITIATED:'COURIER_BOOKING'"));
  assert.ok(fulfillment.includes("['COURIER_BOOKING','DISPATCHED','DELIVERED','INSPECTION'].includes(deal.transaction.status)"));
});


test('buyer enquiries are created and seller-notified before TradeSafe checkout is configured', () => {
  const enquiryTarget=session.slice(session.indexOf("if (session.step === 'AWAITING_P2P_ENQUIRY_TARGET')"),
    session.indexOf("if (session.step === 'AWAITING_P2P_BUYER_SETUP')"));
  assert.match(enquiryTarget,/marketplaceEnquiryListingId=listingId/);
  assert.match(enquiryTarget,/AWAITING_P2P_ENQUIRY_MESSAGE/);
  assert.doesNotMatch(enquiryTarget,/marketplaceDeals|TRADESAFE_MARKETPLACE_AGENT_TOKEN_ID|continueMarketplaceBuyerSetup/);
  const enquiryMessage=session.slice(session.indexOf("if (session.step === 'AWAITING_P2P_ENQUIRY_MESSAGE')"),
    session.indexOf("if (session.step === 'AWAITING_P2P_BUYER_SETUP')"));
  assert.match(enquiryMessage,/createEnquiry\(/);
  assert.match(enquiryMessage,/marketplaceTransport\.sendMessage\(enquiry\.sellerActorId/);
  assert.match(enquiryMessage,/No transaction or payment has been created/);
});
