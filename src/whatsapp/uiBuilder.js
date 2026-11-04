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

    const title = 'Unlock Free Readiness Pack';
    return {
      type: 'EMPLOYMENT_PACK_SCREEN',
      text,
      buttons: [
        { type: 'reply', reply: { id: `tap_approve_${transactionId}`, title } },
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
    let text = `✨ *myAI™ Storefront* ✨\n` +
      `───────────────\n\n` +
      `Here are trusted stores near you with 0% markup. Tap any store below to browse products.\n\n`;

    const storeButtons = [];

    stores.forEach((store, idx) => {
      text += `${idx + 1}️⃣ *${store.name}* • ${store.category}\n`;
      if (store.image) text += `🖼️ *Preview:* ${store.image}\n`;
      text += `\n`;

      storeButtons.push(
        buildButton(`store_${store.id}`, `🏬 ${store.name}`)
      );
    });

    text += `───────────────\n` +
      `💡 *0% Markup:* You pay exact in-store prices across all merchants!`;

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
      `🆔 *Ref:* ${orderId}\n` +
      `🚦 *Status:* *${status}*\n` +
      `🛵 *Driver:* *${driverName}* (${courierName})\n` +
      `⏱️ *ETA:* *${etaMinutes} mins away*\n\n` +
      `───────────────\n` +
      `You will receive a photo proof upon door delivery.`;

    return {
      type: 'LIVE_ORDER_SCREEN',
      text,
      buttons: [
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
}
