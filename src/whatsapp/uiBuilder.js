import { centsToRandsFormatted } from '../lib/money.js';
import { translate } from '../lib/i18n.js';

/**
 * Strict 20-character WhatsApp button title clamp & formatter.
 * Clamps button titles to 20 characters maximum (WhatsApp Business Cloud API hard cap).
 */
export function clampButtonTitle(title, maxChars = 20) {
  if (!title) return '';
  const str = String(title).trim();
  if (str.length <= maxChars) return str;
  return str.substring(0, maxChars).trim();
}

/**
 * Helper to build a WhatsApp reply button with strict 20-char capped title.
 */
export function buildButton(id, title) {
  return {
    type: 'reply',
    reply: {
      id,
      title: clampButtonTitle(title)
    }
  };
}

/**
 * Format 20-digit STS meter token into readable 4-digit groups (e.g. 0419 8812 9940 1283 7741)
 */
export function formatMeterToken(token) {
  const clean = String(token || '').replace(/[^0-9]/g, '');
  if (clean.length !== 20) return token;
  return clean.match(/.{1,4}/g).join(' ');
}

export class WhatsAppUIBuilder {
  /**
   * FLIGHT OPTIONS SCREEN (FREE vs CONCIERGE ALL-IN SINGLE TOTAL)
   * Calm 2-sentence intro, zero backend jargon, progressive breakdown, strict 20-char buttons.
   */
  renderFlightOptionsScreen({ flight, feeCents = 35000 }) {
    const flightRands = centsToRandsFormatted(flight.priceCents);
    const totalAllInCents = flight.priceCents + feeCents;
    const totalAllInRands = centsToRandsFormatted(totalAllInCents);

    return {
      type: 'FLIGHT_OPTIONS_SCREEN',
      text: `✈️ *Flight Offer Found*\n` +
        `───────────────\n\n` +
        `Found *${flight.airline}* ${flight.route} departing at *${flight.departureTime}*.\n` +
        `💵 *Flight Price:* ${flightRands}\n\n` +
        `Choose your booking preference:\n\n` +
        `*Option 1: Free* — I'll send you a booking link (${flightRands})\n` +
        `*Option 2: Concierge (${totalAllInRands})* — I book it, handle check-in, and manage changes *(Flight + Concierge Included)*`,
      buttons: [
        buildButton(`flight_free_${flight.offerId}`, `🔗 Free (${flightRands})`),
        buildButton(`flight_concierge_${flight.offerId}`, `🛎️ Concierge`)
      ]
    };
  }

  /**
   * Apple UX: Calm Job Triage Screen
   */
  renderJobTriageScreen() {
    return {
      type: 'JOB_TRIAGE_SCREEN',
      text: `💼 *Find Work or Hire Staff*\n\n` +
        `We connect verified workers and professionals directly with top employers. How can we help you today?`,
      buttons: [
        buildButton('job_path_pro', 'Professional Roles'),
        buildButton('job_path_trades', 'Service & Trades'),
        buildButton('job_path_hire', 'I Want to Hire')
      ]
    };
  }

  /**
   * Apple UX: Work Arrangement Selector
   */
  renderWorkArrangementScreen() {
    return {
      type: 'WORK_ARRANGEMENT_SCREEN',
      text: `🏢 *Preferred Work Setup*\n\n` +
        `Select how you prefer to work so we only introduce relevant roles.`,
      buttons: [
        buildButton('work_setup_hybrid', 'Hybrid / Flexible'),
        buildButton('work_setup_remote', '100% Remote'),
        buildButton('work_setup_onsite', 'On-Site / Office')
      ]
    };
  }

  /**
   * FLIGHT CONCIERGE PAYMENT LINK SCREEN - SINGLE ALL-IN TOTAL DISPLAY
   */
  renderFlightConciergePaymentScreen({ paymentUrl, flightPriceCents = 95000, feeCents = 35000, totalAllInCents = 130000, expiryMins = 20 }) {
    const totalRands = centsToRandsFormatted(totalAllInCents);
    const flightRands = centsToRandsFormatted(flightPriceCents);
    const feeRands = centsToRandsFormatted(feeCents);

    return {
      type: 'FLIGHT_CONCIERGE_PAYMENT_SCREEN',
      text: `Tap to pay ${totalRands} Flight & Concierge: ${paymentUrl}\n\n` +
        `Your seat hold is confirmed for ${expiryMins} minutes. Tap the payment link to confirm your booking and automated boarding pass.\n\n` +
        `📋 *Price Breakdown (Combined into One Single Total):*\n` +
        `• Airline Ticket: ${flightRands}\n` +
        `• Concierge Booking & Check-in Fee: ${feeRands}\n` +
        `💳 *ONE TOTAL YOU PAY:* *${totalRands}*\n\n` +
        `This covers: error-proof booking, check-in, WhatsApp boarding pass, and change support.\n\n` +
        `⚠️ *Terms:* Non-refundable once booking is initiated. Flight refund subject to airline fare rules. Seat hold expires in ${expiryMins} minutes.`
    };
  }

  /**
   * FLIGHT BOOKED CONFIRMATION SCREEN WITH TAX INVOICE & GROUND TRANSFER BUTTONS
   */
  renderFlightBookedScreen({ pnr, eTicketUrl }) {
    let text = `Booked! Your reference is *${pnr}*.\n\n` +
      `Check-in opens 24h before departure — I'll send your boarding pass then.`;

    if (eTicketUrl) {
      text += `\n\n📄 *Ticket Details:* ${eTicketUrl}`;
    }

    return {
      type: 'FLIGHT_BOOKED_SCREEN',
      text,
      buttons: [
        buildButton(`request_ground_transfer_${pnr}`, '🚗 Airport Transfer'),
        buildButton(`request_tax_invoice_${pnr}`, '🧾 Tax Invoice')
      ]
    };
  }

