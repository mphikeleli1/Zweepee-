
const VAULT_MEMORY_CATEGORIES = Object.freeze([
  'life_events', 'preferences', 'purchases_and_orders', 'home_and_property',
  'work_and_career', 'business', 'education_and_skills', 'travel',
  'family_and_household', 'documents_and_expiries', 'services_and_accounts',
  'goals_and_opportunities', 'economic_activity'
]);

function jsonNoStore(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

function randomHex(byteLength) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function readBoundedJson(request, maxBytes) {
  if (!request.body) return { ok: false, status: 400 };
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) {
    return { ok: false, status: Number(declared) > maxBytes ? 413 : 400 };
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, status: 400 };
    return { ok: true, value };
  } catch {
    return { ok: false, status: 400 };
  }
}

async function hashVaultPin(pin, saltHex) {
  const salt = new Uint8Array(saltHex.match(/.{2}/g).map((part) => parseInt(part, 16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
    key,
    256
  );
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, '0')).join('');
}


function constantTimeHexEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

import { BusinessAgent } from './businessAgent.js';
import { createPersonalMemoryStore } from '../memory/personalMemoryStore.js';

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

    if (url.pathname === '/vault/status') {
      if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 });
      const security = await this.state.storage.get('vault_security');
      const settings = await this.state.storage.get('vault_settings');
      let setup = await this.state.storage.get('vault_setup');
      if (setup && Number(setup.expiresAt) <= Date.now()) {
        await this.state.storage.delete('vault_setup');
        setup = null;
      }
      return new Response(JSON.stringify({
        setupRequired: !security?.pinHash,
        setupStep: setup?.step || null,
        enabled: settings?.enabled === true,
        categories: settings?.categories || {}
      }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    if (url.pathname === '/vault/setup') {
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
      const bodyResult = await readBoundedJson(request, 2048);
      if (!bodyResult.ok) return new Response('Invalid or oversized request', { status: bodyResult.status });
      const body = bodyResult.value;
      const security = await this.state.storage.get('vault_security');
      if (security?.pinHash) return new Response(JSON.stringify({ success: false, code: 'PIN_ALREADY_SET' }), { status: 409 });
      const now = Date.now();
      let setup = await this.state.storage.get('vault_setup');
      if (body.action === 'begin') {
        if (typeof this.env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
            this.env.EXECUTION_DATA_ENCRYPTION_KEY.length < 32) {
          return new Response(JSON.stringify({ success: false, code: 'VAULT_ENCRYPTION_UNAVAILABLE' }), { status: 503 });
        }
        setup = { step: 'CONSENT', expiresAt: now + 10 * 60 * 1000 };
        await this.state.storage.put('vault_setup', setup);
        return jsonNoStore({ success: true, step: 'CONSENT' });
      }
      if (!setup || Number(setup.expiresAt) <= now) {
        await this.state.storage.delete('vault_setup');
        return new Response(JSON.stringify({ success: false, code: 'SETUP_EXPIRED' }), { status: 409 });
      }
      if (body.action === 'accept_memory_consent' || body.action === 'decline_memory_consent') {
        if (setup.step !== 'CONSENT') {
          return new Response(JSON.stringify({ success: false, code: 'CONSENT_STEP_NOT_ACTIVE' }), { status: 409 });
        }
        setup = { ...setup, step: 'CREATE_PIN', memoryConsent: body.action === 'accept_memory_consent' };
        await this.state.storage.put('vault_setup', setup);
        return jsonNoStore({ success: true, step: 'CREATE_PIN', memoryEnabled: setup.memoryConsent });
      }
      if (body.action === 'create_pin') {
        if (setup.step !== 'CREATE_PIN' || !/^\d{6}$/.test(String(body.pin || ''))) {
          return new Response(JSON.stringify({ success: false, code: 'PIN_MUST_BE_SIX_DIGITS' }), { status: 400 });
        }
        const salt = randomHex(16);
        const hash = await hashVaultPin(String(body.pin), salt);
        setup = { ...setup, step: 'CONFIRM_PIN', pendingSalt: salt, pendingHash: hash };
        await this.state.storage.put('vault_setup', setup);
        return jsonNoStore({ success: true, step: 'CONFIRM_PIN' });
      }
      if (body.action === 'confirm_pin') {
        if (typeof this.env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
            this.env.EXECUTION_DATA_ENCRYPTION_KEY.length < 32) {
          return new Response(JSON.stringify({ success: false, code: 'VAULT_ENCRYPTION_UNAVAILABLE' }), { status: 503 });
        }
        if (setup.step !== 'CONFIRM_PIN' || !/^\d{6}$/.test(String(body.pin || ''))) {
          return new Response(JSON.stringify({ success: false, code: 'PIN_CONFIRMATION_REQUIRED' }), { status: 400 });
        }
        const suppliedHash = await hashVaultPin(String(body.pin), setup.pendingSalt);
        if (!constantTimeHexEqual(suppliedHash, setup.pendingHash)) {
          await this.state.storage.put('vault_setup', { step: 'CREATE_PIN', memoryConsent: setup.memoryConsent === true, expiresAt: setup.expiresAt });
          return new Response(JSON.stringify({ success: false, code: 'PIN_DOES_NOT_MATCH' }), { status: 400 });
        }
        const ownerId = String(body.ownerId || '').replace(/[^0-9]/g, '');
        if (!/^\d{8,15}$/.test(ownerId) || !this.env?.DB?.prepare) {
          return new Response(JSON.stringify({ success: false, code: 'MEMORY_OWNER_OR_DATABASE_REQUIRED' }), { status: 503 });
        }
        if (setup.memoryConsent === true) {
          try {
            const memoryStore = createPersonalMemoryStore({
              db: this.env.DB,
              encryptionSecret: this.env.EXECUTION_DATA_ENCRYPTION_KEY
            });
            const consent = await memoryStore.grantConsent(ownerId);
            if (!consent.ok) {
              return new Response(JSON.stringify({ success: false, code: 'PERSONAL_MEMORY_CONSENT_FAILED' }), { status: 503 });
            }
          } catch (memoryError) {
            console.error('[personal-vault] memory activation failed:', memoryError?.message || 'unknown');
            return new Response(JSON.stringify({ success: false, code: 'PERSONAL_MEMORY_ACTIVATION_FAILED' }), { status: 503 });
          }
        }
        await this.state.storage.put('vault_security', {
          pinSalt: setup.pendingSalt,
          pinHash: setup.pendingHash,
          failedAttempts: 0,
          lockedUntil: 0,
          createdAt: now,
          version: 1
        });
        const categories = Object.fromEntries(VAULT_MEMORY_CATEGORIES.map((category) => [category, setup.memoryConsent === true]));
        await this.state.storage.put('vault_settings', {
          enabled: setup.memoryConsent === true,
          categories,
          createdAt: now,
          updatedAt: now,
          policyVersion: 'personal-vault-v1'
        });
        await this.state.storage.delete('vault_setup');
        await this.state.storage.put('vault_last_unlocked_at', now);
        return jsonNoStore({ success: true, enabled: setup.memoryConsent === true, memoryConsent: setup.memoryConsent === true, categories });
      }
      return new Response(JSON.stringify({ success: false, code: 'UNKNOWN_SETUP_ACTION' }), { status: 400 });
    }

    if (url.pathname === '/vault/unlock') {
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
      const bodyResult = await readBoundedJson(request, 1024);
      if (!bodyResult.ok) return new Response('Invalid or oversized request', { status: bodyResult.status });
      const security = await this.state.storage.get('vault_security');
      if (!security?.pinHash) return new Response(JSON.stringify({ success: false, code: 'PIN_SETUP_REQUIRED' }), { status: 409 });
      const now = Date.now();
      if (Number(security.lockedUntil || 0) > now) {
        return new Response(JSON.stringify({ success: false, code: 'PIN_TEMPORARILY_LOCKED', retryAfterMs: security.lockedUntil - now }), { status: 429 });
      }
      const pin = String(bodyResult.value.pin || '');
      if (!/^\d{6}$/.test(pin)) return new Response(JSON.stringify({ success: false, code: 'INVALID_PIN_FORMAT' }), { status: 400 });
      const suppliedHash = await hashVaultPin(pin, security.pinSalt);
      if (!constantTimeHexEqual(suppliedHash, security.pinHash)) {
        const failedAttempts = Number(security.failedAttempts || 0) + 1;
        const lockedUntil = failedAttempts >= 5 ? now + 15 * 60 * 1000 : 0;
        await this.state.storage.put('vault_security', { ...security, failedAttempts, lockedUntil });
        return new Response(JSON.stringify({ success: false, code: lockedUntil ? 'PIN_TEMPORARILY_LOCKED' : 'PIN_INCORRECT' }), { status: lockedUntil ? 429 : 401 });
      }
      await this.state.storage.put('vault_security', { ...security, failedAttempts: 0, lockedUntil: 0 });
      await this.state.storage.put('vault_last_unlocked_at', now);
      return jsonNoStore({ success: true, unlocked: true });
    }
    if (url.pathname === '/vault/memory') {
      if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
      const bodyResult = await readBoundedJson(request, 8192);
      if (!bodyResult.ok) return new Response('Invalid or oversized request', { status: bodyResult.status });
      const body = bodyResult.value;
      const security = await this.state.storage.get('vault_security');
      if (!security?.pinHash) return jsonNoStore({ success: false, code: 'PIN_SETUP_REQUIRED' }, 409);
      const now = Date.now();
      if (Number(security.lockedUntil || 0) > now) {
        return jsonNoStore({ success: false, code: 'PIN_TEMPORARILY_LOCKED', retryAfterMs: security.lockedUntil - now }, 429);
      }
      const pin = String(body.pin || '');
      if (!/^\d{6}$/.test(pin)) return jsonNoStore({ success: false, code: 'INVALID_PIN_FORMAT' }, 400);
      const suppliedHash = await hashVaultPin(pin, security.pinSalt);
      if (!constantTimeHexEqual(suppliedHash, security.pinHash)) {
        const failedAttempts = Number(security.failedAttempts || 0) + 1;
        const lockedUntil = failedAttempts >= 5 ? now + 15 * 60 * 1000 : 0;
        await this.state.storage.put('vault_security', { ...security, failedAttempts, lockedUntil });
        return jsonNoStore({ success: false, code: lockedUntil ? 'PIN_TEMPORARILY_LOCKED' : 'PIN_INCORRECT' }, lockedUntil ? 429 : 401);
      }
      await this.state.storage.put('vault_security', { ...security, failedAttempts: 0, lockedUntil: 0 });
      const ownerId = String(body.ownerId || '').replace(/[^0-9]/g, '');
      if (!/^\d{8,15}$/.test(ownerId)) return jsonNoStore({ success: false, code: 'MEMORY_OWNER_INVALID' }, 400);
      const action = String(body.action || '').trim().toLowerCase();
      const settings = await this.state.storage.get('vault_settings') || { enabled: false, categories: {} };
      const allowedCategories = new Set(VAULT_MEMORY_CATEGORIES);
      if (action === 'pause' || action === 'resume') {
        const category = String(body.category || '').trim();
        if (!allowedCategories.has(category)) return jsonNoStore({ success: false, code: 'MEMORY_CATEGORY_INVALID' }, 400);
        if (action === 'resume' && settings.enabled !== true) {
          return jsonNoStore({ success: false, code: 'MEMORY_CONSENT_REQUIRED' }, 409);
        }
        const categories = { ...(settings.categories || {}), [category]: action === 'resume' };
        await this.state.storage.put('vault_settings', { ...settings, categories, updatedAt: now });
        return jsonNoStore({ success: true, action, category, enabled: categories[category] });
      }
      if (!['list', 'export', 'forget', 'forget_all', 'correct'].includes(action)) {
        return jsonNoStore({ success: false, code: 'MEMORY_ACTION_INVALID' }, 400);
      }
      if (['export', 'forget', 'forget_all', 'correct'].includes(action) && body.confirm !== true) {
        return jsonNoStore({ success: false, code: 'EXPLICIT_CONFIRMATION_REQUIRED' }, 409);
      }
      if (settings.enabled !== true) return jsonNoStore({ success: false, code: 'MEMORY_DISABLED' }, 409);
      try {
        const memoryStore = createPersonalMemoryStore({
          db: this.env?.DB,
          encryptionSecret: this.env?.EXECUTION_DATA_ENCRYPTION_KEY
        });
        if (action === 'forget_all') {
          const result = await memoryStore.forgetAll(ownerId, { revokeConsent: false });
          return jsonNoStore({ success: result.ok === true, deletedAll: result.ok === true });
        }
        if (action === 'forget') {
          const memoryId = String(body.memoryId || '').trim();
          if (!memoryId) return jsonNoStore({ success: false, code: 'MEMORY_ID_REQUIRED' }, 400);
          const result = await memoryStore.forget(ownerId, memoryId);
          return jsonNoStore({ success: result.ok === true, deleted: result.deleted === true });
        }
        if (action === 'correct') {
          const memoryId = String(body.memoryId || '').trim();
          const statement = typeof body.statement === 'string' ? body.statement.trim() : '';
          if (!memoryId || !statement || statement.length > 500) {
            return jsonNoStore({ success: false, code: 'CORRECTION_DETAILS_REQUIRED' }, 400);
          }
          const result = await memoryStore.correct(ownerId, memoryId, { statement });
          return jsonNoStore({ success: result.ok === true, corrected: result.ok === true, code: result.code || null });
        }
        const limit = Number.isSafeInteger(body.limit) ? Math.max(1, Math.min(100, body.limit)) : 100;
        let records = await memoryStore.list(ownerId, limit);
        const category = typeof body.category === 'string' ? body.category.trim() : '';
        if (category) {
          if (!allowedCategories.has(category)) return jsonNoStore({ success: false, code: 'MEMORY_CATEGORY_INVALID' }, 400);
          records = records.filter(record => record.category === category);
        }
        return jsonNoStore({ success: true, records, exported: action === 'export' });
      } catch (error) {
        console.error('[personal-vault] memory control failed:', error?.message || 'unknown');
        return jsonNoStore({ success: false, code: 'MEMORY_CONTROL_UNAVAILABLE' }, 503);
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
