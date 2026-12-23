import { BusinessAgent } from './businessAgent.js';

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
    // Employment KV ownership is fenced by this same per-sender Durable Object.
    // A pending reservation never expires automatically: recovery must explicitly
    // reconcile it, otherwise both legacy and Core writers remain blocked.
    if (url.pathname.startsWith('/employment-owner/')) {
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
      let body;
      try { body = await request.json(); } catch { return new Response('Invalid JSON body', { status: 400 }); }
      const token = typeof body?.lockToken === 'string' ? body.lockToken : '';
      const fence = Number(body?.lockFence);
      const actorId = typeof body?.actorId === 'string' ? body.actorId.trim() : '';
      const sourceHash = typeof body?.sourceHash === 'string' ? body.sourceHash : '';
      const reservationId = typeof body?.reservationId === 'string' ? body.reservationId : '';
      if (!/^[0-9a-f-]{36}$/i.test(token) || !Number.isSafeInteger(fence) || fence < 1) {
        return new Response('Valid sender lock proof required', { status: 400 });
      }
      const action = url.pathname.slice('/employment-owner/'.length);
      if (!['status', 'reserve', 'commit', 'abort', 'activate-core'].includes(action)) return new Response('Not Found', { status: 404 });
      if (action !== 'status' && (!actorId || actorId.length > 160 ||
          !/^[a-f0-9]{64}$/i.test(sourceHash) || !/^[0-9a-f-]{36}$/i.test(reservationId))) {
        return new Response('Invalid employment ownership proof', { status: 400 });
      }
      try {
        const outcome = await this.state.storage.transaction(async (txn) => {
          const lock = await txn.get('whatsapp-inbound-lock');
          if (!lock || lock.token !== token || lock.fence !== fence || Number(lock.expiresAt) <= Date.now()) {
            return { error: 'SENDER_LOCK_NOT_OWNER' };
          }
          const key = 'employment-onboarding-owner';
          const current = await txn.get(key) || { owner: 'LEGACY', version: 0 };
          if (action === 'status') return { ok: true, ...current };
          if (action === 'activate-core') {
            if (current.owner === 'CORE' && current.actorId === actorId &&
                current.sourceHash === sourceHash && current.reservationId === reservationId &&
                current.activation === 'CLEAN_EMPLOYMENT_STATE') {
              return { ok:true, ...current, replay:true };
            }
            if (current.owner !== 'LEGACY') return { error:'EMPLOYMENT_OWNER_NOT_LEGACY' };
            const activated = {
              owner:'CORE', actorId, sourceHash, reservationId,
              activation:'CLEAN_EMPLOYMENT_STATE',
              version:Number(current.version || 0) + 1, activatedAt:Date.now()
            };
            await txn.put(key, activated);
            return { ok:true, ...activated };
          }
          if (action === 'reserve') {
            if (current.owner === 'CORE') return { error: 'EMPLOYMENT_ALREADY_CORE_OWNED' };
            if (current.owner === 'TRANSFER_PENDING') {
              if (current.reservationId !== reservationId || current.actorId !== actorId ||
                  current.sourceHash !== sourceHash) return { error: 'EMPLOYMENT_TRANSFER_RECOVERY_REQUIRED' };
              return { ok: true, ...current, replay: true };
            }
            const pending = {
              owner: 'TRANSFER_PENDING', actorId, sourceHash, reservationId,
              reservedFence: fence, version: Number(current.version || 0) + 1,
              reservedAt: Date.now()
            };
            await txn.put(key, pending);
            return { ok: true, ...pending };
          }
          if (current.owner !== 'TRANSFER_PENDING' || current.reservationId !== reservationId ||
              current.actorId !== actorId || current.sourceHash !== sourceHash) {
            return { error: 'EMPLOYMENT_TRANSFER_RESERVATION_MISMATCH' };
          }
          if (action === 'commit') {
            if (current.owner === 'CORE' && current.actorId === actorId &&
                current.sourceHash === sourceHash && current.reservationId === reservationId) {
              return { ok: true, ...current, replay: true };
            }
            if (current.owner !== 'TRANSFER_PENDING') {
              return { error: 'EMPLOYMENT_TRANSFER_RESERVATION_MISMATCH' };
            }
            const committed = {
              owner: 'CORE', actorId, sourceHash, reservationId,
              version: Number(current.version || 0) + 1, committedAt: Date.now()
            };
            await txn.put(key, committed);
            return { ok: true, ...committed };
          }
          const restored = { owner: 'LEGACY', version: Number(current.version || 0) + 1, abortedAt: Date.now() };
          await txn.put(key, restored);
          return { ok: true, ...restored };
        });
        const status = outcome.error ? (outcome.error === 'SENDER_LOCK_NOT_OWNER' ? 409 : 409) : 200;
        return new Response(JSON.stringify(outcome), {
          status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      } catch (error) {
        console.error('[employment-owner] Durable Object transaction failed:', error?.message || 'unknown');
        return new Response('Employment ownership store unavailable', { status: 503 });
      }
    }
    if (url.pathname === '/passport') {
      if (!['GET', 'POST'].includes(request.method)) return new Response('Method Not Allowed', { status: 405 });
      let passport = await this.state.storage.get('passport');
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
          passport = { ...(passport || {}), ...body, updatedAt: Date.now() };
          await this.state.storage.put('passport', passport);
        } catch {
          return new Response('Invalid JSON body', { status: 400 });
        }
      }
      return new Response(JSON.stringify(passport || {}), {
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