  /**
   * GROUND TRANSFER SCREEN
   */
  renderGroundTransferScreen({ transfer }) {
    return {
      type: 'GROUND_TRANSFER_SCREEN',
      text: `🚗 *Airport Transfer Arranged*\n` +
        `───────────────\n\n` +
        `Your airport transfer with ${transfer.provider} has been arranged. Access your digital voucher below.\n\n` +
        `• *Provider:* ${transfer.provider}\n` +
        `• *Voucher Code:* *${transfer.voucherCode}*\n` +
        `• *Pickup Point:* ${transfer.pickupPoint}\n` +
        `• *Dropoff Address:* ${transfer.dropoffAddress}\n` +
        `• *Status:* *${transfer.driverStatus}*\n\n` +
        `📱 *Access Voucher:* ${transfer.voucherLink}`,
      buttons: [
        buildButton('track_transfer', '🚗 Track Driver'),
        buildButton('transfer_help', '💬 Help')
      ]
    };
  }

  /**
   * FLIGHT PAYMENT TIMEOUT / EXPIRED SCREEN
   */
  renderFlightHoldExpiredScreen() {
    return {
      type: 'FLIGHT_HOLD_EXPIRED_SCREEN',
      text: `Payment not received. Your seat hold has expired. Tap here to try again or choose the free option.`,
      buttons: [
        buildButton('search_flights_retry', '🔄 Search Flights')
      ]
    };
  }

  /**
   * FLIGHT BOOKING FAILED & REFUNDED SCREEN
   */
  renderFlightBookingFailedRefundedScreen({ feeCents = 35000 }) {
    const feeRands = centsToRandsFormatted(feeCents);
    return {
      type: 'FLIGHT_BOOKING_FAILED_REFUNDED_SCREEN',
      text: `Booking failed due to airline system error. Your ${feeRands} concierge fee has been refunded. Tap here to try another flight.`,
      buttons: [
        buildButton('search_flights_retry', '✈️ Try Another')
      ]
    };
  }

  /**
   * PROACTIVE INTELLIGENT SOURCING CLARIFICATION SCREEN
   */
  renderProactiveClarificationScreen({ query, productCategory = 'Product' }) {
    return {
      type: 'PROACTIVE_CLARIFICATION_SCREEN',
      text: `🔍 *myAI™ Intelligent Sourcing Clarification*\n` +
        `───────────────\n\n` +
        `Looking for *${query}*!\n\n` +
        `To source your exact item with 0% store price markup, please specify:\n` +
        `• *Preferred Store:* (e.g. Takealot, Makro, HiFi Corp, Dischem)\n` +
        `• *Condition:* New or Pre-owned?\n` +
        `• *Budget:* (e.g. Under R1,500)\n\n` +
        `Or tap a quick option below:`,
      buttons: [
        buildButton('clarify_new_budget', '🎧 Under R1,500'),
        buildButton('clarify_premium_new', '🎧 Premium Brand'),
        buildButton('clarify_any_deal', '🏷️ Best Value Deal')
      ]
    };
  }

  renderEmploymentPackScreen({ candidateName, packPriceCents = 0, transactionId, cvPreviewUrl, z83PreviewUrl }) {
    const text = `💼 *myAI™ Employment Readiness Pack (FREE)* 💼\n` +
      `───────────────\n\n` +
      `👤 *Candidate:* ${candidateName || 'Job Seeker'}\n\n` +
      `*Included Free Bundle (R0.00):*\n` +
      `• 📄 ATS Professional CV (Text & PDF)\n` +
      `• 📋 Official Z83 Government Form (Auto-Filled)\n` +
      `• ✉️ Tailored Cover Letter\n` +
      `• 💡 SA Interview Preparation Guide\n` +
      `• 🚀 Auto-Broadcast to Verified SA Employers\n\n` +
      `🖼️ *CV PDF:* ${cvPreviewUrl || 'https://cdn.myai.co.za/cv/preview.pdf'}\n` +
      `🖼️ *Z83 PDF:* ${z83PreviewUrl || 'https://cdn.myai.co.za/z83/preview.pdf'}\n\n` +
      `───────────────\n` +
      `🎁 *TOTAL:* *FREE (R0.00)*\n` +
      `Tap below to unlock your complete pack instantly!`;

    return {
      type: 'EMPLOYMENT_PACK_SCREEN',
      text,
      buttons: [
        buildButton(`tap_approve_${transactionId}`, '📄 Unlock Free Pack'),
        buildButton(`tap_cancel_${transactionId}`, '❌ Cancel')
      ]
    };
  }

