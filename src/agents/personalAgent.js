import { BusinessAgent } from './businessAgent.js';
import { encodeLegacyState, decodeLegacyState } from '../privacy/legacyStateCrypto.js';

export class UserPassportDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (['/inbound-lock/acquire', '/inbound-lock/renew', '/inbound-lock/verify', '/inbound-lock/release'].includes(url.pathname)) {
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
      let body;
      try { body = await request.json(); } catch { return new Response('Invalid JSON body', { status: 400 }); }
      const token = typeof body?.token === 'string' ? body.token : '';
      if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response('Invalid lock token', { status: 400 });
      const lockKey = 'whatsapp-inbound-lock';
      const fenceKey = 'whatsapp-inbound-lock-fence';
      const leaseMs = 90 * 1000;
      const now = Date.now();
      try {
        const outcome = await this.state.storage.transaction(async (txn) => {
          const current = await txn.get(lockKey);
          if (url.pathname.endsWith('/acquire')) {
            if (current && Number(current.expiresAt) > now) return { status: 'BUSY' };
            const lastFence = Math.max(0, Number(await txn.get(fenceKey)) || 0);
            const fence = lastFence + 1;
            await txn.put(fenceKey, fence);
            await txn.put(lockKey, { token, fence, expiresAt: now + leaseMs });
            return { status: 'ACQUIRED', fence };
          }
          if (!current || current.token !== token || Number(current.expiresAt) <= now) return { status: 'NOT_OWNER' };
          if (url.pathname.endsWith('/renew')) {
            await txn.put(lockKey, { ...current, expiresAt: now + leaseMs });
            return { status: 'RENEWED', fence: current.fence };
          }
          if (url.pathname.endsWith('/verify')) return { status: 'VERIFIED', fence: current.fence };
          await txn.delete(lockKey);
          return { status: 'RELEASED', fence: current.fence };
        });
        if (outcome.status === 'BUSY') return new Response('Sender session is busy', { status: 409 });
        if (outcome.status === 'NOT_OWNER') return new Response('Lock token does not own this lease', { status: 409 });
        return new Response(JSON.stringify({ success: true, ...outcome }), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      } catch (error) {
        console.error('[whatsapp-inbound-lock] storage transaction failed:', error?.message || 'unknown');
        return new Response('Lock storage unavailable', { status: 503 });
      }
    }
    if (url.pathname === '/passport') {
      if (!['GET', 'POST'].includes(request.method)) return new Response('Method Not Allowed', { status: 405 });
      const passportActorId = typeof this.state?.id?.toString === 'function'
        ? this.state.id.toString()
        : null;
      if (!passportActorId) return new Response('Passport identity unavailable', { status: 503 });
      const encryptionRequired = this.env?.LEGACY_STATE_ENCRYPTION_REQUIRED === true ||
        this.env?.LEGACY_STATE_ENCRYPTION_REQUIRED === 'true';
      let storedPassport = await this.state.storage.get('passport');
      let passport = {};
      let legacyPassport = false;
      if (storedPassport !== undefined && storedPassport !== null) {
        try {
          if (typeof storedPassport === 'string') {
            const decodedPassport = await decodeLegacyState(storedPassport, {
              secret: this.env?.LEGACY_STATE_ENCRYPTION_KEY,
              purpose: 'personal-agent-passport-do',
              actorId: passportActorId,
              recordId: 'passport',
              required: encryptionRequired
            });
            passport = decodedPassport.value;
            legacyPassport = decodedPassport.legacy === true;
          } else if (encryptionRequired) {
            return new Response('Legacy passport migration required', { status: 503 });
          } else if (storedPassport && typeof storedPassport === 'object' && !Array.isArray(storedPassport)) {
            passport = storedPassport;
            legacyPassport = true;
          } else {
            return new Response('Passport storage invalid', { status: 503 });
          }
          // Migrate the one passport being accessed; never bulk-rewrite live DO storage.
          if (legacyPassport && this.env?.LEGACY_STATE_ENCRYPTION_KEY) {
            const migrated = await encodeLegacyState(passport, {
              secret: this.env.LEGACY_STATE_ENCRYPTION_KEY,
              purpose: 'personal-agent-passport-do',
              actorId: passportActorId,
              recordId: 'passport',
              required: encryptionRequired
            });
            await this.state.storage.put('passport', migrated);
          }
        } catch {
          return new Response('Passport storage unavailable', { status: 503 });
        }
      }
      if (request.method === 'POST') {
        if (!request.body) return new Response('Invalid JSON body', { status: 400 });
        const declared = request.headers.get('content-length');
        if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > 16 * 1024)) {
          return new Response('Request body too large or invalid', { status: Number(declared) > 16 * 1024 ? 413 : 400 });
        }
        const reader = request.body.getReader();
        const chunks = [];
        let total = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > 16 * 1024) {
              await reader.cancel();
              return new Response('Request body too large', { status: 413 });
            }
            chunks.push(value);
          }
          const bytes = new Uint8Array(total);
          let offset = 0;
          for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
          const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
          if (!body || typeof body !== 'object' || Array.isArray(body)) return new Response('Invalid JSON body', { status: 400 });
          passport = { ...passport, ...body, updatedAt: Date.now() };
          const serialized = await encodeLegacyState(passport, {
            secret: this.env?.LEGACY_STATE_ENCRYPTION_KEY,
            purpose: 'personal-agent-passport-do',
            actorId: passportActorId,
            recordId: 'passport',
            required: encryptionRequired
          });
          await this.state.storage.put('passport', serialized);
        } catch {
          return new Response('Invalid JSON body', { status: 400 });
        }
      }
      return new Response(JSON.stringify(passport), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }
    return new Response('Not Found', { status: 404 });
  }
}

