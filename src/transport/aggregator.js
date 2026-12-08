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
    this.providers = providers.length > 0 ? providers : [
      { id: 'picup', name: 'PicUp', supportedVehicles: ['BIKE', 'BAKKIE_1TON', 'TRUCK_2TON', 'TRUCK_4TON', 'TRUCK_8TON'], baseRateCents: 4000, perKmCents: 1000 },
      { id: 'wumdrop', name: 'WumDrop On-Demand', supportedVehicles: ['BIKE', 'BAKKIE_1TON'], baseRateCents: 3000, perKmCents: 700 }, // R7/km
      { id: 'pargo', name: 'Pargo Smart Pickup', supportedVehicles: ['BIKE'], baseRateCents: 2500, perKmCents: 500 }, // 4,000+ pickup points
      { id: 'droppa', name: 'Droppa Bakkies & Trucks', supportedVehicles: ['BAKKIE_1TON', 'TRUCK_2TON', 'TRUCK_4TON'], baseRateCents: 7500, perKmCents: 1400 },
      { id: 'pingo', name: 'Pingo Express', supportedVehicles: ['BIKE', 'BAKKIE_1TON'], baseRateCents: 3500, perKmCents: 900 },
      { id: 'truckin', name: 'TruckIn Heavy', supportedVehicles: ['TRUCK_2TON', 'TRUCK_4TON', 'TRUCK_8TON'], baseRateCents: 15000, perKmCents: 2500 },
      { id: 'muvr', name: 'Muvr Furniture', supportedVehicles: ['BAKKIE_1TON', 'TRUCK_2TON'], baseRateCents: 8000, perKmCents: 1500 }
    ];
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

    try {
      const response = await this.fetchImpl(url.toString(), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pickupLocation, dropoffLocation, items, totalWeightKg, requiredVehicleClass,
          currency: 'ZAR'
        })
      });
      if (!response.ok) return { requiredVehicleClass, cheapestQuote: null, allQuotes: [], errorCode: 'COURIER_PROVIDER_UNAVAILABLE' };
      const payload = await response.json();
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
  async bookLiveDelivery({ orderId, providerId, providerQuoteId, pickupLocation, dropoffLocation, items }) {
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
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': String(orderId)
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
        return { success: false, errorCode: 'COURIER_BOOKING_PROVIDER_UNAVAILABLE' };
      }
      const payload = await response.json();
      const booking = payload?.booking;
      const status = String(booking?.status || '').toUpperCase();
      if (payload?.status !== true ||
          typeof booking?.bookingId !== 'string' || !booking.bookingId.trim() ||
          String(booking?.providerId || '') !== String(providerId) ||
          !['BOOKED', 'CONFIRMED'].includes(status) ||
          !Number.isSafeInteger(booking?.etaMinutes) || booking.etaMinutes <= 0) {
        return { success: false, errorCode: 'COURIER_BOOKING_RESPONSE_INVALID' };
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
      return { success: false, errorCode: 'COURIER_BOOKING_PROVIDER_UNAVAILABLE' };
    }
  }

  /**
   * Section 16 Pipeline: QUERY -> NORMALISE -> FILTER -> SCORE -> SELECT
   * Failover estimates remain explicitly non-live and must never enter checkout.
   */
  async getQuotes({ pickupLocation, dropoffLocation, distanceKm = 5, items = [], totalWeightKg = 1 }) {
    const requiredVehicleClass = classifyLoadVehicle({ items, totalWeightKg });
    const liveResult = await this.getLiveQuotes({ pickupLocation, dropoffLocation, items, totalWeightKg, requiredVehicleClass });
    if (liveResult) return liveResult;

    const quotePromises = this.providers.map(async (provider) => {
      if (!provider.supportedVehicles.includes(requiredVehicleClass)) {
        throw new Error(`Provider ${provider.name} does not support vehicle class ${requiredVehicleClass}`);
      }

      const dist = Math.max(1, distanceKm);
      const rawQuoteCents = provider.baseRateCents + (dist * provider.perKmCents);

      return {
        providerId: provider.id,
        providerName: provider.name,
        vehicleClass: requiredVehicleClass,
        rawQuoteCents,
        distanceKm: dist,
        etaMinutes: 15 + Math.round(dist * 3),
        isLive: false,
        quoteSource: 'SIMULATED_ESTIMATE'
      };
    });

    const results = await Promise.allSettled(quotePromises);

    const validQuotes = [];
    for (const res of results) {
      if (res.status === 'fulfilled') {
        validQuotes.push(res.value);
      }
    }

    // SECTION 16 FAILOVER PIPELINE EXECUTION
    if (validQuotes.length === 0) {
      // 1. RETRY/QUEUE & FAILOVER TO LOCAL NETWORK
      const failoverQuote = {
        providerId: 'local_network_failover',
        providerName: 'myAI Local Transport Network (Failover)',
        vehicleClass: requiredVehicleClass,
        rawQuoteCents: 5000 + (distanceKm * 1000),
        distanceKm,
        etaMinutes: 25,
        isSentinelFailover: true,
        isLive: false,
        quoteSource: 'SIMULATED_ESTIMATE'
      };

      return {
        requiredVehicleClass,
        cheapestQuote: failoverQuote,
        allQuotes: [failoverQuote],
        failoverNotice: 'Sentinel auto-escalation: Primary carriers unavailable, switched to Local Network Failover.'
      };
    }

    // Score & select cheapest suitable provider
    validQuotes.sort((a, b) => a.rawQuoteCents - b.rawQuoteCents);

    return {
      requiredVehicleClass,
      cheapestQuote: validQuotes[0],
      allQuotes: validQuotes
    };
  }
}
