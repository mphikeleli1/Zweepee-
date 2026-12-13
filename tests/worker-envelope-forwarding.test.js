import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Picup webhook only acknowledges after durable notification queueing', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  const start = source.indexOf("if (path === '/api/v25/webhook/picup' && method === 'POST')");
  const end = source.indexOf("\n    return new Response('Not Found'", start);
  assert.ok(start >= 0 && end > start);
  const webhook = source.slice(start, end);
  assert.match(webhook, /notificationQueued: true/);
  assert.match(webhook, /eventId: result\.eventId/);
  assert.doesNotMatch(webhook, /sendMessage\s*\(/);
  assert.match(source, /restaurant_delivery_status_notifications/);
  assert.match(source, /claimDeliveryStatusNotification/);
  assert.match(source, /finishDeliveryStatusNotification/);
});

test('WhatsApp wrapper forwards the message ID with the interpretation envelope', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(
    source,
    /sessionEngine\.handleIncomingMessage = async \(id, text, btn, loc, envelope, expectedMessageId\)/
  );
  assert.match(
    source,
    /innerHandle\(id, incoming, btn, loc, envelope, expectedMessageId\)/
  );
});

test('retired phrase-triggered escrow release is not reachable from WhatsApp session routing', async () => {
  const source = await readFile(new URL('../src/whatsapp/sessionEngine.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /buyerReleaseEscrowEarly\s*\(/);
});

test('button events carrying text still require AI classification and fail closed if unavailable', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(source, /if \(incomingForIntent\.length > 0\) \{\s*if \(env\?\.AI\)/);
  assert.match(source, /if \(frontDoorAiFailure && incomingForIntent\.length > 0\)/);
});

test('worker binds a pending conversational offer into the active-journey contract', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(source, /type: 'conversational-offer'/);
  assert.match(source, /pendingOffer\?\.command/);
  assert.match(source, /answerContract: \{ type: 'choice', values: \['yes', 'no'\] \}/);
});

test('worker binds pending restaurant stock approval into an exact YES/NO journey', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(source, /const stockApproval = savedWhatsAppSession\?\.restaurantStockApproval/);
  assert.match(source, /type: 'restaurant-stock-approval'/);
  assert.match(source, /stateVersion: Number\(stockApproval\.stateVersion\) \|\| 1/);
  assert.match(source, /answerContract: \{ type: 'choice', values: \['yes', 'no'\] \}/);
});

test('worker does not attach a competing raw-text classifier to the session engine', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /sessionEngine\.aiInterpreter\s*=/);
});

test('worker requires a stable provider message ID before processing any sender event', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(source, /if \(sender\) \{[\s\S]{0,500}claimWhatsAppInboundEvent\(env\?\.DB, providerType, inboundMessageId/);
  assert.doesNotMatch(source, /if \(sender && inboundMessageId\)\s*\{[\s\S]{0,300}claimWhatsAppInboundEvent/);
});

test('worker applies the professional-advice block before session execution', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  const gate = source.indexOf('isProfessionalAdviceRequest(frontDoorInterpretation)');
  const dispatch = source.indexOf('sessionEngine.handleIncomingMessage(sender, messageText');
  assert.ok(gate >= 0 && dispatch > gate,
    'professional-advice policy must run before session execution');
});

test('location messages with captions still pass through the AI safety gate', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(source, /if \(incomingForIntent\.length > 0\) \{\s*if \(env\?\.AI\)/);
  assert.match(source, /if \(frontDoorAiFailure && incomingForIntent\.length > 0\)/);
});


test('operations review includes stale courier-failure customer and owner notices', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  const reviewStart = source.indexOf("const staleBefore = Date.now() - 5 * 60 * 1000;");
  const reviewEnd = source.indexOf("status: 'read_only_review'", reviewStart);
  assert.ok(reviewStart >= 0 && reviewEnd > reviewStart);
  const review = source.slice(reviewStart, reviewEnd);
  assert.match(review, /courier_failure_customer_notice_state='UNCERTAIN'/);
  assert.match(review, /courier_failure_owner_notice_state='UNCERTAIN'/);
  assert.ok(review.includes("courier_failure_customer_notice_state='PROCESSING' AND o.updated_at<?"));
  assert.ok(review.includes("courier_failure_owner_notice_state='PROCESSING' AND o.updated_at<?"));
  assert.ok(review.includes("o.customer_cancel_requested_at>0"));
  assert.ok(!review.includes("o.customer_cancel_requested_at IS NOT NULL"));
  assert.ok(review.includes("AS cancellation_notification_error"));
  assert.ok(review.includes("THEN 'RESTAURANT_CONTACT_MISSING'"));
});