  /**
   * JOBS / RECRUITMENT MATCH SCREEN
   */
  renderJobsMatchScreen({ jobTitle, location, quantity, salaryCents, agentName }) {
    let tierNotice = 'R500.00 Flat Placement Fee';
    if (salaryCents > 2500000) {
      tierNotice = '12% Senior Placement Commission';
    } else if (salaryCents >= 800000) {
      tierNotice = '8% Mid-Tier Placement Commission';
    }

    return {
      type: 'JOBS_MATCH_SCREEN',
      text: `👔 *Candidate Match*\n` +
        `───────────────\n\n` +
        `Matched ${quantity} qualified candidates for *${jobTitle}* in ${location}. Tap below to unlock profiles and schedule interviews.\n\n` +
        `• *Salary:* ${centsToRandsFormatted(salaryCents)}/month\n` +
        `• *Employer Fee:* ${tierNotice} *(Free for Candidates)*\n` +
        `• *Agent:* ${agentName}`,
      buttons: [
        buildButton('connect_job_agent', '🔓 Unlock Candidates')
      ]
    };
  }

  /**
   * PROPERTY / RENTALS MATCH SCREEN
   */
  renderPropertyMatchScreen({ title, location, rentCents, bedrooms, availableFrom, agentName, photoUrl }) {
    let text = `🏡 *Property Rental Match*\n` +
      `───────────────\n\n` +
      `Found *${title}* in ${location} available from ${availableFrom}. Tap below to arrange a viewing or secure your deposit safely.\n\n` +
      `• *Bedrooms:* ${bedrooms}\n` +
      `• *Rent:* ${centsToRandsFormatted(rentCents)}/month\n` +
      `• *Agent:* ${agentName}\n`;

    if (photoUrl) {
      text += `🖼️ *Photo Preview:* ${photoUrl}\n`;
    }

    return {
      type: 'PROPERTY_MATCH_SCREEN',
      text,
      buttons: [
        buildButton('connect_prop_agent', '🤝 Connect Agent'),
        buildButton('request_viewing', '📅 Book Viewing')
      ]
    };
  }

  /**
   * TRAVEL & HOTEL BUNDLE MATCH SCREEN WITH FULL VISUAL HOTEL PREVIEWS
   */
  renderTravelBundleScreen({ title, components = [], totalBundleCents, hotelImageUrl, hotelRating = '⭐⭐⭐⭐⭐', hotelAddress = 'Cape Town Beachfront' }) {
    let text = `🌴 *Travel & Hotel Package*\n` +
      `───────────────\n\n` +
      `Here is your package for *${title}* in ${hotelAddress}. Everything is bundled at direct prices with 0% markup.\n\n` +
      `*Package Inclusions:*\n`;

    components.forEach((c, idx) => {
      text += `${idx + 1}️⃣ *${c.name}* — ${centsToRandsFormatted(c.priceCents)}\n`;
      if (c.image) {
        text += `   🖼️ *Preview:* ${c.image}\n`;
      }
    });

    text += `\n───────────────\n` +
      `💳 *PACKAGE TOTAL:* *${centsToRandsFormatted(totalBundleCents)}*\n` +
      `💡 *1-Tap Instant Booking (0% Markup)*`;

    return {
      type: 'BUNDLE_MATCH_SCREEN',
      text,
      buttons: [
        buildButton('book_travel_bundle', `💳 Book (${centsToRandsFormatted(totalBundleCents)})`)
      ]
    };
  }

  /**
   * APPLE-LEVEL 1-TAP INSTANT CHECKOUT SCREEN WITH LOCATION & ITEM SWAPPER
   */
  renderOneTapCheckoutScreen({ storeName, itemName, itemPriceCents, vehicleClass, providerName, transportCostCents, totalCustomerPaysCents, deliveryAddress, transactionId, lang = 'en' }) {
    const vehicleIcon = vehicleClass === 'BIKE' ? '🏍️' : '🚛';
    const header = translate('checkout_title', lang);
    const payTitle = translate('pay_now', lang, { total: centsToRandsFormatted(totalCustomerPaysCents) });

    const text = `${header}\n` +
      `───────────────\n\n` +
      `Your order from *${storeName}* is ready for delivery to *${deliveryAddress || 'Saved GPS Pin'}*. Confirm below for instant 1-tap checkout.\n\n` +
      `🏬 *Store:* ${storeName}\n` +
      `🛍️ *Item:* *${itemName}* (${centsToRandsFormatted(itemPriceCents)})\n` +
      `${vehicleIcon} *Courier:* ${providerName} (${centsToRandsFormatted(transportCostCents)})\n` +
      `📍 *Deliver To:* *${deliveryAddress || 'Saved GPS Pin'}*\n\n` +
      `───────────────\n` +
      `💳 *TOTAL:* *${centsToRandsFormatted(totalCustomerPaysCents)}*\n` +
      `🏷️ *0% Store Price Markup Guarantee*`;

    return {
      type: 'ONE_TAP_CHECKOUT_SCREEN',
      text,
      buttons: [
        buildButton(`tap_approve_${transactionId}`, payTitle),
        buildButton('swap_item', '🔄 Change Item'),
        buildButton('change_location', '📍 Change Address')
      ]
    };
  }

  /**
   * Item Swapper Menu Screen
   */
  renderItemSwapperScreen({ storeName = 'Store', items = [] }) {
    let text = `🏬 *${storeName.toUpperCase()}* — Select Item\n` +
      `───────────────\n\n` +
      `Choose any item below to swap your selection instantly. All items reflect exact in-store prices.\n\n`;

    const itemButtons = [];

    items.forEach((item, idx) => {
      text += `${idx + 1}️⃣ *${item.name}*\n` +
        `   💵 *In-Store Price:* ${centsToRandsFormatted(item.priceCents)}\n`;

      if (item.image) {
        text += `   🖼️ *Preview:* ${item.image}\n`;
      }

      text += `\n`;

      itemButtons.push(
        buildButton(`add_${item.id}`, `Select ${item.name}`)
      );
    });

    text += `───────────────\n` +
      `💬 *Tap below to swap item instantly:*`;

    return {
      type: 'ITEM_SWAPPER_SCREEN',
      text,
      buttons: itemButtons.slice(0, 3)
    };
  }

