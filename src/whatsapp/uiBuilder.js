import { centsToRandsFormatted } from '../lib/money.js';
import { translate } from '../lib/i18n.js';

const ORDER_STATUS_LABELS = Object.freeze({
  PENDING_RESTAURANT: 'Waiting for the restaurant to accept',
  ACCEPTED_BY_RESTAURANT: 'Restaurant accepted the order',
  PAYMENT_PENDING: 'Waiting for payment',
  PAID: 'Payment received',
  PREPARING: 'Being prepared',
  READY_FOR_PICKUP: 'Ready for collection',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  DELIVERY_FAILED: 'Delivery problem — support is needed'
});
const friendlyOrderStatus = (status) => {
  const key = String(status || '').trim().toUpperCase();
  return ORDER_STATUS_LABELS[key] || String(status || 'Being updated').replace(/[_-]+/g, ' ').toLowerCase();
};

export class WhatsAppUIBuilder {
  /**
   * FLIGHT OPTIONS SCREEN (FREE vs CONCIERGE ALL-IN SINGLE TOTAL)
   */
  renderFlightOptionsScreen({ flight, feeCents = 35000 }) {
    const flightRands = centsToRandsFormatted(flight.priceCents);
    const totalAllInCents = flight.priceCents + feeCents;
    const totalAllInRands = centsToRandsFormatted(totalAllInCents);

    return {
      type: 'FLIGHT_OPTIONS_SCREEN',
      text: `✈️ *Flight option found*\n` +
        `───────────────\n\n` +
        `Found *${flight.airline}* ${flight.route} at *${flight.departureTime}*\n` +
        `💵 *Flight Price:* ${flightRands}\n\n` +
        `Choose your booking preference:\n\n` +
        `*Option 1: Free* — I'll send you a booking link (${flightRands})\n` +
        `*Option 2: Booking help (${totalAllInRands})* — mrAI helps arrange the booking and requests check-in. The airline must confirm both.`,
      buttons: [
        { type: 'reply', reply: { id: `flight_free_${flight.offerId}`, title: `🔗 Free (${flightRands})` } },
        { type: 'reply', reply: { id: `flight_concierge_${flight.offerId}`, title: `🛎️ Booking help (${totalAllInRands})` } }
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
      text: `Pay R${totalRands} for the flight and booking help: ${paymentUrl}\n\n` +
        `📋 *Price Breakdown (Combined into One Single Total):*\n` +
        `• Airline Ticket: ${flightRands}\n` +
        `• Booking help and check-in fee: ${feeRands}\n` +
        `💳 *ONE TOTAL YOU PAY:* *${totalRands}*\n\n` +
        `This pays for help arranging the booking and requesting check-in. I’ll send your boarding pass only after the airline provides it.\n\n` +
        `⚠️ *Important:* A payment does not itself confirm a flight booking. mrAI confirms the booking only after the airline sends a booking reference. The airline or booking service handles changes, cancellations and refunds. The airline or booking service must confirm when a held seat expires.`
    };
  }

  /**
   * FLIGHT BOOKED CONFIRMATION SCREEN WITH TAX INVOICE & GROUND TRANSFER BUTTONS
   */
  renderFlightBookedScreen({ pnr, eTicketUrl }) {
    let text = `Your flight booking is confirmed. Reference: *${pnr}*.\n\n` +
      `Check-in will be requested when the airline opens it. I’ll send your boarding pass only after the airline confirms check-in.`;
    if (eTicketUrl) text += `\n\n📄 *Airline ticket:* ${eTicketUrl}`;
    return { type: 'FLIGHT_BOOKED_SCREEN', text };
  }
  /**
   * FLIGHT PAYMENT TIMEOUT / EXPIRED SCREEN
   */
  renderFlightHoldExpiredScreen() {
    return {
      type: 'FLIGHT_HOLD_EXPIRED_SCREEN',
      text: `We haven't received your payment, so the seat is no longer being held. Try again or choose the free option.`,
      buttons: [
        { type: 'reply', reply: { id: 'search_flights_retry', title: '🔄 Search Flights Again' } }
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
      text: `The airline couldn't complete the booking. Your R${feeRands} booking-help fee has been refunded. Try another flight.`,
      buttons: [
        { type: 'reply', reply: { id: 'search_flights_retry', title: '✈️ Try Another Flight' } }
      ]
    };
  }

  /**
   * PROACTIVE INTELLIGENT SOURCING CLARIFICATION SCREEN
   */
  renderProactiveClarificationScreen({ query, productCategory = 'Product' }) {
    return {
      type: 'PROACTIVE_CLARIFICATION_SCREEN',
      text: `🔍 *A quick question about what you're looking for*\n` +
        `───────────────\n\n` +
        `Looking for *${query}*!\n\n` +
        `To find the exact item without adding a charge to the shop's price, please tell me:\n` +
        `• *Preferred Store:* (e.g. Takealot, Makro, HiFi Corp, Dischem)\n` +
        `• *Condition:* New or Pre-owned?\n` +
        `• *Budget:* (e.g. Under R1,500)\n\n` +
        `Or tap a quick option below:`,
      buttons: [
        { type: 'reply', reply: { id: 'clarify_new_budget', title: '🎧 New under R1,500' } },
        { type: 'reply', reply: { id: 'clarify_premium_new', title: '🎧 Premium Brand' } },
        { type: 'reply', reply: { id: 'clarify_any_deal', title: '🏷️ Best Value Deal' } }
      ]
    };
  }

  renderEmploymentPackScreen({ candidateName, packPriceCents = 0, transactionId, cvPreviewUrl, z83PreviewUrl }) {
    const documents = [
      '• 📄 Professional CV (prepared with your confirmed information)',
      '• ✉️ Job-specific application documents when needed',
      '• 💡 Interview preparation'
    ];
    if (z83PreviewUrl) documents.splice(1, 0, '• 📋 Completed government job application form (Z83), if the job requires it');
    const links = [];
    if (cvPreviewUrl) links.push(`📄 *Your CV:* ${cvPreviewUrl}`);
    if (z83PreviewUrl) links.push(`📋 *Your government job application form (Z83):* ${z83PreviewUrl}`);
    const text = `💼 *Your Employment Preparation*\n` +
      `────────────────────────\n\n` +
      `👤 *Job seeker:* ${candidateName || 'Job seeker'}\n\n` +
      `*Included with your job-seeker service:*\n` +
      documents.join('\n') + '\n\n' +
      (links.length ? links.join('\n') + '\n\n' : '') +
      `We find suitable jobs and prepare applications with you. We submit an application only after you approve that specific job. No employer receives your profile just because you joined mrAI.\n\n` +
      `*Job-seeker service: FREE (R0.00).*\n` +
      `You stay in control of every application.`;

    return {
      type: 'EMPLOYMENT_PACK_SCREEN',
      text,
      buttons: transactionId ? [
        { type: 'reply', reply: { id: `tap_approve_${transactionId}`, title: '📄 Continue' } },
        { type: 'reply', reply: { id: `tap_cancel_${transactionId}`, title: '❌ Cancel' } }
      ] : []
    };
  }

  /**
   * Candidate-facing vacancy match summary. Never exposes or unlocks candidates
   * for an employer; Phase 1 matching is candidate-to-vacancy only.
   */
  renderJobsMatchScreen({ jobTitle, location, quantity, salaryCents }) {
    const count = Number.isFinite(Number(quantity)) ? Math.max(0, Number(quantity)) : 0;
    const salary = Number(salaryCents) > 0
      ? `\n💵 *Advertised salary:* ${centsToRandsFormatted(Number(salaryCents))}/month\n`
      : '';
    return {
      type: 'JOBS_MATCH_SCREEN',
      text: `💼 *Jobs that may suit you*\n` +
        `────────────────────\n\n` +
        `🎯 *Your target role:* ${jobTitle || 'As discussed'}\n` +
        `📍 *Location:* ${location || 'Your preferred area'}\n` +
        `🔎 *Matching jobs:* ${count}${salary}\n` +
        `\nYou choose which job interests you. mrAI will not submit an application until you approve that specific job.`,
      buttons: []
    };
  }

  /**
   * PROPERTY / RENTALS MATCH SCREEN
   */
  renderPropertyMatchScreen({ title, location, rentCents, bedrooms, availableFrom, agentName, photoUrl }) {
    let text = `🏡 *Property Rental Match*\n` +
      `───────────────\n\n` +
      `🏠 *Property:* ${title}\n` +
      `📍 *Location:* ${location}\n` +
      `🛏️ *Bedrooms:* ${bedrooms}\n` +
      `💵 *Rent:* ${centsToRandsFormatted(rentCents)}/month\n` +
      `📅 *Available:* ${availableFrom}\n` +
      `🏢 *Agent:* ${agentName}\n`;

    if (photoUrl) {
      text += `🖼️ *Photo Preview:* ${photoUrl}\n`;
    }

    text += `\n───────────────\n` +
      `Tap below to ask for a viewing or pay the deposit into a protected holding account.`;

    return {
      type: 'PROPERTY_MATCH_SCREEN',
      text,
      buttons: [
        { type: 'reply', reply: { id: 'connect_prop_agent', title: '🤝 Connect Agent' } }
      ]
    };
  }

  /**
   * TRAVEL & HOTEL BUNDLE MATCH SCREEN WITH FULL VISUAL HOTEL PREVIEWS
   */
  renderTravelBundleScreen({ title, components = [], totalBundleCents, hotelImageUrl, hotelRating = '⭐⭐⭐⭐⭐', hotelAddress = 'Cape Town Beachfront' }) {
    let text = `🌴 *Travel & Hotel Package*\n` +
      `───────────────\n\n` +
      `🏨 *Hotel:* ${title}\n` +
      `⭐ *Rating:* ${hotelRating}\n` +
      `📍 *Location:* ${hotelAddress}\n`;

    if (hotelImageUrl) {
      text += `🖼️ *Photo Preview:* ${hotelImageUrl}\n`;
    }

    text += `\n*Package Inclusions:*\n`;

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
        { type: 'reply', reply: { id: 'book_travel_bundle', title: `💳 Book Bundle (${centsToRandsFormatted(totalBundleCents)})` } }
      ]
    };
  }