test('operations review includes pending and uncertain restaurant owner delivery-status notices', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  const reviewStart = source.indexOf("const staleBefore = Date.now() - 5 * 60 * 1000;");
  const reviewEnd = source.indexOf("status: 'read_only_review'", reviewStart);
  assert.ok(reviewStart >= 0 && reviewEnd > reviewStart);
  const review = source.slice(reviewStart, reviewEnd);
  assert.match(review, /owner_notification_state, owner_notification_error/);
  assert.ok(!review.includes("customer_phone, notification_state"));
  assert.ok(!review.includes("owner_phone, owner_notification_state"));
  assert.ok(review.includes("owner_notification_state IN ('PENDING','UNCERTAIN','REJECTED')"));
  assert.ok(review.includes("owner_notification_state='PROCESSING' AND updated_at<?"));
  assert.ok(review.includes(".bind(staleBefore, staleBefore).all()"));
});

test('restaurant preparation notices use independent five-minute claim timestamps', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  const migration = await readFile(
    new URL('../migrations/0062_restaurant_prep_notice_attempt_timestamps.sql', import.meta.url),
    'utf8'
  );
  const noticeColumns = [
    'prep_start_owner',
    'prep_delay_customer',
    'prep_customer_20',
    'prep_owner_20',
    'prep_customer_30',
    'prep_owner_30',
    'prep_owner_40',
    'prep_customer_45',
    'prep_owner_45'
  ];
  for (const prefix of noticeColumns) {
    assert.match(migration, new RegExp(prefix + '_notice_attempted_at INTEGER'));
    assert.ok(source.includes(`${prefix}_notice_state='PROCESSING' AND o.${prefix}_notice_attempted_at<?`));
    assert.ok(source.includes(`'${prefix}_notice_state'`) || source.includes(`SET ${prefix}_notice_state='PROCESSING'`));
  }
  assert.ok(source.includes("SET ${column}='PROCESSING', ${attemptedAtColumn}=?, updated_at=?"));
    assert.match(migration, /WHERE prep_start_owner_notice_state='PROCESSING' AND prep_start_owner_notice_attempted_at IS NULL/);
});

test('customer restaurant cancellation queues an owner notice and never sends inline', async () => {
  const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  const engine = await readFile(new URL('../src/whatsapp/sessionEngine.js', import.meta.url), 'utf8');
  const migration = await readFile(
    new URL('../migrations/0063_restaurant_order_cancellation_notifications.sql', import.meta.url),
    'utf8'
  );
  assert.match(migration, /event_id TEXT PRIMARY KEY/);
  assert.match(worker, /restaurant_order_cancellation_notifications/);
  assert.match(worker, /claimRestaurantOrderCancellationNotification/);
  assert.match(worker, /finishRestaurantOrderCancellationNotification/);
  assert.match(worker, /restaurantOrderCancellationNotifications: restaurantOrderCancellationNotifications\.results/);
  assert.ok(engine.includes('explicitCancelOrderCommand'));
  assert.ok(engine.includes('.match(/^CANCEL'));
  const cancelStart = engine.indexOf("if (!buttonPayload && (foodAction === 'CANCEL_ORDER' || explicitCancelOrderCommand))");
  const cancelEnd = engine.indexOf("if (!buttonPayload && ['PAUSE_RESTAURANT'", cancelStart);
  assert.ok(cancelStart >= 0 && cancelEnd > cancelStart);
  const cancelPath = engine.slice(cancelStart, cancelEnd);
  assert.match(cancelPath, /notificationQueued/);
  assert.doesNotMatch(cancelPath, /outbound:/);
  const buttonStart = engine.indexOf("if (buttonPayload.startsWith('tap_cancel_'))");
  const buttonEnd = engine.indexOf("if (buttonPayload.startsWith('remove_item_')", buttonStart);
  assert.ok(buttonStart >= 0 && buttonEnd > buttonStart);
  const buttonCancelPath = engine.slice(buttonStart, buttonEnd);
  assert.match(buttonCancelPath, /notificationQueued/);
  assert.doesNotMatch(buttonCancelPath, /outbound:/);
});

test('food-ready notification is tied to the exact successful ready transition', async () => {
  const menus = await readFile(new URL('../src/commerce/restaurantMenus.js', import.meta.url), 'utf8');
  const migration = await readFile(
    new URL('../migrations/0064_restaurant_prep_ready_transition.sql', import.meta.url),
    'utf8'
  );
  assert.match(migration, /ADD COLUMN prep_ready_at INTEGER/);
  const start = menus.indexOf('async confirmOrderReady(');
  const end = menus.indexOf('async reportPreparationDelay(', start);
  assert.ok(start >= 0 && end > start);
  const ready = menus.slice(start, end);
  assert.match(ready, /prep_ready_at=\?/);
  assert.match(ready, /payment_status='PAID'/);
  assert.match(ready, /payment_split_state='VERIFIED'/);
  assert.match(ready, /m\.owner_phone=\?/);
  assert.match(ready, /AND prep_ready_at=\?/);
  assert.match(ready, /:FOOD_READY/);
});
