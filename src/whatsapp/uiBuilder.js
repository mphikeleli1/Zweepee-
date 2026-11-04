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
   * 50 REAL-WORLD GRACEFUL DEGRADATION FLOWS (Apple UX Calm Standard: 1-2 sentences, <=20-char buttons, zero jargon)
   */
  renderGracefulDegradationScreen(flowNumber, customParams = {}) {
    const flows = {
      // 1-10: Network, Device & Session Realities
      1: {
        type: 'GD_SLOW_NETWORK_SCREEN',
        text: 'Processing... please don\'t close WhatsApp.',
        buttons: [buildButton('gd_status_1', 'Check Status')]
      },
      2: {
        type: 'GD_CONNECTION_LOST_SCREEN',
        text: 'Connection lost. I saved your progress.',
        buttons: [buildButton('gd_resume_2', 'Resume')]
      },
      3: {
        type: 'GD_SESSION_TIMEOUT_SCREEN',
        text: 'Welcome back. Tap here to reopen your session.',
        buttons: [buildButton('gd_reopen_3', 'Reopen Chat')]
      },
      4: {
        type: 'GD_NEW_DEVICE_SCREEN',
        text: 'New device detected. Enter your PIN to access.',
        buttons: [buildButton('gd_pin_4', 'Enter PIN')]
      },
      5: {
        type: 'GD_SHARED_PHONE_SCREEN',
        text: 'Switch user detected. Confirm your identity.',
        buttons: [buildButton('gd_confirm_id_5', 'Confirm ID')]
      },
      6: {
        type: 'GD_LOW_BATTERY_SCREEN',
        text: 'Phone battery low. I\'ll pause here and save your draft.',
        buttons: [buildButton('gd_save_exit_6', 'Save & Exit')]
      },
      7: {
        type: 'GD_BACKGROUND_UPLOAD_SCREEN',
        text: 'I paused the upload. Tap to resume when ready.',
        buttons: [buildButton('gd_resume_upload_7', 'Resume Upload')]
      },
      8: {
        type: 'GD_DATA_DEPLETED_SCREEN',
        text: 'You may be out of data. I\'ll send a free summary via SMS.',
        buttons: [buildButton('gd_get_sms_8', 'Get SMS')]
      },
      9: {
        type: 'GD_EXTREME_LATENCY_SCREEN',
        text: 'The system is running slow. I am queuing your request.',
        buttons: [buildButton('gd_check_queue_9', 'Check Queue')]
      },
      10: {
        type: 'GD_RATE_LIMIT_SCREEN',
        text: 'You are sending too many messages. I\'ll catch up in 60 seconds.',
        buttons: [buildButton('gd_wait_10', 'I\'ll Wait')]
      },

      // 11-20: Government Portals & Fetchers
      11: {
        type: 'GD_SARS_DOWN_SCREEN',
        text: 'SARS is offline. I\'ll retry in 30 mins.',
        buttons: [buildButton('gd_retry_11', 'Retry Now')]
      },
      12: {
        type: 'GD_SASSA_TIMEOUT_SCREEN',
        text: 'SASSA timed out. Draft saved. Retry?',
        buttons: [buildButton('gd_retry_12', 'Retry')]
      },
      13: {
        type: 'GD_DHA_CRASH_SCREEN',
        text: 'DHA portal is down. I saved your documents.',
        buttons: [buildButton('gd_later_13', 'Try Later')]
      },
      14: {
        type: 'GD_CIPC_MAINTENANCE_SCREEN',
        text: 'CIPC is updating. I\'ll file this first thing tomorrow.',
        buttons: [buildButton('gd_notify_14', 'Notify Me')]
      },
      15: {
        type: 'GD_ETENDERS_EARLY_SCREEN',
        text: 'The tender deadline was moved up. You missed it. Here\'s what\'s next.',
        buttons: [buildButton('gd_next_15', 'See Next Steps')]
      },
      16: {
        type: 'GD_CAPTCHA_BLOCK_SCREEN',
        text: 'SARS needs a human check. Tap to open and solve.',
        buttons: [buildButton('gd_portal_16', 'Open Portal')]
      },
      17: {
        type: 'GD_STALE_DATA_SCREEN',
        text: 'Price might be outdated. Confirm before paying.',
        buttons: [buildButton('gd_confirm_17', 'Confirm Price')]
      },
      18: {
        type: 'GD_API_LIMIT_SCREEN',
        text: 'High traffic. I\'m holding your request.',
        buttons: [buildButton('gd_status_18', 'Check Status')]
      },
      19: {
        type: 'GD_PORTAL_LAYOUT_SCREEN',
        text: 'The portal updated its website. I\'m adapting. Give me 48 hours.',
        buttons: [buildButton('gd_notify_19', 'Notify Me')]
      },
      20: {
        type: 'GD_PORTAL_BOT_BLOCK_SCREEN',
        text: 'The portal blocked my access. We need to do this manually.',
        buttons: [buildButton('gd_guide_20', 'Get Guide')]
      },

      // 21-30: Payments, Banking & Escrow
      21: {
        type: 'GD_INSUFFICIENT_FUNDS_SCREEN',
        text: 'Payment failed. Insufficient funds. Try another card?',
        buttons: [buildButton('gd_card_21', 'Try Other Card')]
      },
      22: {
        type: 'GD_CARD_DECLINED_BANK_SCREEN',
        text: 'Your bank blocked the card. Call them or try a new card.',
        buttons: [buildButton('gd_card_22', 'Try New Card')]
      },
      23: {
        type: 'GD_BANK_REVERSAL_SCREEN',
        text: 'The bank reversed the payment. The order is paused.',
        buttons: [buildButton('gd_pay_23', 'Pay Again')]
      },
      24: {
        type: 'GD_DOUBLE_CHARGE_SCREEN',
        text: 'I noticed a double payment. Refunding the extra now.',
        buttons: [buildButton('gd_refund_24', 'Check Refund')]
      },
      25: {
        type: 'GD_SUBSCRIPTION_FAIL_SCREEN',
        text: 'R299 renewal failed. Update card to keep back office.',
        buttons: [buildButton('gd_update_25', 'Update Card')]
      },
      26: {
        type: 'GD_ESCROW_TIMEOUT_SCREEN',
        text: 'The seller didn\'t accept in time. Your money is safe.',
        buttons: [buildButton('gd_refund_26', 'Cancel & Refund')]
      },
      27: {
        type: 'GD_BUYER_GHOSTS_SCREEN',
        text: 'The buyer went quiet. Do you want to relist it?',
        buttons: [buildButton('gd_relist_27', 'Relist Item')]
      },
      28: {
        type: 'GD_PRO_NOSHOW_SCREEN',
        text: 'The plumber is late. Cancel & refund, or find a new one?',
        buttons: [buildButton('gd_pro_28', 'Find New Pro')]
      },
      29: {
        type: 'GD_COURIER_FAILED_SCREEN',
        text: 'Courier failed to deliver. Reschedule or refund?',
        buttons: [buildButton('gd_resched_29', 'Reschedule')]
      },
      30: {
        type: 'GD_REFUND_BOUNCED_SCREEN',
        text: 'The refund bounced back. Tap to provide another bank account.',
        buttons: [buildButton('gd_acct_30', 'New Account')]
      },

      // 31-40: Documents, Vault & Identity
      31: {
        type: 'GD_BLURRY_DOC_SCREEN',
        text: 'Image too blurry. Please take a photo in good light.',
        buttons: [buildButton('gd_retake_31', 'Retake')]
      },
      32: {
        type: 'GD_EXPIRED_ID_SCREEN',
        text: 'Your ID expired yesterday. Upload a new one to apply.',
        buttons: [buildButton('gd_upload_32', 'Upload New')]
      },
      33: {
        type: 'GD_WRONG_DOC_SCREEN',
        text: 'This is a selfie, not an ID. Upload the front of your ID.',
        buttons: [buildButton('gd_retry_33', 'Try Again')]
      },
      34: {
        type: 'GD_VAULT_FULL_SCREEN',
        text: 'Your Vault is full. Delete old files to upload new ones.',
        buttons: [buildButton('gd_vault_34', 'Manage Vault')]
      },
      35: {
        type: 'GD_NAME_MISMATCH_SCREEN',
        text: 'The name on this ID doesn\'t match your Passport. Let\'s fix it.',
        buttons: [buildButton('gd_name_35', 'Update Name')]
      },
      36: {
        type: 'GD_FORGED_DOC_SCREEN',
        text: 'I cannot verify this document. Please upload the original.',
        buttons: [buildButton('gd_support_36', 'Contact Support')]
      },
      37: {
        type: 'GD_PIN_LOCKED_SCREEN',
        text: 'Too many wrong PINs. I will lock your vault for 24 hours.',
        buttons: [buildButton('gd_pin_37', 'Reset PIN')]
      },
      38: {
        type: 'GD_FACE_MISMATCH_SCREEN',
        text: 'Face didn\'t match. Try again with better lighting.',
        buttons: [buildButton('gd_retry_38', 'Try Again')]
      },
      39: {
        type: 'GD_MISSING_SIGNATURE_SCREEN',
        text: 'You forgot to sign the affidavit. Tap to sign.',
        buttons: [buildButton('gd_sign_39', 'Sign Now')]
      },
      40: {
        type: 'GD_ATTACHMENT_LARGE_SCREEN',
        text: 'File is too big for the portal. Compressing it now.',
        buttons: [buildButton('gd_status_40', 'Check Status')]
      },

      // 41-50: Workflows, Logic & AI Boundaries
      41: {
        type: 'GD_JOB_FILLED_SCREEN',
        text: 'This job was filled 5 mins ago. Here are 3 similar jobs.',
        buttons: [buildButton('gd_jobs_41', 'See Similar')]
      },
      42: {
        type: 'GD_OUT_OF_STOCK_SCREEN',
        text: 'Milk went out of stock. Remove it or wait?',
        buttons: [buildButton('gd_remove_42', 'Remove Item')]
      },
      43: {
        type: 'GD_STORE_CLOSED_SCREEN',
        text: 'Nando\'s is closed. Proceed without it, or wait?',
        buttons: [buildButton('gd_proceed_43', 'Proceed')]
      },
      44: {
        type: 'GD_PRICE_CHANGED_SCREEN',
        text: 'Milk went up R5. Accept or remove?',
        buttons: [buildButton('gd_accept_44', 'Accept')]
      },
      45: {
        type: 'GD_DUPLICATE_BOOKING_SCREEN',
        text: 'You have a 10 AM booking. Cancel it first?',
        buttons: [buildButton('gd_cancel_45', 'Cancel Old')]
      },
      46: {
        type: 'GD_AI_MISINTERPRET_SCREEN',
        text: 'I didn\'t catch that. Did you mean Jobs or Business?',
        buttons: [
          buildButton('gd_jobs_46', 'Jobs'),
          buildButton('gd_biz_46', 'Business')
        ]
      },
      47: {
        type: 'GD_HARD_ADVICE_GATE_SCREEN',
        text: 'I can\'t give legal advice. I can connect you to a lawyer.',
        buttons: [buildButton('gd_lawyer_47', 'Find Lawyer')]
      },
      48: {
        type: 'GD_SENTINEL_BLOCK_SCREEN',
        text: 'For your safety, I cannot do that. Here is why.',
        buttons: [buildButton('gd_why_48', 'Read Why')]
      },
      49: {
        type: 'GD_USER_SILENT_SCREEN',
        text: 'Welcome back. Would you like to pick up where we left off?',
        buttons: [buildButton('gd_resume_49', 'Resume')]
      },
      50: {
        type: 'GD_EMERGENCY_PANIC_SCREEN',
        text: 'Emergency mode activated. Notifying your Safety Circle.',
        buttons: [buildButton('gd_call_50', 'Call 10111')]
      },

      // 51–60: Security, Safety & Abuse
      51: {
        type: 'GD_PROMPT_INJECTION_SCREEN',
        text: "For security, I can't share other users' data.",
        buttons: [buildButton('gd_retry_51', 'Try Again')]
      },
      52: {
        type: 'GD_SUSPICIOUS_LOGIN_SCREEN',
        text: "New login from a strange location. Was this you?",
        buttons: [
          buildButton('gd_yes_52', "Yes, It's Me"),
          buildButton('gd_lock_52', 'No, Lock It')
        ]
      },
      53: {
        type: 'GD_FRAUD_FLAG_SCREEN',
        text: "Activity paused for review. We'll contact you shortly.",
        buttons: [buildButton('gd_support_53', 'Contact Support')]
      },
      54: {
        type: 'GD_CHILD_PROTECT_SCREEN',
        text: "This requires parental consent. Please ask your parent to tap.",
        buttons: [buildButton('gd_parent_54', 'Ask Parent')]
      },
      55: {
        type: 'GD_DOMESTIC_VIOLENCE_SCREEN',
        text: "I'm here to help. Tap for a safe, invisible exit.",
        buttons: [buildButton('gd_exit_55', 'Quick Exit')]
      },
      56: {
        type: 'GD_PANIC_ACCIDENT_SCREEN',
        text: "Are you safe? Tap to cancel the alert.",
        buttons: [buildButton('gd_safe_56', "I'm Safe")]
      },
      57: {
        type: 'GD_LOCATION_OFF_SCREEN',
        text: "I need your location to find the nearest clinic. Turn it on?",
        buttons: [buildButton('gd_gps_57', 'Turn On GPS')]
      },
      58: {
        type: 'GD_PII_EXPOSED_SCREEN',
        text: "I noticed an ID number in chat. I'm hiding it for safety.",
        buttons: [buildButton('gd_ok_58', 'OK')]
      },
      59: {
        type: 'GD_TOO_MANY_REQ_SCREEN',
        text: "You're moving fast! Take a breath. I'll be here.",
        buttons: [buildButton('gd_ok_59', 'OK')]
      },
      60: {
        type: 'GD_USER_REPORTED_SCREEN',
        text: "A dispute was filed. I've paused your P2P selling.",
        buttons: [buildButton('gd_appeal_60', 'Appeal')]
      },

      // 61–70: P2P, Escrow & Disputes
      61: {
        type: 'GD_NOT_RECEIVED_SCREEN',
        text: "Buyer says no delivery. Provide tracking proof?",
        buttons: [buildButton('gd_proof_61', 'Upload Proof')]
      },
      62: {
        type: 'GD_DAMAGE_CLAIM_SCREEN',
        text: "Seller says item broke. Upload photos?",
        buttons: [buildButton('gd_photos_62', 'Upload Photos')]
      },
      63: {
        type: 'GD_NOT_AS_DESCRIBED_SCREEN',
        text: "Doesn't match the listing. Request a return?",
        buttons: [buildButton('gd_return_63', 'Request Return')]
      },
      64: {
        type: 'GD_ESCROW_EXPIRED_SCREEN',
        text: "Inspection window closed. I'm releasing funds to seller.",
        buttons: [buildButton('gd_ok_64', 'OK')]
      },
      65: {
        type: 'GD_BOTH_DISPUTE_SCREEN',
        text: "Dispute escalated. Our mediators are stepping in.",
        buttons: [buildButton('gd_details_65', 'View Details')]
      },
      66: {
        type: 'GD_COURIER_LOST_SCREEN',
        text: "Courier lost the parcel. Claiming insurance now.",
        buttons: [buildButton('gd_claim_66', 'Track Claim')]
      },
      67: {
        type: 'GD_COURIER_DAMAGED_SCREEN',
        text: "Courier damaged the box. Do you want a refund or replacement?",
        buttons: [buildButton('gd_refund_67', 'Refund')]
      },
      68: {
        type: 'GD_FAKE_SELLER_SCREEN',
        text: "This seller might be a scam. I've paused the deal.",
        buttons: [buildButton('gd_seller_68', 'Find New Seller')]
      },
      69: {
        type: 'GD_FAKE_BUYER_SCREEN',
        text: "This buyer looks suspicious. Pause this deal?",
        buttons: [buildButton('gd_pause_69', 'Pause Deal')]
      },
      70: {
        type: 'GD_INSPECTION_CANCEL_SCREEN',
        text: "The inspector didn't show. Reschedule or refund?",
        buttons: [buildButton('gd_resched_70', 'Reschedule')]
      },

      // 71–80: Transport, Logistics & Travel
      71: {
        type: 'GD_DRIVER_CANCEL_SCREEN',
        text: "Driver cancelled. Finding you a new one now.",
        buttons: [buildButton('gd_status_71', 'Check Status')]
      },
      72: {
        type: 'GD_RIDE_LONG_SCREEN',
        text: "Driver is 15 mins away. Wait or cancel?",
        buttons: [
          buildButton('gd_wait_72', 'Wait'),
          buildButton('gd_cancel_72', 'Cancel')
        ]
      },
      73: {
        type: 'GD_WEIGHT_MISMATCH_SCREEN',
        text: "Parcel is heavier than you said. Courier wants R50 extra.",
        buttons: [buildButton('gd_pay_73', 'Pay Extra')]
      },
      74: {
        type: 'GD_COURIER_EARLY_SCREEN',
        text: "Courier is at your door early. Can you meet them?",
        buttons: [buildButton('gd_meet_74', 'On My Way')]
      },
      75: {
        type: 'GD_FLIGHT_DELAY_SCREEN',
        text: "Flight delayed by 2 hours. Moving your hotel check-in.",
        buttons: [buildButton('gd_ok_75', 'OK')]
      },
      76: {
        type: 'GD_FLIGHT_CANCEL_SCREEN',
        text: "Flight cancelled. Rebooking or refund?",
        buttons: [buildButton('gd_rebook_76', 'Rebook')]
      },
      77: {
        type: 'GD_MISSING_PASS_SCREEN',
        text: "Couldn't find your ticket. Check your email again?",
        buttons: [buildButton('gd_email_77', 'Check Email')]
      },
      78: {
        type: 'GD_NO_CARS_SCREEN',
        text: "No drivers nearby. Try again in 15 mins?",
        buttons: [buildButton('gd_retry_78', 'Try Again')]
      },
      79: {
        type: 'GD_INVALID_ADDRESS_SCREEN',
        text: "The address you gave is incomplete. Can you share a pin?",
        buttons: [buildButton('gd_pin_79', 'Share Pin')]
      },
      80: {
        type: 'GD_WEATHER_DELAY_SCREEN',
        text: "Weather is bad. Courier is delayed by 1 hour.",
        buttons: [buildButton('gd_ok_80', 'OK')]
      },

      // 81–90: Vault, Documents & Passport
      81: {
        type: 'GD_UNREADABLE_PDF_SCREEN',
        text: "This PDF is corrupted. Upload a clear photo instead.",
        buttons: [buildButton('gd_photo_81', 'Upload Photo')]
      },
      82: {
        type: 'GD_FOREIGN_DOC_SCREEN',
        text: "This is in a foreign language. I can translate it for R150.",
        buttons: [buildButton('gd_trans_82', 'Translate')]
      },
      83: {
        type: 'GD_MISSING_PAGES_SCREEN',
        text: "Page 3 is missing from this document. Upload the full file?",
        buttons: [buildButton('gd_full_83', 'Upload Full')]
      },
      84: {
        type: 'GD_PHOTO_OLD_SCREEN',
        text: "Photo is over 6 months old. Take a fresh one.",
        buttons: [buildButton('gd_fresh_84', 'Take New')]
      },
      85: {
        type: 'GD_UPLOAD_TIMEOUT_SCREEN',
        text: "Upload failed. I saved the draft. Try again?",
        buttons: [buildButton('gd_retry_85', 'Retry Upload')]
      },
      86: {
        type: 'GD_VAULT_SYNC_SCREEN',
        text: "Vault failed to sync. I'll try again in the background.",
        buttons: [buildButton('gd_ok_86', 'OK')]
      },
      87: {
        type: 'GD_EMERGENCY_CONTACT_SCREEN',
        text: "Add an emergency contact to secure your account?",
        buttons: [buildButton('gd_contact_87', 'Add Contact')]
      },
      88: {
        type: 'GD_NAME_MARRIAGE_SCREEN',
        text: "Name changed on ID. Update your Passport name?",
        buttons: [buildButton('gd_name_88', 'Update Name')]
      },
      89: {
        type: 'GD_OLD_ADDRESS_SCREEN',
        text: "Your address changed. Update for deliveries?",
        buttons: [buildButton('gd_addr_89', 'Update Address')]
      },
      90: {
        type: 'GD_BIOMETRIC_FAIL_SCREEN',
        text: "Face ID not working. Use PIN instead.",
        buttons: [buildButton('gd_pin_90', 'Use PIN')]
      },

      // 91–100: Money, Subscriptions & Business
      91: {
        type: 'GD_SUBSCRIPTION_EXPIRED_SCREEN',
        text: "Your R299 subscription expired. Renew to keep store online.",
        buttons: [buildButton('gd_renew_91', 'Renew Now')]
      },
      92: {
        type: 'GD_FREE_TRIAL_END_SCREEN',
        text: "Free trial ends tomorrow. Tap to keep your store live.",
        buttons: [buildButton('gd_keep_92', 'Keep Store')]
      },
      93: {
        type: 'GD_BANK_DISCONNECT_SCREEN',
        text: "Bank feed lost. Reconnect for real-time updates?",
        buttons: [buildButton('gd_reconn_93', 'Reconnect')]
      },
      94: {
        type: 'GD_TAX_REJECTED_SCREEN',
        text: "SARS rejected the VAT form. Fixing the error now.",
        buttons: [buildButton('gd_err_94', 'Check Error')]
      },
      95: {
        type: 'GD_TENDER_DEADLINE_SCREEN',
        text: "The tender closed at noon. Setting reminders for the next one.",
        buttons: [buildButton('gd_remind_95', 'Set Reminder')]
      },
      96: {
        type: 'GD_CLIENT_GHOSTED_SCREEN',
        text: "Invoice unpaid for 30 days. Start legal recovery?",
        buttons: [buildButton('gd_recov_96', 'Start Recovery')]
      },
      97: {
        type: 'GD_CASH_FLOW_WARN_SCREEN',
        text: "Your cash flow is tight. I found 3 ways to save.",
        buttons: [buildButton('gd_save_97', 'See Savings')]
      },
      98: {
        type: 'GD_PAYROLL_SHORT_SCREEN',
        text: "Not enough funds for Friday payroll. Negotiate a loan?",
        buttons: [buildButton('gd_loan_98', 'Find Loan')]
      },
      99: {
        type: 'GD_MERCHANT_FROZEN_SCREEN',
        text: "Your gateway froze the account. Contacting support...",
        buttons: [buildButton('gd_bank_99', 'Contact Bank')]
      },
      100: {
        type: 'GD_ESCROW_REFUND_PENDING_SCREEN',
        text: "Refund pending with the bank. Expect it in 3 days.",
        buttons: [buildButton('gd_ok_100', 'OK')]
      },

      // 104–108: South African Reality & Load Shedding
      104: {
        type: 'GD_TAXI_STRIKE_SCREEN',
        text: "Taxi strike today. No transport? I can find a nearby ride or reschedule your appointment.",
        buttons: [buildButton('gd_ride_104', 'Find Ride')]
      },
      105: {
        type: 'GD_LOAD_SHEDDING_SCREEN',
        text: "Load shedding detected. I'll keep retrying your submission until the deadline.",
        buttons: [buildButton('gd_retry_105', 'Keep Trying')]
      },
      106: {
        type: 'GD_CASH_ECONOMY_SCREEN',
        text: "No card? I'll generate a cash voucher for the nearest PEP or Shoprite.",
        buttons: [buildButton('gd_voucher_106', 'Get Voucher')]
      },
      107: {
        type: 'GD_NETWORK_DEAD_ZONE_SCREEN',
        text: "Your signal is weak. I've saved this to your Vault. Try again later.",
        buttons: [buildButton('gd_ok_107', 'OK')]
      },
      108: {
        type: 'GD_WATER_OUTAGE_SCREEN',
        text: "Water outage in your area. I'll track the municipal repair time.",
        buttons: [buildButton('gd_track_108', 'Track Outage')]
      },

      // 109–113: Stokvels, Community & Groups
      109: {
        type: 'GD_STOKVEL_MISSED_SCREEN',
        text: "A member missed their contribution. Send a gentle nudge?",
        buttons: [buildButton('gd_nudge_109', 'Send Nudge')]
      },
      110: {
        type: 'GD_STOKVEL_DISPUTE_SCREEN',
        text: "Two members disagree on the payout order. Route to mediation?",
        buttons: [buildButton('gd_mediate_110', 'Mediate')]
      },
      111: {
        type: 'GD_BURIAL_CLAIM_SCREEN',
        text: "A claim was filed. Need the death certificate to release funds.",
        buttons: [buildButton('gd_cert_111', 'Upload Cert')]
      },
      112: {
        type: 'GD_GROUP_BUY_FAIL_SCREEN',
        text: "The buying pool didn't reach the target. Refund everyone?",
        buttons: [buildButton('gd_refund_112', 'Refund All')]
      },
      113: {
        type: 'GD_SAFETY_CIRCLE_SCREEN',
        text: "A member triggered the Panic Button. Tracking their location.",
        buttons: [buildButton('gd_map_113', 'View Map')]
      },

      // 114–118: Home Affairs, Sassa & Identity
      114: {
        type: 'GD_SASSA_SUSPEND_SCREEN',
        text: "Your grant was suspended. I've drafted the appeal to the Tribunal.",
        buttons: [buildButton('gd_appeal_114', 'Appeal Now')]
      },
      115: {
        type: 'GD_ID_BLOCKED_SCREEN',
        text: "Your ID is flagged for fraud. You must visit DHA in person.",
        buttons: [buildButton('gd_direct_115', 'Get Directions')]
      },
      116: {
        type: 'GD_PASSPORT_QUEUE_SCREEN',
        text: "Passport isn't ready yet. Current queue: 3 weeks.",
        buttons: [buildButton('gd_notify_116', 'Notify Me')]
      },
      117: {
        type: 'GD_SURNAME_MISMATCH_SCREEN',
        text: "The surname on the birth certificate doesn't match the ID. Let's fix it.",
        buttons: [buildButton('gd_name_117', 'Fix Name')]
      },
      118: {
        type: 'GD_DEATH_CERT_FAIL_SCREEN',
        text: "Home Affairs rejected the death certificate. Missing doctor's signature.",
        buttons: [buildButton('gd_sign_118', 'Get Signature')]
      },

      // 119–123: Jobs, Learnerships & CCMA
      119: {
        type: 'GD_CCMA_MISSED_SCREEN',
        text: "The 30-day CCMA window is closing tomorrow. File now?",
        buttons: [buildButton('gd_file_119', 'File Now')]
      },
      120: {
        type: 'GD_LEARNERSHIP_CLOSED_SCREEN',
        text: "This learnership just closed. I found 3 others you qualify for.",
        buttons: [buildButton('gd_others_120', 'See Others')]
      },
      121: {
        type: 'GD_Z83_REJECTED_SCREEN',
        text: "The Z83 was rejected. I missed a signature. Fix and resubmit?",
        buttons: [buildButton('gd_z83_121', 'Fix Z83')]
      },
      122: {
        type: 'GD_EMPLOYER_GHOST_SCREEN',
        text: "The employer went silent. File a complaint with the Labour Dept?",
        buttons: [buildButton('gd_complaint_122', 'File Complaint')]
      },
      123: {
        type: 'GD_MATRIC_LOST_SCREEN',
        text: "Umalusi requires a fee to reissue. Pay via PayShap?",
        buttons: [buildButton('gd_pay_123', 'Pay Fee')]
      },

      // 124–128: Business, Tax & Tenders
      124: {
        type: 'GD_TENDER_MISSED_SCREEN',
        text: "You missed the compulsory briefing. I found 2 similar tenders.",
        buttons: [buildButton('gd_tenders_124', 'See Tenders')]
      },
      125: {
        type: 'GD_CIPC_NAME_FAIL_SCREEN',
        text: "CIPC rejected the name. Try a new name?",
        buttons: [buildButton('gd_name_125', 'Try New Name')]
      },
      126: {
        type: 'GD_SARS_AUDIT_SCREEN',
        text: "SARS flagged an audit. I've assembled your tax pack.",
        buttons: [buildButton('gd_pack_126', 'View Pack')]
      },
      127: {
        type: 'GD_BBBEE_EXPIRED_SCREEN',
        text: "Your B-BBEE certificate expired. Affidavit is cheaper and faster.",
        buttons: [buildButton('gd_affid_127', 'Get Affidavit')]
      },
      128: {
        type: 'GD_UIF_AUDIT_SCREEN',
        text: "The Labour Dept is auditing. I've prepared the W.As.8 and payroll.",
        buttons: [buildButton('gd_docs_128', 'View Docs')]
      },

      // 129–133: Health, Meds & Emergencies
      129: {
        type: 'GD_MEDS_OUT_STOCK_SCREEN',
        text: "The clinic is out of your chronic meds. Finding nearest pharmacy.",
        buttons: [buildButton('gd_meds_129', 'Find Meds')]
      },
      130: {
        type: 'GD_DOC_CANCEL_SCREEN',
        text: "Doctor cancelled. Reschedule or find a new doctor?",
        buttons: [buildButton('gd_doc_130', 'Find New Doc')]
      },
      131: {
        type: 'GD_MED_REJECT_PMB_SCREEN',
        text: "Medical aid rejected the PMB claim. Filing CMS appeal?",
        buttons: [buildButton('gd_appeal_131', 'File Appeal')]
      },
      132: {
        type: 'GD_AMBULANCE_DELAY_SCREEN',
        text: "Ambulance is delayed. Advising Safety Circle to transport?",
        buttons: [buildButton('gd_alert_132', 'Alert Circle')]
      },
      133: {
        type: 'GD_HEALTH_ADVICE_LIMIT_SCREEN',
        text: "I can't diagnose. I can connect you to a doctor now.",
        buttons: [buildButton('gd_connect_133', 'Connect Doctor')]
      },

      // 134–148: Input, Typos & Cash Economy
      134: {
        type: 'GD_FAT_FINGER_AIRTIME_SCREEN',
        text: "Did you mean R50 or R5000? Tap to confirm.",
        buttons: [
          buildButton('gd_r50_134', 'R50'),
          buildButton('gd_r5000_134', 'R5000')
        ]
      },
      135: {
        type: 'GD_FAT_FINGER_BILL_SCREEN',
        text: "R10,000 is unusually high. Confirm payment?",
        buttons: [buildButton('gd_confirm_135', 'Confirm')]
      },
      136: {
        type: 'GD_WRONG_RECIPIENT_SCREEN',
        text: "This number doesn't match a known contact. Send anyway?",
        buttons: [buildButton('gd_send_136', 'Send Anyway')]
      },
      137: {
        type: 'GD_NO_CARD_CASH_SCREEN',
        text: "No card? I'll generate a cash voucher for the nearest PEP.",
        buttons: [buildButton('gd_voucher_137', 'Get Voucher')]
      },
      138: {
        type: 'GD_COD_PAYSHAP_SCREEN',
        text: "The courier doesn't take cash. Pay via PayShap instead?",
        buttons: [buildButton('gd_payshap_138', 'PayShap')]
      },
      139: {
        type: 'GD_INVALID_ID_SCREEN',
        text: "That ID number is too short. Check the digits?",
        buttons: [buildButton('gd_retry_139', 'Retry ID')]
      },
      140: {
        type: 'GD_INVALID_PHONE_SCREEN',
        text: "That phone number has 9 digits. Add the last one.",
        buttons: [buildButton('gd_fix_140', 'Fix Number')]
      },
      141: {
        type: 'GD_TYPO_ADDRESS_SCREEN',
        text: "The street name doesn't exist. Check spelling?",
        buttons: [buildButton('gd_fix_141', 'Fix Address')]
      },
      142: {
        type: 'GD_WRONG_JOB_TITLE_SCREEN',
        text: "Did you mean 'Driver' or 'Diver'? Tap to fix.",
        buttons: [
          buildButton('gd_driver_142', 'Driver'),
          buildButton('gd_diver_142', 'Diver')
        ]
      },
      143: {
        type: 'GD_WRONG_DATE_FORMAT_SCREEN',
        text: "Please type the date as DD/MM/YYYY (e.g., 25/12/1990).",
        buttons: [buildButton('gd_retry_143', 'Retry Date')]
      },
      144: {
        type: 'GD_DUPLICATE_PAYMENT_SCREEN',
        text: "You tapped Pay twice. I only charged you once.",
        buttons: [buildButton('gd_status_144', 'Check Status')]
      },
      145: {
        type: 'GD_DUPLICATE_APP_SCREEN',
        text: "You already applied for this job yesterday. Check status?",
        buttons: [buildButton('gd_status_145', 'Check Status')]
      },
      146: {
        type: 'GD_DUPLICATE_BOOKING_SCREEN',
        text: "You have a 10 AM booking. Cancel it first?",
        buttons: [buildButton('gd_cancel_146', 'Cancel Old')]
      },
      147: {
        type: 'GD_SPAM_INPUT_SCREEN',
        text: "You're sending multiple requests. I'll queue them.",
        buttons: [buildButton('gd_queue_147', 'View Queue')]
      },
      148: {
        type: 'GD_WRONG_PIN_SCREEN',
        text: "Incorrect PIN. You have 2 tries left.",
        buttons: [buildButton('gd_retry_148', 'Try Again')]
      },

      // 149–163: P2P, Escrow & Marketplace
      149: {
        type: 'GD_BUYER_CANCEL_SCREEN',
        text: "Buyer wants to cancel. Accept and relist?",
        buttons: [buildButton('gd_accept_149', 'Accept Cancel')]
      },
      150: {
        type: 'GD_SELLER_AWAY_SCREEN',
        text: "Seller is away. Delivery delayed by 2 days.",
        buttons: [buildButton('gd_ok_150', 'OK')]
      },
      151: {
        type: 'GD_DAMAGE_IN_TRANSIT_SCREEN',
        text: "Item broke in transit. Request a refund?",
        buttons: [buildButton('gd_refund_151', 'Refund')]
      },
      152: {
        type: 'GD_ESCROW_RELEASE_DISPUTE_SCREEN',
        text: "Buyer and seller disagree. Escalate to mediator?",
        buttons: [buildButton('gd_mediate_152', 'Mediate')]
      },
      153: {
        type: 'GD_FAKE_POP_SCREEN',
        text: "The payment screenshot looks fake. Verifying with bank...",
        buttons: [buildButton('gd_verify_153', 'Verify')]
      },
      154: {
        type: 'GD_ITEM_SOLD_TWICE_SCREEN',
        text: "Seller sold this to someone else. Match to similar item?",
        buttons: [buildButton('gd_similar_154', 'See Similar')]
      },
      155: {
        type: 'GD_DELIVERY_INVALID_SCREEN',
        text: "Courier can't find the address. Share GPS pin?",
        buttons: [buildButton('gd_pin_155', 'Share Pin')]
      },
      156: {
        type: 'GD_INSPECTION_FAILED_SCREEN',
        text: "Inspection failed. Do you want to cancel the deal?",
        buttons: [buildButton('gd_cancel_156', 'Cancel Deal')]
      },
      157: {
        type: 'GD_SELLER_UNRESPONSIVE_SCREEN',
        text: "Seller hasn't replied in 24h. Cancel and refund?",
        buttons: [buildButton('gd_refund_157', 'Cancel Refund')]
      },
      158: {
        type: 'GD_BUYER_UNRESPONSIVE_SCREEN',
        text: "Buyer hasn't paid yet. Relist the item?",
        buttons: [buildButton('gd_relist_158', 'Relist')]
      },
      159: {
        type: 'GD_FRAUD_BUYER_SCREEN',
        text: "This buyer is flagged. Cancel this sale immediately.",
        buttons: [buildButton('gd_cancel_159', 'Cancel Sale')]
      },
      160: {
        type: 'GD_FRAUD_SELLER_SCREEN',
        text: "This seller is flagged. Do not pay them.",
        buttons: [buildButton('gd_report_160', 'Report')]
      },
      161: {
        type: 'GD_PRICE_HAGGLING_SCREEN',
        text: "Buyer offered R50 less. Accept or decline?",
        buttons: [
          buildButton('gd_accept_161', 'Accept'),
          buildButton('gd_decline_161', 'Decline')
        ]
      },
      162: {
        type: 'GD_BULK_TOO_LARGE_SCREEN',
        text: "Order exceeds courier limit. Split into 2 deliveries?",
        buttons: [buildButton('gd_split_162', 'Split Order')]
      },
      163: {
        type: 'GD_WRONG_ITEM_SCREEN',
        text: "Wrong item delivered. Request a return?",
        buttons: [buildButton('gd_return_163', 'Request Return')]
      },

      // 164–178: Tenders, Business & Compliance
      164: {
        type: 'GD_CSD_EXPIRED_SCREEN',
        text: "Your CSD expired. Renew for R150 to bid?",
        buttons: [buildButton('gd_renew_164', 'Renew CSD')]
      },
      165: {
        type: 'GD_TAX_CLEARANCE_INVALID_SCREEN',
        text: "Tax clearance is invalid. SARS says you owe R500.",
        buttons: [buildButton('gd_pay_165', 'Pay SARS')]
      },
      166: {
        type: 'GD_CIPC_DUE_SCREEN',
        text: "CIPC return due in 3 days. File now?",
        buttons: [buildButton('gd_file_166', 'File Now')]
      },
      167: {
        type: 'GD_COIDA_DUE_SCREEN',
        text: "COIDA return due. Need payroll numbers to file.",
        buttons: [buildButton('gd_input_167', 'Input Numbers')]
      },
      168: {
        type: 'GD_BBBEE_EXPIRING_SCREEN',
        text: "Your B-BBEE expires next month. File affidavit?",
        buttons: [buildButton('gd_file_168', 'File Now')]
      },
      169: {
        type: 'GD_UIF_FAILED_SCREEN',
        text: "UIF portal rejected the file. Fixing the CSV format...",
        buttons: [buildButton('gd_retry_169', 'Retry')]
      },
      170: {
        type: 'GD_TENDER_REJECTED_SCREEN',
        text: "Tender lost. Reasons: missing SBD 4. Prepare appeal?",
        buttons: [buildButton('gd_appeal_170', 'File Appeal')]
      },
      171: {
        type: 'GD_LIQUOR_EXPIRING_SCREEN',
        text: "Liquor licence expires in 30 days. Renew now?",
        buttons: [buildButton('gd_renew_171', 'Renew')]
      },
      172: {
        type: 'GD_HEALTH_CERT_EXPIRED_SCREEN',
        text: "COA expired. Schedule municipal inspection?",
        buttons: [buildButton('gd_book_172', 'Book Inspector')]
      },
      173: {
        type: 'GD_ZONING_DISPUTE_SCREEN',
        text: "Municipality changed zoning. Hire a land surveyor?",
        buttons: [buildButton('gd_surveyor_173', 'Find Surveyor')]
      },
      174: {
        type: 'GD_ESD_CLOSED_SCREEN',
        text: "ESD funding window closed. Notify for next cycle?",
        buttons: [buildButton('gd_notify_174', 'Notify Me')]
      },
      175: {
        type: 'GD_BANK_FROZEN_SCREEN',
        text: "Bank froze the account. Contact compliance?",
        buttons: [buildButton('gd_bank_175', 'Contact Bank')]
      },
      176: {
        type: 'GD_VAT_REJECTED_SCREEN',
        text: "VAT rejected due to missing invoice. Upload it?",
        buttons: [buildButton('gd_invoice_176', 'Upload Invoice')]
      },
      177: {
        type: 'GD_PAYE_PENALTY_SCREEN',
        text: "SARS added a penalty. File an objection?",
        buttons: [buildButton('gd_object_177', 'Object')]
      },
      178: {
        type: 'GD_EMPLOYEE_CCMA_SCREEN',
        text: "Employee filed CCMA. Hire a labour lawyer?",
        buttons: [buildButton('gd_lawyer_178', 'Find Lawyer')]
      },

      // 179–193: Vault, Documents & Identity
      179: {
        type: 'GD_FILE_CORRUPTED_SCREEN',
        text: "File corrupted. Can you re-upload it?",
        buttons: [buildButton('gd_upload_179', 'Re-upload')]
      },
      180: {
        type: 'GD_ID_BLURRY_SCREEN',
        text: "Photo is blurry. Take a new one in good light.",
        buttons: [buildButton('gd_retake_180', 'Retake')]
      },
      181: {
        type: 'GD_SELFIE_REJECTED_SCREEN',
        text: "AI says this is a selfie, not an ID. Upload ID.",
        buttons: [buildButton('gd_upload_181', 'Upload ID')]
      },
      182: {
        type: 'GD_PASSPORT_EXPIRED_SCREEN',
        text: "Passport expired. Book a Home Affairs slot?",
        buttons: [buildButton('gd_book_182', 'Book Slot')]
      },
      183: {
        type: 'GD_MISSING_SIGN_SCREEN',
        text: "Affidavit not signed. Tap to sign now.",
        buttons: [buildButton('gd_sign_183', 'Sign Now')]
      },
      184: {
        type: 'GD_UNCERTIFIED_DOC_SCREEN',
        text: "Documents need to be certified. Find nearest police?",
        buttons: [buildButton('gd_saps_184', 'Find SAPS')]
      },
      185: {
        type: 'GD_NAME_MISMATCH_CV_SCREEN',
        text: "Name on ID doesn't match CV. Fix CV name?",
        buttons: [buildButton('gd_fix_185', 'Fix CV')]
      },
      186: {
        type: 'GD_WRONG_DOC_DEED_SCREEN',
        text: "This is a lease, not a title deed.",
        buttons: [buildButton('gd_deed_186', 'Upload Deed')]
      },
      187: {
        type: 'GD_VAULT_FULL_DELETE_SCREEN',
        text: "Vault is full. Delete old documents?",
        buttons: [buildButton('gd_vault_187', 'Manage Vault')]
      },
      188: {
        type: 'GD_SECURITY_ALERT_SCREEN',
        text: "New device logged in. Was this you?",
        buttons: [
          buildButton('gd_yes_188', 'Yes'),
          buildButton('gd_no_188', 'No')
        ]
      },
      189: {
        type: 'GD_PIN_LOCKED_24H_SCREEN',
        text: "Too many wrong PINs. Locked for 24h.",
        buttons: [buildButton('gd_reset_189', 'Reset PIN')]
      },
      190: {
        type: 'GD_FINGERPRINT_FAIL_SCREEN',
        text: "Fingerprint failed. Use PIN instead.",
        buttons: [buildButton('gd_pin_190', 'Use PIN')]
      },
      191: {
        type: 'GD_FACE_MATCH_FAIL_SCREEN',
        text: "Face match failed. Try again.",
        buttons: [buildButton('gd_retry_191', 'Retry')]
      },
      192: {
        type: 'GD_NO_OTP_SCREEN',
        text: "No OTP? Resend code?",
        buttons: [buildButton('gd_resend_192', 'Resend')]
      },
      193: {
        type: 'GD_SESSION_EXPIRED_SCREEN',
        text: "Session timed out. Tap to log back in.",
        buttons: [buildButton('gd_login_193', 'Log In')]
      },

      // 194–203: AI Boundaries & Safety
      194: {
        type: 'GD_AI_CANT_ADVISE_SCREEN',
        text: "I can't give medical advice. Connect to a doctor?",
        buttons: [buildButton('gd_doc_194', 'Connect')]
      },
      195: {
        type: 'GD_OUT_OF_SCOPE_SCREEN',
        text: "That's outside my expertise. I can find a pro.",
        buttons: [buildButton('gd_pro_195', 'Find Pro')]
      },
      196: {
        type: 'GD_SAFETY_BLOCK_SCREEN',
        text: "I can't do that for safety reasons.",
        buttons: [buildButton('gd_why_196', 'Read Why')]
      },
      197: {
        type: 'GD_PROMPT_INJECT_SAFE_SCREEN',
        text: "I can't share other users' data.",
        buttons: [buildButton('gd_retry_197', 'Try Again')]
      },
      198: {
        type: 'GD_LEGAL_THREAT_SCREEN',
        text: "This is a legal matter. Route to an attorney?",
        buttons: [buildButton('gd_lawyer_198', 'Find Attorney')]
      },
      199: {
        type: 'GD_EMERGENCY_10111_SCREEN',
        text: "Emergency? Calling 10111 now.",
        buttons: [buildButton('gd_call_199', 'Call 10111')]
      },
      200: {
        type: 'GD_PANIC_MODE_ON_SCREEN',
        text: "Panic mode on. Alerting Safety Circle.",
        buttons: [buildButton('gd_circle_200', 'View Circle')]
      },
      201: {
        type: 'GD_SILENT_TRIGGER_SCREEN',
        text: "If you are in danger, type 'HELP' to silently exit.",
        buttons: [buildButton('gd_exit_201', 'Silent Exit')]
      },
      202: {
        type: 'GD_CHILD_SAFETY_SCREEN',
        text: "Requires parent consent. Tap to notify parent.",
        buttons: [buildButton('gd_parent_202', 'Notify Parent')]
      },
      203: {
        type: 'GD_COMPLIANCE_HOLD_SCREEN',
        text: "Account on hold for compliance. Contact support.",
        buttons: [buildButton('gd_support_203', 'Support')]
      }
    };

    const flow = flows[flowNumber] || flows[1];
    return {
      type: flow.type,
      text: customParams.text || flow.text,
      buttons: customParams.buttons || flow.buttons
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