  /**
   * APPLE-LEVEL 1-TAP INSTANT CHECKOUT SCREEN WITH LOCATION & ITEM SWAPPER
   */
  renderOneTapCheckoutScreen({ storeName, itemName, totalCustomerPaysCents, deliveryAddress, transactionId, etaMinutes, lang = 'en' }) {
    const header = translate('checkout_title', lang);
    const payTitle = translate('pay_now', lang, { total: centsToRandsFormatted(totalCustomerPaysCents) });
    const eta = Number.isFinite(etaMinutes) && etaMinutes > 0
      ? `\n⏱️ Arrives in about ${Math.round(etaMinutes)} minutes\n`
      : '';

    // Keep supplier, courier and platform allocations private. The customer sees
    // one all-inclusive price and the delivery destination only.
    const text = `${header}\n` +
      `───────────────\n\n` +
      `🍔 *${storeName}*\n` +
      `${itemName ? `🛍️ ${itemName}\n` : ''}` +
      `📍 *Deliver to:* ${deliveryAddress || 'Saved delivery location'}\n` +
      `${eta}\n` +
      `💳 *Total: ${centsToRandsFormatted(totalCustomerPaysCents)}*`;

    return {
      type: 'ONE_TAP_CHECKOUT_SCREEN',
      text,
      buttons: [
        { type: 'reply', reply: { id: `tap_approve_${transactionId}`, title: payTitle } },
        { type: 'reply', reply: { id: 'swap_item', title: '🔄 Change order' } },
        { type: 'reply', reply: { id: 'change_location', title: '📍 Change address' } }
      ]
    };
  }

