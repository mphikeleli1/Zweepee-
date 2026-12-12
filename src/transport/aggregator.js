async function readCourierJsonLimited(response, maxBytes = 64 * 1024) {
  const declared = Number(response?.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('COURIER_RESPONSE_TOO_LARGE');
  // Never fall back to response.text(): it buffers the entire body before
  // the size check and defeats the response memory bound. Cloudflare fetch
  // responses provide a readable stream; unsupported response bodies fail closed.
  if (!response?.body?.getReader) throw new Error('COURIER_RESPONSE_STREAM_UNAVAILABLE');
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('COURIER_RESPONSE_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('COURIER_RESPONSE_INVALID');
  return parsed;
}

export const VEHICLE_CLASSES = {
  BIKE: { code: 'BIKE', maxWeightKg: 10, name: 'Motorcycle' },
  BAKKIE_1TON: { code: 'BAKKIE_1TON', maxWeightKg: 1000, name: 'Bakkie / 1-Ton Truck' },
  TRUCK_2TON: { code: 'TRUCK_2TON', maxWeightKg: 2000, name: '2-Ton Closed Truck' },
  TRUCK_4TON: { code: 'TRUCK_4TON', maxWeightKg: 4000, name: '4-Ton Heavy Truck' },
  TRUCK_8TON: { code: 'TRUCK_8TON', maxWeightKg: 8000, name: '8-Ton Freight Truck' }
};

export function classifyLoadVehicle({ items = [], totalWeightKg = 1 }) {
  const hasHeavy = totalWeightKg > 10 || items.some(i => ['Furniture', 'Appliances', 'Hardware', 'Heavy Groceries'].includes(i.category));

  if (totalWeightKg > 4000) {
    return 'TRUCK_8TON';
  } else if (totalWeightKg > 2000) {
    return 'TRUCK_4TON';
  } else if (totalWeightKg > 1000) {
    return 'TRUCK_2TON';
  } else if (hasHeavy) {
    return 'BAKKIE_1TON';
  }

  // Light loads (<=10kg) including flowers, 6-pack beer, food, airtime vouchers are easily handled by BIKE top-box/top-bag
  return 'BIKE';
}

export class TransportAggregator {
  constructor(options = {}) {
    const { providers = (Array.isArray(options) ? options : []), env = {}, fetchImpl = globalThis.fetch } = options || {};
    this.env = env;
    this.fetchImpl = fetchImpl;
    // Provider names and sample rates are not live integrations. No synthetic
    // courier catalogue or rate card is loaded into production.
    this.providers = providers;
  }

  /**
   * Live quote contract:
   * POST COURIER_QUOTES_URL with a bearer token. The configured trusted
   * adapter returns { status: true, quotes: [{ providerId, providerName,
   * quoteId, amountCents, etaMinutes, expiresAt }] }. Only unexpired,
   * identified quotes from this authenticated endpoint are considered live.
   */
  async getLiveQuotes({ pickupLocation, dropoffLocation, items, totalWeightKg, requiredVehicleClass }) {
    const endpoint = String(this.env?.COURIER_QUOTES_URL || '').trim();
    const token = String(this.env?.COURIER_QUOTES_TOKEN || '').trim();
    if (!endpoint || !token) return null;

    let url;
    try { url = new URL(endpoint); } catch { return { requiredVehicleClass, cheapestQuote: null, allQuotes: [], errorCode: 'COURIER_CONFIG_INVALID' }; }
    if (url.protocol !== 'https:' || url.username || url.password) {
      return { requiredVehicleClass, cheapestQuote: null, allQuotes: [], errorCode: 'COURIER_CONFIG_INVALID' };
    }
    if (typeof this.fetchImpl !== 'function' || !pickupLocation || !dropoffLocation) {
      return { requiredVehicleClass, cheapestQuote: null, allQuotes: [], errorCode: 'COURIER_ROUTE_REQUIRED' };
    }
    const expectedProviderId = String(this.env?.COURIER_EXPECTED_PROVIDER_ID || '').trim();
    if (!expectedProviderId || expectedProviderId.length > 100) {
      return { requiredVehicleClass, cheapestQuote: null, allQuotes: [], errorCode: 'COURIER_PROVIDER_ID_NOT_CONFIGURED' };
    }

    try {
      const response = await this.fetchImpl(url.toString(), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pickupLocation, dropoffLocation, items, totalWeightKg, requiredVehicleClass,
          currency: 'ZAR'
        })
      });
      if (!response.ok) return { requiredVehicleClass, cheapestQuote: null, allQuotes: [], errorCode: 'COURIER_PROVIDER_UNAVAILABLE' };
      const payload = await readCourierJsonLimited(response);
      if (payload?.status !== true || !Array.isArray(payload.quotes)) {
        return { requiredVehicleClass, cheapestQuote: null, allQuotes: [], errorCode: 'COURIER_RESPONSE_INVALID' };
      }
      const now = Date.now();
      const quotes = payload.quotes.filter(q => {
        const expiry = Date.parse(q?.expiresAt);
        return typeof q?.providerId === 'string' && q.providerId.trim() &&
          typeof q?.providerName === 'string' && q.providerName.trim() &&
          typeof q?.quoteId === 'string' && q.quoteId.trim() &&
          Number.isSafeInteger(q?.amountCents) && q.amountCents > 0 &&
          Number.isSafeInteger(q?.etaMinutes) && q.etaMinutes > 0 &&
          Number.isFinite(expiry) && expiry > now && expiry <= now + 2 * 60 * 60 * 1000;
      }).map(q => ({
        providerId: q.providerId,
        providerName: q.providerName,
        providerQuoteId: q.quoteId,
        vehicleClass: requiredVehicleClass,
        rawQuoteCents: q.amountCents,
        distanceKm: null,
        etaMinutes: q.etaMinutes,
        expiresAt: q.expiresAt,
        isLive: true,
        quoteSource: 'AUTHENTICATED_COURIER_ADAPTER'
      }));
      // mrAI launches with one contracted courier partner. A trusted adapter
      // must not silently introduce a second courier into checkout or payout
      // routing; multiple service/vehicle quotes from the same partner remain
      // valid. Reject mixed-provider payloads rather than selecting one.
      const providerIds = new Set(quotes.map(quote => quote.providerId));
      if (providerIds.size > 1) {
        return {
          requiredVehicleClass, cheapestQuote: null, allQuotes: [],
          errorCode: 'MULTIPLE_COURIER_PROVIDERS_NOT_SUPPORTED'
        };
      }
      if (quotes.length && !providerIds.has(expectedProviderId)) {
        return {
          requiredVehicleClass, cheapestQuote: null, allQuotes: [],
          errorCode: 'UNEXPECTED_COURIER_PROVIDER'
        };
      }
      quotes.sort((a, b) => a.rawQuoteCents - b.rawQuoteCents);
      return { requiredVehicleClass, cheapestQuote: quotes[0] || null, allQuotes: quotes, errorCode: quotes.length ? null : 'NO_VALID_LIVE_QUOTES' };
    } catch {
      return { requiredVehicleClass, cheapestQuote: null, allQuotes: [], errorCode: 'COURIER_PROVIDER_UNAVAILABLE' };
    }
  }

  /**
   * Live booking contract. This is deliberately separate from quoting:
   * a quote is not a reservation. Call only after payment is verified.
   */
  async bookLiveDelivery({ orderId, providerId, providerQuoteId, pickupLocation, dropoffLocation, items, quoteExpiresAt, idempotencyKey }) {
    const endpoint = String(this.env?.COURIER_BOOKINGS_URL || '').trim();
    const token = String(this.env?.COURIER_BOOKINGS_TOKEN || '').trim();
    if (!endpoint || !token) {
      return { success: false, errorCode: 'COURIER_BOOKING_NOT_CONFIGURED' };
    }
    if (!String(orderId || '').trim() || !String(providerId || '').trim() ||
        !String(providerQuoteId || '').trim() || !String(pickupLocation || '').trim() ||
        !String(dropoffLocation || '').trim() || !Array.isArray(items) || items.length === 0) {
      return { success: false, errorCode: 'COURIER_BOOKING_INPUT_INVALID' };
    }
    // The quote must still be live at the adapter boundary, immediately before
    // the provider request. Callers must pass the exact persisted quote expiry.
    if (quoteExpiresAt !== undefined) {
      const expiry = typeof quoteExpiresAt === 'string' ? Date.parse(quoteExpiresAt) : Number(quoteExpiresAt);
      if (!Number.isFinite(expiry) || expiry <= Date.now()) {
        return { success: false, errorCode: 'COURIER_QUOTE_EXPIRED' };
      }
    }
    const expectedProviderId = String(this.env?.COURIER_EXPECTED_PROVIDER_ID || '').trim();
    if (!expectedProviderId || expectedProviderId.length > 100) {
      return { success: false, errorCode: 'COURIER_PROVIDER_ID_NOT_CONFIGURED' };
    }
    if (String(providerId) !== expectedProviderId) {
      return { success: false, errorCode: 'UNEXPECTED_COURIER_PROVIDER' };
    }

    let url;
    try { url = new URL(endpoint); } catch {
      return { success: false, errorCode: 'COURIER_BOOKING_CONFIG_INVALID' };
    }
    if (url.protocol !== 'https:' || url.username || url.password) {
      return { success: false, errorCode: 'COURIER_BOOKING_CONFIG_INVALID' };
    }
    if (typeof this.fetchImpl !== 'function') {
      return { success: false, errorCode: 'COURIER_BOOKING_PROVIDER_UNAVAILABLE' };
    }

    try {
      const response = await this.fetchImpl(url.toString(), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': String(idempotencyKey || orderId)
        },
        body: JSON.stringify({
          orderId: String(orderId),
          providerId: String(providerId),
          quoteId: String(providerQuoteId),
          pickupLocation: String(pickupLocation),
          dropoffLocation: String(dropoffLocation),
          items,
          currency: 'ZAR'
        })
      });
      if (!response.ok) {
        // Retry only under the explicit adapter contract: the provider states
        // that it created no booking and that this exact request is retryable.
        // Status codes alone never prove that a booking was not created.
        let rejection = null;
        try { rejection = await readCourierJsonLimited(response); } catch {}
        if ([409, 429, 503].includes(response.status) &&
            rejection?.bookingCreated === false && rejection?.retryable === true) {
          return { success: false, errorCode: 'COURIER_BOOKING_SAFE_TO_RETRY' };
        }
        // A 4xx response is not, by itself, proof that the provider created
        // no booking. Mark terminal rejection only when the authenticated
        // adapter explicitly confirms no booking was created and no retry is
        // appropriate. Otherwise quarantine it; refund eligibility depends
        // on a proven absence of a courier booking.
        if (response.status >= 400 && response.status < 500 &&
            rejection?.bookingCreated === false && rejection?.retryable === false) {
          return { success: false, errorCode: 'COURIER_BOOKING_REJECTED' };
        }
        return { success: false, errorCode: 'COURIER_BOOKING_OUTCOME_UNCERTAIN' };
      }
      const payload = await readCourierJsonLimited(response);
      const booking = payload?.booking;
      const status = String(booking?.status || '').toUpperCase();
      if (payload?.status !== true ||
          typeof booking?.bookingId !== 'string' || !booking.bookingId.trim() ||
          String(booking?.providerId || '') !== String(providerId) ||
          !['BOOKED', 'CONFIRMED'].includes(status) ||
          !Number.isSafeInteger(booking?.etaMinutes) || booking.etaMinutes <= 0) {
        return { success: false, errorCode: 'COURIER_BOOKING_OUTCOME_UNCERTAIN' };
      }
      let trackingUrl = null;
      if (booking.trackingUrl) {
        try {
          const tracking = new URL(booking.trackingUrl);
          if (tracking.protocol === 'https:') trackingUrl = tracking.toString();
        } catch {}
      }
      return {
        success: true,
        bookingId: booking.bookingId,
        providerId: String(providerId),
        status,
        etaMinutes: booking.etaMinutes,
        trackingUrl,
        bookedAt: booking.bookedAt || null
      };
    } catch {
      return { success: false, errorCode: 'COURIER_BOOKING_OUTCOME_UNCERTAIN' };
    }
  }

  /**
   * Return only authenticated, unexpired quotes from a configured courier
   * endpoint. No local fleet, sample rate card, or synthetic failover quote
   * may be presented as a bookable delivery option.
   */
  async getQuotes({ pickupLocation, dropoffLocation, items = [], totalWeightKg = 1 }) {
    const requiredVehicleClass = classifyLoadVehicle({ items, totalWeightKg });
    const liveResult = await this.getLiveQuotes({
      pickupLocation, dropoffLocation, items, totalWeightKg, requiredVehicleClass
    });
    if (liveResult) return liveResult;
    return {
      requiredVehicleClass,
      cheapestQuote: null,
      allQuotes: [],
      errorCode: 'COURIER_QUOTES_NOT_CONFIGURED'
    };
  }
}