  /**
   * Location Switcher Prompt Screen
   */
  renderLocationPromptScreen() {
    return {
      type: 'LOCATION_PROMPT_SCREEN',
      text: `📍 *Delivery Address*\n` +
        `───────────────\n\n` +
        `Reply with your new delivery address (e.g. *Work: Rosebank*), or tap attachment and send a 📍 *GPS Pin*!`
    };
  }

  /**
   * GPS Location Pin Confirmation Display
   */
  renderLocationPinCaptured({ lat, lng, addressName }) {
    return {
      type: 'LOCATION_PIN_SCREEN',
      text: `📍 *GPS Location Pin Saved*\n` +
        `───────────────\n\n` +
        `Your location is saved at *${addressName || 'Saved GPS Pin'}* (${lat.toFixed(4)}, ${lng.toFixed(4)}).\n\n` +
        `✅ Your courier will deliver directly to this exact GPS location!`
    };
  }

  /**
   * SCREEN 1: DISCOVER STORES & MERCHANTS
   */
  renderDiscoverScreen({ stores = [] }) {
    let text = `🏬 *Nearby Stores (0% Markup)*\n` +
      `───────────────\n\n` +
      `Here are verified stores near you with exact in-store prices. Tap any store below to browse products.\n\n`;

    const storeButtons = [];

    stores.forEach((store, idx) => {
      text += `• *${store.name}* (${store.category})\n`;
      if (store.image) text += `  🖼️ *Preview:* ${store.image}\n`;

      storeButtons.push(
        buildButton(`store_${store.id}`, store.name)
      );
    });

    text += `\n───────────────\n` +
      `0% store markup guarantee across all merchants.`;

    return {
      type: 'DISCOVER_SCREEN',
      text,
      buttons: storeButtons.slice(0, 3)
    };
  }

  /**
   * SCREEN 2: ELITE STOREFRONT / PRODUCT CATALOG
   */
  renderProductScreen({ storeName = 'Store', items = [] }) {
    let text = `🏬 *${storeName.toUpperCase()}* — Catalog\n` +
      `───────────────\n\n` +
      `Browse top items from ${storeName} at exact in-store prices. Tap any item below to add to your order.\n\n`;

    const itemButtons = [];

    items.forEach((item, idx) => {
      text += `${idx + 1}️⃣ *${item.name}*\n` +
        `   💵 *In-Store Price:* ${centsToRandsFormatted(item.priceCents)}\n`;

      if (item.image) {
        text += `   🖼️ *Preview:* ${item.image}\n`;
      }

      text += `\n`;

      itemButtons.push(
        buildButton(`add_${item.id}`, `➕ ${item.name}`)
      );
    });

    text += `───────────────\n` +
      `💬 *Tap any item below to order:*`;

    return {
      type: 'PRODUCT_SCREEN',
      text,
      buttons: itemButtons.slice(0, 3)
    };
  }

  /**
   * SCREEN 3: UNIFIED CART
   */
  renderCartScreen({ items = [], goodsSubtotalCents }) {
    let text = `🛒 *Your Shopping Cart*\n` +
      `───────────────\n\n` +
      `Here is your cart with 0% price markup. Tap below to select your courier and delivery time.\n\n`;

    items.forEach((item) => {
      text += `• *${item.name}* — ${centsToRandsFormatted(item.priceCents)}\n`;
    });

    text += `\n───────────────\n` +
      `🏷️ *Subtotal:* ${centsToRandsFormatted(goodsSubtotalCents)} *(0% Markup)*\n\n` +
      `Ready to arrange courier delivery?`;

    return {
      type: 'CART_SCREEN',
      text,
      buttons: [
        buildButton('proceed_delivery', '🚚 Select Courier')
      ]
    };
  }

  /**
   * SCREEN 4: COURIER DELIVERY SELECTION
   */
  renderDeliveryScreen({ vehicleClass, providerName, transportCostCents, etaMinutes }) {
    const vehicleIcon = vehicleClass === 'BIKE' ? '🏍️' : '🚛';

    const text = `🚚 *Delivery Quote*\n` +
      `───────────────\n\n` +
      `${providerName} can deliver your order in about ${etaMinutes} minutes. Tap below to accept the quote.\n\n` +
      `${vehicleIcon} *Vehicle:* ${vehicleClass}\n` +
      `🏢 *Courier:* ${providerName}\n` +
      `💵 *Delivery Cost:* ${centsToRandsFormatted(transportCostCents)}\n` +
      `⏱️ *ETA:* ~${etaMinutes} mins`;

    return {
      type: 'DELIVERY_SCREEN',
      text,
      buttons: [
        buildButton('confirm_transport', '✅ Accept Delivery')
      ]
    };
  }