  /**
   * Item Swapper Menu Screen
   */
  renderItemSwapperScreen({ storeName, items = [] }) {
    let text = `🛍️ *${storeName}*\n` +
      `*CHANGE YOUR ITEM*\n\n`;

    const itemButtons = [];

    items.forEach((item, idx) => {
      text += `${idx + 1}️⃣ *${item.name}*\n` +
        `   💵 *In-Store Price:* ${centsToRandsFormatted(item.priceCents)}\n`;

      if (item.image) {
        text += `   🖼️ *Preview:* ${item.image}\n`;
      }

      text += `\n`;

      itemButtons.push({
        type: 'reply',
        reply: { id: `add_${item.id}`, title: `🔄 Select ${item.name.substring(0, 15)}`, fullTitle: `🔄 Select ${item.name}` }
      });
    });

    text += `\n✨ Select a replacement below.`;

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
      text: `📍 *Your location has been saved*\n` +
        `───────────────\n\n` +
        `Latitude: *${lat.toFixed(4)}*\n` +
        `Longitude: *${lng.toFixed(4)}*\n` +
        `Address: *${addressName || 'Saved GPS Pin'}*\n\n` +
        `✅ Your courier will deliver directly to this exact GPS location!`
    };
  }

  /**
   * SCREEN 1: DISCOVER STORES & MERCHANTS
   */
  renderDiscoverScreen({ stores = [] }) {
    let text = `✨ *mrAI STOREFRONT*\n` +
      `Discover places to shop\n\n` +
      `📍 *NEARBY STORES*\n\n`;

    const storeButtons = [];

    stores.forEach((store, idx) => {
      text += `${idx + 1}️⃣ *${store.name}* • ${store.category}\n`;
      if (store.image) text += `🖼️ *Preview:* ${store.image}\n`;
      text += `\n`;

      storeButtons.push({
        type: 'reply',
        reply: { id: `store_${store.id}`, title: `🏬 ${store.name}` }
      });
    });

    text += `───────────────\n` +
      `✨ Choose a store to explore its available products.`;

    return {
      type: 'DISCOVER_SCREEN',
      text,
      buttons: storeButtons
    };
  }

  /**
   * SCREEN 2: ELITE STOREFRONT / PRODUCT CATALOG
   */
  renderProductScreen({ storeName, items = [] }) {
    let text = `🛍️ *${storeName}*\n` +
      `*STORE COLLECTION*  ·  Choose your items\n\n`;

    const itemButtons = [];

    items.forEach((item, idx) => {
      text += `${idx + 1}️⃣ *${item.name}*\n` +
        `   💵 *In-Store Price:* ${centsToRandsFormatted(item.priceCents)}\n`;

      if (item.image) {
        text += `   🖼️ *Preview:* ${item.image}\n`;
      }

      text += `\n`;

      itemButtons.push({
        type: 'reply',
        reply: { id: `add_${item.id}`, title: `➕ Add ${item.name.substring(0, 15)}`, fullTitle: `➕ Add ${item.name}` }
      });
    });

    text += `\n✨ *Choose an item below to add it to your cart.*`;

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
    let text = `🛒 *YOUR CART*\n` +
      `Review your selection\n\n`;

    items.forEach((item) => {
      text += `• *${item.name}* — ${centsToRandsFormatted(item.priceCents)}\n`;
    });

    text += `\n━━━━━━━━━━━━━━\n` +
      `*ITEMS TOTAL*  ${centsToRandsFormatted(goodsSubtotalCents)}\n\n` +
      `Ready for delivery?`;

    return {
      type: 'CART_SCREEN',
      text,
      buttons: [
        { type: 'reply', reply: { id: 'proceed_delivery', title: '🚚 See delivery price' } }
      ]
    };
  }

  /**
   * SCREEN 4: COURIER DELIVERY SELECTION
   */
  renderDeliveryScreen({ vehicleClass, customerDeliveryPriceCents, etaMinutes }) {
    const vehicleIcon = vehicleClass === 'BIKE' ? '🏍️' : '🚛';
    if (!Number.isSafeInteger(customerDeliveryPriceCents) || customerDeliveryPriceCents <= 0) {
      throw new TypeError('A verified customer delivery price is required.');
    }

    const text = `🚚 *DELIVERY OPTION*\n` +
      `Your order, on its way\n\n` +
      `${vehicleIcon} *Vehicle:* ${vehicleClass}\n` +
      `💳 *Delivery:* ${centsToRandsFormatted(customerDeliveryPriceCents)}\n` +
      `⏱️ *Estimated arrival:* about ${etaMinutes} minutes\n\n` +
      `\n✨ Confirm this delivery option to continue.`;

    return {
      type: 'DELIVERY_SCREEN',
      text,
      buttons: [
        { type: 'reply', reply: { id: 'confirm_transport', title: '✅ Accept delivery' } }
      ]
    };
  }

  /**
   * SCREEN 5 & 6: CONFIRM & PAY
   */
  renderConfirmScreen({ transactionId, totalCustomerPaysCents, isP2P = false, sellerBadge = 'Verified seller' }) {
    let text = `🧾 *ORDER REVIEW*\n` +
      `Please check before continuing\n\n` +
      `💳 *Total Payable:* *${centsToRandsFormatted(totalCustomerPaysCents)}*\n\n`;

    if (isP2P) {
      text += `👤 *Seller:* ${sellerBadge}\n` +
        `🛡️ *Payment protection:* Your money is held safely until the agreed checks are complete.\n` +
        `🔍 Check the item in person before sharing the 6-digit payment release code.\n\n` +
        `⚠️ Both the buyer and seller must approve before payment can go ahead.`;
    } else {
      text += `🔒 Your payment will be handled safely by our payment service.`;
    }

    return {
      type: 'CONFIRM_SCREEN',
      text,
      buttons: [
        { type: 'reply', reply: { id: `tap_approve_${transactionId}`, title: '👍 Approve and pay' } },
        { type: 'reply', reply: { id: `tap_cancel_${transactionId}`, title: '❌ CANCEL' } }
      ]
    };
  }

  /**
   * SCREEN 7: LIVE ORDER TRACKING
   */
  renderLiveOrderScreen({ orderId, status, courierName, driverName = 'Sipho', etaMinutes = 3 }) {
    const text = `📦 *YOUR DELIVERY*\n` +
      `Live order progress\n\n` +
      `🆔 *Ref:* ${orderId}\n` +
      `🚦 *Status:* *${friendlyOrderStatus(status)}*\n` +
      `🛵 *Driver:* *${driverName}* (${courierName})\n` +
      `⏱️ *Estimated arrival:* *${etaMinutes} minutes*\n\n` +
      `\n✨ We'll keep you updated as your order progresses.`;

    return {
      type: 'LIVE_ORDER_SCREEN',
      text,
      buttons: [
        { type: 'reply', reply: { id: `dispute_${orderId}`, title: '⚠️ Report Issue' } }
      ]
    };
  }

  /**
   * SCREEN 8: DELIVERED & RATING
   */
  renderDeliveredScreen({ orderId, deliveryPhotoUrl }) {
    let text = `🎉 *Order Delivered!*\n` +
      `───────────────\n\n` +
      `Order *${orderId}* delivered successfully.\n\n`;

    if (deliveryPhotoUrl) {
      text += `📷 *Delivery photo:* ${deliveryPhotoUrl}\n\n`;
    }

    text += `How was your experience today?`;

    return {
      type: 'DELIVERED_SCREEN',
      text,
      buttons: [
        { type: 'reply', reply: { id: 'rate_5', title: '⭐⭐⭐⭐⭐ Excellent' } },
        { type: 'reply', reply: { id: 'rate_3', title: '⭐⭐⭐ Good' } }
      ]
    };
  }

  /**
   * MULTI-VERTICAL DISPUTE OPTIONS SCREEN
   */
  renderDisputeOptionsScreen({ disputeId, vertical, issueTitle }) {
    return {
      type: 'DISPUTE_OPTIONS_SCREEN',
      text: `🤝 *Help with a problem*\n` +
        `───────────────\n\n` +
        `🆔 *Ref:* ${disputeId}\n` +
        `🏷️ *Category:* ${vertical}\n` +
        `⚠️ *Issue:* ${issueTitle}\n\n` +
        `🔒 Payment to supplier has been *PAUSED* for your protection.\n\n` +
        `Select how you would like to resolve this:`,
      buttons: [
        { type: 'reply', reply: { id: `autoresolve_${disputeId}`, title: '⚡ Try to resolve now' } },
        { type: 'reply', reply: { id: `refund_${disputeId}`, title: '💵 100% Full Refund' } }
      ]
    };
  }

  /**
   * MULTI-VERTICAL DISPUTE RESOLUTION SCREEN
   */
  renderDisputeResolutionScreen({ disputeId, resolutionMessage }) {
    return {
      type: 'DISPUTE_RESOLUTION_SCREEN',
      text: `🌸 *Problem resolved*\n` +
        `───────────────\n\n` +
        `🆔 *Ref:* ${disputeId}\n\n` +
        `${resolutionMessage}\n\n` +
        `───────────────\n` +
        `Is there anything else I can help you with today?`
    };
  }
}