export class PersonalAgent {
  constructor({ id, userId, phoneNumber, name, location = null, memory = {} }) {
    this.id = id || `pa_${phoneNumber.replace(/[^0-9]/g, '')}`;
    this.userId = userId || `usr_${phoneNumber.replace(/[^0-9]/g, '')}`;
    this.phoneNumber = phoneNumber;
    this.name = name || 'User';
    this.location = location || { lat: -26.2041, lng: 28.0473, address: 'Johannesburg' };
    this.businessAgents = new Map(); // Personal Agent owns/controls multiple Business Agents
    this.memory = {
      addresses: memory.addresses || [],
      gpsLocations: memory.gpsLocations || [],
      favoriteStores: memory.favoriteStores || [],
      orderHistory: memory.orderHistory || [],
      preferences: memory.preferences || {},
      trustedCounterparties: memory.trustedCounterparties || []
    };
  }

  /**
   * Section 3: ONE PERSON = ONE PERSONAL AGENT
   * Single Personal Agent owns and controls multiple Business Agents
   * Example: John -> Personal Agent -> Taxi BA, Restaurant BA, Hardware BA
   */
  createOrLinkBusinessAgent(config = {}) {
    const ba = new BusinessAgent({
      ownerUserId: this.userId,
      ...config
    });
    this.businessAgents.set(ba.id, ba);
    return ba;
  }

  getOwnedBusinessAgents() {
    return Array.from(this.businessAgents.values());
  }

  setGpsLocation(lat, lng, addressName = '') {
    this.location = {
      lat,
      lng,
      address: addressName || `${lat.toFixed(4)}, ${lng.toFixed(4)}`
    };
    this.memory.gpsLocations.push(this.location);
    if (addressName && !this.memory.addresses.includes(addressName)) {
      this.memory.addresses.push(addressName);
    }
  }

  getGreeting() {
    const hasHistory = this.memory.orderHistory && this.memory.orderHistory.length > 0;
    if (hasHistory) {
      const lastOrder = this.memory.orderHistory[this.memory.orderHistory.length - 1];
      return {
        isReturning: true,
        message: `Welcome back ${this.name} 👋 Same order as last time (${lastOrder.summary})?`,
        lastOrder
      };
    }
    return {
      isReturning: false,
      message: `Hello ${this.name}! What would you like to order or send today?`
    };
  }

  learnFromTransaction(transaction) {
    if (!transaction) return;

    const record = {
      id: transaction.id,
      summary: transaction.summary || transaction.intentMode,
      store: transaction.storeName,
      items: transaction.items || [],
      totalCents: transaction.totalAmountCents,
      timestamp: Date.now()
    };

    this.memory.orderHistory.push(record);

    if (transaction.deliveryAddress && !this.memory.addresses.includes(transaction.deliveryAddress)) {
      this.memory.addresses.push(transaction.deliveryAddress);
    }

    if (transaction.storeName && !this.memory.favoriteStores.includes(transaction.storeName)) {
      this.memory.favoriteStores.push(transaction.storeName);
    }
  }

  toJSON() {
    return {
      id: this.id,
      userId: this.userId,
      phoneNumber: this.phoneNumber,
      name: this.name,
      location: this.location,
      businessAgentsCount: this.businessAgents.size,
      memory: this.memory
    };
  }
}