  /**
   * SCREEN 5 & 6: CONFIRM & PAY
   */
  renderConfirmScreen({ transactionId, totalCustomerPaysCents, isP2P = false, sellerBadge = '🛡️ VERIFIED TRUSTED SELLER' }) {
    let text = `🧾 *Order Confirmation*\n` +
      `───────────────\n\n` +
      `💳 *Total Payable:* *${centsToRandsFormatted(totalCustomerPaysCents)}*\n\n`;

    if (isP2P) {
      text += `👤 *Seller:* ${sellerBadge}\n` +
        `🛡️ *Escrow Protection:* Funds held safely until you inspect the item.\n` +
        `🔍 *Verification:* Both buyer and seller approve before funds release.`;
    } else {
      text += `🔒 *Secure Checkout:* Instant 0% markup order processing.`;
    }

    return {
      type: 'CONFIRM_SCREEN',
      text,
      buttons: [
        buildButton(`tap_approve_${transactionId}`, '👍 Approve & Pay'),
        buildButton(`tap_cancel_${transactionId}`, '❌ Cancel')
      ]
    };
  }

  /**
   * SCREEN 7: LIVE ORDER TRACKING
   */
  renderLiveOrderScreen({ orderId, status, courierName, driverName = 'Sipho', etaMinutes = 3 }) {
    const text = `📦 *Live Order Tracking*\n` +
      `───────────────\n\n` +
      `Your delivery is on the way with ${driverName} (${courierName}) and will arrive in approximately ${etaMinutes} minutes.\n\n` +
      `• Ref: *${orderId}*\n` +
      `• Status: 🟢 *${status}*\n` +
      `• Courier: ${driverName} (${courierName})\n` +
      `• ETA: ~${etaMinutes} mins away\n\n` +
      `───────────────\n` +
      `You will receive a photo confirmation upon door delivery.`;

    return {
      type: 'LIVE_ORDER_SCREEN',
      text,
      buttons: [
        buildButton(`undo_order_${orderId}`, '↩️ Undo Order (5s)'),
        buildButton(`dispute_${orderId}`, '⚠️ Report Issue')
      ]
    };
  }

  /**
   * SCREEN 8: DELIVERED & RATING
   */
  renderDeliveredScreen({ orderId, deliveryPhotoUrl }) {
    let text = `🎉 *Order Delivered!*\n` +
      `───────────────\n\n` +
      `Order *${orderId}* delivered successfully. How was your experience today?\n\n`;

    if (deliveryPhotoUrl) {
      text += `📷 *Door Photo Proof:* ${deliveryPhotoUrl}\n\n`;
    }

    return {
      type: 'DELIVERED_SCREEN',
      text,
      buttons: [
        buildButton('rate_5', '⭐⭐⭐⭐⭐ Great'),
        buildButton('rate_3', '⭐⭐⭐ Good')
      ]
    };
  }

  /**
   * MULTI-VERTICAL DISPUTE OPTIONS SCREEN
   */
  renderDisputeOptionsScreen({ disputeId, vertical, issueTitle }) {
    return {
      type: 'DISPUTE_OPTIONS_SCREEN',
      text: `🤝 *Dispute Support*\n` +
        `───────────────\n\n` +
        `We paused supplier payment for your protection on reference *${disputeId}* (${issueTitle}). Choose your preferred resolution below.`,
      buttons: [
        buildButton(`autoresolve_${disputeId}`, '⚡ Auto-Resolve'),
        buildButton(`refund_${disputeId}`, '💵 Full Refund')
      ]
    };
  }

  /**
   * MULTI-VERTICAL DISPUTE RESOLUTION SCREEN
   */
  renderDisputeResolutionScreen({ disputeId, resolutionMessage }) {
    return {
      type: 'DISPUTE_RESOLUTION_SCREEN',
      text: `🌸 *Dispute Resolved*\n` +
        `───────────────\n\n` +
        `Your dispute for reference *${disputeId}* has been resolved.\n\n` +
        `${resolutionMessage}\n\n` +
        `───────────────\n` +
        `Is there anything else I can help you with today?`,
      buttons: [
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * INTERACTIVE HOME COMMAND CENTER
   */
  renderHomeCommandCenter({ userName = 'Friend', activeTaskCount = 0 }) {
    let taskNotice = activeTaskCount > 0 ? `\n\n📋 You have *${activeTaskCount} active task(s)* in progress.` : '';
    return {
      type: 'MENU_HOME_SCREEN',
      text: `👋 *Welcome to mrAI, ${userName}*\n` +
        `───────────────\n\n` +
        `I am your 24/7 personal assistant for tasks, deliveries, and services across South Africa.${taskNotice}\n\n` +
        `Choose what you need below to get started in one tap:`,
      buttons: [
        buildButton('action_food', '🍔 Order Food / Groc'),
        buildButton('triage_licence', '🚗 Licences & Tasks'),
        buildButton('my_tasks', '📋 My Active Tasks')
      ]
    };
  }

  /**
   * ACTIVE TASKS DRAWER
   */
  renderActiveTasksDrawer({ tasks = [] }) {
    let text = `📋 *Your Active Tasks*\n───────────────\n\n`;
    if (tasks.length === 0) {
      text += `You have no pending tasks or orders right now. Everything is completed and up to date!\n\nTap below to order food or start a service.`;
      return {
        type: 'ACTIVE_TASKS_SCREEN',
        text,
        buttons: [
          buildButton('menu_home', '🏠 Main Menu'),
          buildButton('action_food', '🍔 Order Food')
        ]
      };
    }

    tasks.slice(0, 3).forEach((t, idx) => {
      text += `${idx + 1}️⃣ *${t.title}*\n• Status: *${t.status}*\n• Ref: \`${t.ref}\`\n\n`;
    });

    text += `Tap below to view full history or return home.`;
    return {
      type: 'ACTIVE_TASKS_SCREEN',
      text,
      buttons: [
        buildButton('menu_home', '🏠 Main Menu'),
        buildButton('action_food', '🍔 Order Food')
      ]
    };
  }

  /**
   * GRACEFUL PARTIAL ORDER RECOVERY SCREEN
   */
  renderPartialOrderRecoveryScreen({ availableItems = [], restrictedItem = 'Beer', remainingTotalCents = 0, transactionId }) {
    const totalRands = centsToRandsFormatted(remainingTotalCents);
    return {
      type: 'PARTIAL_ORDER_RECOVERY_SCREEN',
      text: `🛍️ *Order Update*\n` +
        `───────────────\n\n` +
        `Under South African law, ${restrictedItem} requires verified 18+ ID. Would you like me to deliver your remaining items for ${totalRands} now?`,
      buttons: [
        buildButton(`deliver_partial_${transactionId}`, `Deliver (${totalRands})`),
        buildButton('menu_home', '❌ Cancel Order')
      ]
    };
  }

  /**
   * FLOW 11: EMERGENCY POWER OUTAGE & SUBSTATION PACK
   */
  renderEmergencyPowerScreen() {
    return {
      type: 'EMERGENCY_POWER_SCREEN',
      text: `⚡ *Power Outage Emergency Pack*\n` +
        `───────────────\n\n` +
        `A power outage is reported in your area. Emergency gas refills and rechargeable power can be delivered in 35 minutes.\n\n` +
        `• 9kg Gas Cylinder Exchange: R320.00\n` +
        `• 20,000mAh Fast Power Bank: R250.00`,
      buttons: [
        buildButton('order_gas_9kg', '⚡ 9kg Gas (R320)'),
        buildButton('order_powerbank', '🔋 Power Bank (R250)'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * FLOW 12: SASSA DIGNITY LAYER (PRE-DAWN BASKET)
   */
  renderSassaDignityScreen({ grantType = 'Older Persons', storeName = 'Shoprite Soweto' }) {
    return {
      type: 'SASSA_DIGNITY_SCREEN',
      text: `🇿🇦 *SASSA Grant & Dignity Basket*\n` +
        `───────────────\n\n` +
        `Your ${grantType} grant is active at ${storeName} today with zero queue delays. Reserve your essential food basket now for instant collection.\n\n` +
        `• Includes: 10kg Maize, 10kg Rice, 5L Oil, 2L Milk, Soap`,
      buttons: [
        buildButton('reserve_sassa_basket', '🛒 Reserve Basket'),
        buildButton('check_sassa_status', '🔍 Grant Status'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * FLOW 13: MINIBUS TAXI ROUTE & CHANGE ASSISTANT
   */
  renderTaxiRouteScreen({ origin = 'Bree Taxi Rank', destination = 'Midrand', fareRands = 'R28.00' }) {
    return {
      type: 'TAXI_ROUTE_SCREEN',
      text: `🚐 *Taxi Route & Fare Guide*\n` +
        `───────────────\n\n` +
        `${origin} to ${destination} is *${fareRands}* today. Break change at nearby Flash spaza before boarding to ensure smooth travel.`,
      buttons: [
        buildButton('taxi_break_change', '🪙 Break R100 Change'),
        buildButton('taxi_rank_queue', '🚦 Rank Status'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * FLOW 14: SGB SCHOOL UNIFORM DIRECT BASKET
   */
  renderSchoolUniformScreen({ schoolName = 'Midrand High School', totalDirectCents = 62000, savingsRands = 'R1,150.00' }) {
    const totalRands = centsToRandsFormatted(totalDirectCents);
    return {
      type: 'SCHOOL_UNIFORM_SCREEN',
      text: `🎒 *School Uniform Basket*\n` +
        `───────────────\n\n` +
        `We matched the official dress code for ${schoolName}. Direct supplier pack is *${totalRands}*, saving you ${savingsRands} compared to boutique stores.\n\n` +
        `• Pack: 2x White Shirts, 2x Grey Trousers, 3x Socks`,
      buttons: [
        buildButton('order_uniform_pack', `🛍️ Order (${totalRands})`),
        buildButton('uniform_details', '📋 View Items'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * FLOW 15: AARTO 50% FINE DISCOUNT GUARDIAN
   */
  renderAartoFineScreen({ noticeNumber = 'AARTO-99812', vehicleReg = 'ND 481-992', fullFineCents = 50000, discountFineCents = 25000, daysLeft = 7 }) {
    const discountedRands = centsToRandsFormatted(discountFineCents);
    const fullRands = centsToRandsFormatted(fullFineCents);
    return {
      type: 'AARTO_FINE_SCREEN',
      text: `🚔 *AARTO Camera Notice (${vehicleReg})*\n` +
        `───────────────\n\n` +
        `Notice *${noticeNumber}* has ${daysLeft} days remaining for statutory 50% discount. Pay *${discountedRands}* now instead of *${fullRands}*, or contest for free.`,
      buttons: [
        buildButton('pay_aarto_discount', `💳 Pay ${discountedRands}`),
        buildButton('contest_aarto_fine', '📝 Contest Fine'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * FLOW 16: BEREAVEMENT & BURIAL SOCIETY CONCIERGE
   */
  renderBereavementScreen({ deceasedName = 'Family Member', societyName = 'Ubuntu Burial Society' }) {
    return {
      type: 'BEREAVEMENT_SCREEN',
      text: `🕊️ *Bereavement Support*\n` +
        `───────────────\n\n` +
        `We are so sorry for your loss. We have prepared your burial society claim for ${societyName} and DHA death notification checklist.\n\n` +
        `Everything is organized with zero paperwork stress.`,
      buttons: [
        buildButton('release_burial_claim', '🕊️ Claim Payout'),
        buildButton('dha_death_checklist', '📋 DHA Checklist'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * FLOW 17: DOMESTIC WORKER & GARDENER FAIR PLAY CONTRACT
   */
  renderDomesticContractScreen({ workerName = 'Staff Member', monthlyWageRands = 'R4,200.00', uifContributionRands = 'R42.00' }) {
    return {
      type: 'DOMESTIC_CONTRACT_SCREEN',
      text: `🤝 *Domestic Employment Agreement*\n` +
        `───────────────\n\n` +
        `Your contract for *${workerName}* meets the 2025 National Minimum Wage. Tap below to sign and record this month's ${uifContributionRands} UIF contribution.`,
      buttons: [
        buildButton('sign_domestic_contract', '✍️ Sign Agreement'),
        buildButton('file_domestic_uif', '📋 Submit UIF'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * FLOW 18: TOWNSHIP SPAZA BULK CONSORTIUM
   */
  renderSpazaConsortiumScreen({ area = 'Tembisa', discountPercent = 18, closingHours = 2 }) {
    return {
      type: 'SPAZA_CONSORTIUM_SCREEN',
      text: `🏪 *Township Spaza Consortium*\n` +
        `───────────────\n\n` +
        `The ${area} bulk wholesale run closes in ${closingHours} hours. Lock in sugar, maize, and cooking oil at a verified *${discountPercent}% bulk discount* with doorstep delivery.`,
      buttons: [
        buildButton('join_spaza_consortium', '📦 Join Bulk Order'),
        buildButton('view_spaza_catalog', '📋 View Prices'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * FLOW 19: MEDICAL AID PRESCRIBED MINIMUM BENEFITS (PMB) APPEAL
   */
  renderPmbAppealScreen({ schemeName = 'Discovery Health', rejectedAmountRands = 'R12,400.00' }) {
    return {
      type: 'PMB_APPEAL_SCREEN',
      text: `🏥 *Medical Aid PMB Appeal*\n` +
        `───────────────\n\n` +
        `${schemeName} rejected your emergency claim for ${rejectedAmountRands}. This condition is statutory Prescribed Minimum Benefit (PMB), and your appeal is drafted for free.`,
      buttons: [
        buildButton('submit_pmb_appeal', '📄 File PMB Appeal'),
        buildButton('view_pmb_basis', '⚖️ View Law Basis'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * FLOW 20: SADC CROSS-BORDER GROCERY LIFELINE
   */
  renderSadcGroceryScreen({ destinationCountry = 'Zimbabwe', bundlePriceCents = 45000 }) {
    const bundleRands = centsToRandsFormatted(bundlePriceCents);
    return {
      type: 'SADC_GROCERY_SCREEN',
      text: `🌍 *SADC Cross-Border Grocery Voucher*\n` +
        `───────────────\n\n` +
        `Send a 50kg food parcel voucher directly to your family in ${destinationCountry} for *${bundleRands}*. They collect instantly at local supermarkets with zero transfer fee.`,
      buttons: [
        buildButton('send_sadc_voucher', `🌾 Send (${bundleRands})`),
        buildButton('sadc_bundle_details', '📋 Bundle Items'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * EPHEMERAL P2P TRANSACTION CHAT RELAY SCREEN
   */
  renderP2PChatRelayScreen({ transactionId, otherPartyRole = 'Seller', maskedMessage = '', itemName = 'Item' }) {
    return {
      type: 'P2P_CHAT_RELAY_SCREEN',
      text: `💬 *Safe P2P Chat (${itemName})*\n` +
        `───────────────\n\n` +
        `Message from *${otherPartyRole}*:\n"${maskedMessage}"\n\n` +
        `Reply directly to respond. When you inspect the item and share your PIN, this chat will automatically close.`,
      buttons: [
        buildButton(`p2p_reply_${transactionId}`, '💬 Reply'),
        buildButton(`p2p_close_chat_${transactionId}`, '🔒 End Chat')
      ]
    };
  }

  /**
   * EPHEMERAL P2P CHAT CLOSED SCREEN
   */
  renderP2PChatClosedScreen({ transactionId }) {
    return {
      type: 'P2P_CHAT_CLOSED_SCREEN',
      text: `🔒 *Deal Complete • Chat Closed*\n` +
        `───────────────\n\n` +
        `Your transaction is concluded safely and direct messaging has now ended for your privacy.\n\n` +
        `Neither party can contact you on this channel again.`,
      buttons: [
        buildButton('rate_5', '⭐⭐⭐⭐⭐ Great'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }

  /**
   * 1. MULTISTORE & FOOD (THE NANDO'S GAP) - STORE CLOSED RECOVERY SCREEN
   */
  renderStoreClosedRecoveryScreen({ closedStore = "Nando's", remainingStores = "KFC and Dis-Chem", transactionId = 'tx_multi' }) {
    return {
      type: 'STORE_CLOSED_RECOVERY_SCREEN',
      text: `${closedStore} is closed right now. Do you want the ${remainingStores} now, or wait?`,
      buttons: [
        buildButton(`proceed_without_${closedStore.toLowerCase().replace(/[^a-z0-9]/g, '')}`, `Proceed without ${closedStore}`),
        buildButton('cancel_order', 'Cancel Order')
      ]
    };
  }

  /**
   * 2. PAYMENTS (THE DECLINED CARD GAP) - DECLINED CARD RECOVERY SCREEN
   */
  renderCardDeclinedRecoveryScreen({ transactionId = 'tx_pay' }) {
    return {
      type: 'CARD_DECLINED_RECOVERY_SCREEN',
      text: `Your card was declined. Tap to try another card, or save this order for later.`,
      buttons: [
        buildButton(`retry_card_${transactionId}`, 'Try Another Card'),
        buildButton(`save_later_${transactionId}`, 'Save for Later')
      ]
    };
  }

  /**
   * 3. P2P & BOOKINGS (THE NO-SHOW GAP) - PRO NO-SHOW ESCROW HOLD SCREEN
   */
  renderNoShowRecoveryScreen({ professionalRole = 'plumber', transactionId = 'tx_p2p' }) {
    return {
      type: 'NO_SHOW_RECOVERY_SCREEN',
      text: `Your ${professionalRole} is 15 minutes late and not answering. Do you want to cancel and refund, or find a new ${professionalRole} now?`,
      buttons: [
        buildButton(`noshow_refund_${transactionId}`, 'Cancel & Refund'),
        buildButton(`noshow_reassign_${transactionId}`, 'Find New Pro')
      ]
    };
  }

  /**
   * 4. VAULT & PASSPORT (THE EXPIRED DOCUMENT GAP) - EXPIRED DOC BLOCK SCREEN
   */
  renderExpiredDocumentRecoveryScreen({ documentType = 'ID', expiryDate = '12 May' }) {
    return {
      type: 'EXPIRED_DOCUMENT_RECOVERY_SCREEN',
      text: `Your ${documentType} expired on ${expiryDate}. Please upload a new photo before I apply for this.`,
      buttons: [
        buildButton('upload_new_id', 'Upload New ID'),
        buildButton('cancel_expired_doc', 'Cancel')
      ]
    };
  }

  /**
   * 5. GOVERNMENT PORTALS (THE TIME-OUT GAP) - PORTAL TIMEOUT AUTO-SAVE SCREEN
   */
  renderPortalTimeoutRecoveryScreen({ portalName = 'NSFAS', retryMinutes = 30 }) {
    return {
      type: 'PORTAL_TIMEOUT_RECOVERY_SCREEN',
      text: `The ${portalName} portal is down. I've saved your appeal. I'll retry automatically in ${retryMinutes} minutes.`,
      buttons: [
        buildButton('portal_retry_now', 'Retry Now'),
        buildButton('portal_notify_me', 'Notify Me')
      ]
    };
  }

  /**
   * 6. MULTISTORE (THE PRICE CHANGED GAP) - PRICE CHANGED REVIEW SCREEN
   */
  renderPriceChangedRecoveryScreen({ itemName = 'milk', priceDiffRands = 'R5', transactionId = 'tx_price' }) {
    return {
      type: 'PRICE_CHANGED_RECOVERY_SCREEN',
      text: `The ${itemName} price went up by ${priceDiffRands}. Do you still want it?`,
      buttons: [
        buildButton(`accept_price_${transactionId}`, 'Accept New Price'),
        buildButton(`remove_item_${transactionId}`, 'Remove Item')
      ]
    };
  }

  /**
   * 7. INCOMPLETE INPUT (THE CUT-OFF GAP) - UNCLEAR VOICE/TEXT SCREEN
   */
  renderIncompleteInputRecoveryScreen() {
    return {
      type: 'INCOMPLETE_INPUT_RECOVERY_SCREEN',
      text: `Sorry, I didn't catch that. What do you need?`,
      buttons: [
        buildButton('try_again_input', 'Try Again'),
        buildButton('menu_home', 'Main Menu')
      ]
    };
  }

  /**
   * IN-APP PAYSHAP DIRECT BANK APP LAUNCH SCREEN
   */
  renderPayShapBankSelectScreen({ transactionId, totalAmountCents }) {
    const totalRands = centsToRandsFormatted(totalAmountCents);
    return {
      type: 'PAYSHAP_BANK_SELECT_SCREEN',
      text: `📱 *Pay with PayShap (${totalRands})*\n` +
        `───────────────\n\n` +
        `Pay directly from your bank app without entering card details or leaving WhatsApp. Select your bank below:`,
      buttons: [
        buildButton(`pay_payshap_Capitec_${transactionId}`, '🟢 Capitec App'),
        buildButton(`pay_payshap_FNB_${transactionId}`, '🟠 FNB App'),
        buildButton(`pay_payshap_Standard_${transactionId}`, '🔵 Standard Bank')
      ]
    };
  }

  /**
   * PAYSHAP REQUEST SENT TO BANK APP CONFIRMATION
   */
  renderPayShapPushSentScreen({ userBank = 'Capitec', totalAmountCents = 0, reference }) {
    const totalRands = centsToRandsFormatted(totalAmountCents);
    return {
      type: 'PAYSHAP_PUSH_SENT_SCREEN',
      text: `🔔 *Payment Request Sent to ${userBank}*\n` +
        `───────────────\n\n` +
        `A PayShap request for *${totalRands}* was sent directly to your ${userBank} app.\n\n` +
        `Open your ${userBank} banking app notification and tap *Approve* to settle instantly with zero card fees.`,
      buttons: [
        buildButton('my_tasks', '📋 Check Status'),
        buildButton('menu_home', '🏠 Main Menu')
      ]
    };
  }
}
