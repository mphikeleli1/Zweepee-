/**
 * TradeSafe is mrAI Marketplace's sole escrow and funds-custody provider.
 * This adapter contains no wallet, balance, hold, release or refund ledger.
 * It only authenticates to TradeSafe and calls its documented GraphQL API.
 */
const ENDPOINTS = Object.freeze({
  sandbox: 'https://api-developer.tradesafe.dev/graphql',
  production: 'https://api.tradesafe.co.za/graphql'
});
const AUTH_URL = 'https://auth.tradesafe.co.za/oauth/token';
const MAX_RESPONSE_BYTES = 256 * 1024;

function safeText(value, max = 500) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

const ENUM_FIELDS = new Set(['idType','idCountry','type','bank','accountType','interval','refund','industry','currency','feeAllocation','role','feeType']);

function gqlValue(value, fieldName = '') {
  if (value === null) return 'null';
  if (typeof value === 'string') {
    if (ENUM_FIELDS.has(fieldName) && /^[A-Z][A-Z0-9_]*$/.test(value)) return value;
    return JSON.stringify(value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value)) return '[' + value.map(item => gqlValue(item)).join(',') + ']';
  if (value && typeof value === 'object') {
    const fields = Object.entries(value).filter(([key, item]) =>
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && item !== undefined);
    return '{' + fields.map(([key, item]) => key + ':' + gqlValue(item,key)).join(',') + '}';
  }
  throw new TypeError('TRADESAFE_INPUT_VALUE_INVALID');
}

async function readJson(response) {
  const declared = response.headers?.get?.('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > MAX_RESPONSE_BYTES)) {
    throw new Error('TRADESAFE_RESPONSE_TOO_LARGE');
  }
  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
    throw new Error('TRADESAFE_RESPONSE_TOO_LARGE');
  }
  try { return JSON.parse(text); } catch { throw new Error('TRADESAFE_RESPONSE_INVALID'); }
}

export function createTradeSafeClient(env = {}, { fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  const clientId = safeText(env.TRADESAFE_CLIENT_ID, 300);
  const clientSecret = safeText(env.TRADESAFE_CLIENT_SECRET, 500);
  const mode = safeText(env.TRADESAFE_ENV || 'sandbox', 20).toLowerCase();
  if (!['sandbox', 'production'].includes(mode)) throw new TypeError('TRADESAFE_ENV_INVALID');
  if (typeof fetchImpl !== 'function' || typeof now !== 'function') {
    throw new TypeError('TRADESAFE_FETCH_UNAVAILABLE');
  }
  const endpoint = ENDPOINTS[mode];
  let accessToken = null;
  let accessTokenExpiresAt = 0;
  let tokenRequest = null;

  async function getAccessToken() {
    if (!clientId || !clientSecret) throw new Error('TRADESAFE_CREDENTIALS_NOT_CONFIGURED');
    if (accessToken && accessTokenExpiresAt > now() + 60000) return accessToken;
    if (tokenRequest) return tokenRequest;
    tokenRequest = (async () => {
      const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret
      });
      const response = await fetchImpl(AUTH_URL, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: body.toString()
      });
      if (!response.ok) throw new Error('TRADESAFE_AUTH_FAILED');
      const payload = await readJson(response);
      if (typeof payload?.access_token !== 'string' || !payload.access_token ||
          (payload.token_type && String(payload.token_type).toLowerCase() !== 'bearer')) {
        throw new Error('TRADESAFE_AUTH_RESPONSE_INVALID');
      }
      const lifetime = Number(payload.expires_in);
      accessToken = payload.access_token;
      accessTokenExpiresAt = now() + (Number.isFinite(lifetime) && lifetime > 0 ? lifetime : 3600) * 1000;
      return accessToken;
    })();
    try { return await tokenRequest; } finally { tokenRequest = null; }
  }

  async function graphql(query, variables = {}) {
    if (typeof query !== 'string' || query.length > 50000 || !query.trim()) {
      throw new TypeError('TRADESAFE_GRAPHQL_QUERY_INVALID');
    }
    const bearer = await getAccessToken();
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: 'Bearer ' + bearer,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ query, variables })
    });
    if (!response.ok) throw new Error('TRADESAFE_API_REQUEST_FAILED');
    const payload = await readJson(response);
    if (Array.isArray(payload?.errors) && payload.errors.length) {
      // Do not propagate provider error messages: they can contain submitted personal data.
      throw new Error('TRADESAFE_GRAPHQL_OPERATION_REJECTED');
    }
    if (!payload?.data || typeof payload.data !== 'object') {
      throw new Error('TRADESAFE_GRAPHQL_RESPONSE_INVALID');
    }
    return payload.data;
  }

  return Object.freeze({
    mode,
    async getApiProfile() {
      const data = await graphql('query MarketplaceApiProfile { apiProfile { name token } }');
      if (!data.apiProfile?.token) throw new Error('TRADESAFE_API_OWNER_TOKEN_NOT_FOUND');
      return { name:data.apiProfile.name || null, token:data.apiProfile.token };
    },

    async createUserToken({ user, organization, bankAccount, settings } = {}) {
      if (!user || typeof user !== 'object') throw new TypeError('TRADESAFE_USER_DETAILS_REQUIRED');
      for (const key of ['givenName', 'familyName', 'email', 'mobile', 'idNumber', 'idType', 'idCountry']) {
        if (!safeText(user[key], 300)) throw new TypeError('TRADESAFE_USER_' + key.toUpperCase() + '_REQUIRED');
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email) ||
          !/^\+?[0-9][0-9\s()-]{7,24}$/.test(user.mobile) ||
          !['ID','PASSPORT'].includes(user.idType) || !/^[A-Z]{2,3}$/.test(user.idCountry) ||
          !/^[A-Za-z0-9/-]{5,40}$/.test(user.idNumber)) {
        throw new TypeError('TRADESAFE_USER_DETAILS_INVALID');
      }
      if (bankAccount && (typeof bankAccount !== 'object' ||
          !/^[A-Z0-9_]{3,30}$/.test(String(bankAccount.bank || '')) ||
          !/^[0-9]{6,24}$/.test(String(bankAccount.accountNumber || '')) ||
          !['CHEQUE','SAVINGS','TRANSMISSION'].includes(bankAccount.accountType))) {
        throw new TypeError('TRADESAFE_BANK_ACCOUNT_DETAILS_INVALID');
      }
      if (organization && (typeof organization !== 'object' ||
          !safeText(organization.name,160) || !safeText(organization.registrationNumber,80) ||
          !['PRIVATE','PUBLIC','PARTNERSHIP','TRUST'].includes(organization.type))) {
        throw new TypeError('TRADESAFE_ORGANIZATION_DETAILS_INVALID');
      }
      const input = { user, organization, bankAccount, settings };
      const data = await graphql(
        'mutation CreateMarketplaceUserToken { tokenCreate(input: ' + gqlValue(input) + ') { id name reference } }'
      );
      const token = data.tokenCreate;
      const tokenId = token?.id || token?.data?.[0]?.id;
      if (typeof tokenId !== 'string' || !tokenId) throw new Error('TRADESAFE_USER_TOKEN_NOT_RETURNED');
      return { id: tokenId, name: token.name || token.data?.[0]?.name || null,
        reference: token.reference || token.data?.[0]?.reference || null };
    },

    async createBuyerToken(user, options = {}) {
      return this.createUserToken({ user, organization: options.organization,
        settings: options.settings });
    },

    async createSellerToken(user, { organization, bankAccount, settings } = {}) {
      if (!bankAccount || typeof bankAccount !== 'object') {
        throw new TypeError('TRADESAFE_SELLER_BANK_ACCOUNT_REQUIRED');
      }
      return this.createUserToken({ user, organization, bankAccount, settings });
    },

    async createTransaction(input) {
      if (!input || typeof input !== 'object' || !Array.isArray(input.allocations?.create) ||
          !Array.isArray(input.parties?.create) || input.currency !== 'ZAR' ||
          !['STANDARD','MILESTONE','DRAWDOWN'].includes(input.workflow) ||
          !['BUYER','SELLER','AGENT'].includes(input.feeAllocation) ||
          typeof input.reference !== 'string' || !input.reference.trim() ||
          !input.parties.create.some(party=>party.role==='BUYER') ||
          !input.parties.create.some(party=>party.role==='SELLER')) {
        throw new TypeError('TRADESAFE_TRANSACTION_INPUT_INVALID');
      }
      const data = await graphql(
        'mutation CreateMarketplaceEscrow { transactionCreate(input: ' + gqlValue(input) + ') { id title createdAt } }'
      );
      const transaction = data.transactionCreate;
      if (typeof transaction?.id !== 'string' || !transaction.id) {
        throw new Error('TRADESAFE_TRANSACTION_ID_NOT_RETURNED');
      }
      return { ...transaction, reference:transaction.reference || input.reference };
    },

    async createCheckoutLink(transactionId) {
      const id = safeText(transactionId, 128);
      if (!id) throw new TypeError('TRADESAFE_TRANSACTION_ID_REQUIRED');
      const data = await graphql(
        'mutation MarketplaceCheckoutLink { checkoutLink(transactionId: ' + JSON.stringify(id) + ') }'
      );
      const url = data.checkoutLink;
      let parsed;
      try { parsed = new URL(url); } catch { throw new Error('TRADESAFE_CHECKOUT_URL_INVALID'); }
      const allowedHosts = mode === 'sandbox'
        ? ['pay-sandbox.tradesafe.dev']
        : ['pay.tradesafe.co.za'];
      if (parsed.protocol !== 'https:' || !allowedHosts.includes(parsed.hostname) || parsed.username || parsed.password) {
        throw new Error('TRADESAFE_CHECKOUT_URL_INVALID');
      }
      return url;
    },

    async startAllocationDelivery(allocationId) {
      const id = safeText(allocationId,128);
      if (!id) throw new TypeError('TRADESAFE_ALLOCATION_ID_REQUIRED');
      const data = await graphql('mutation StartMarketplaceDelivery { allocationStartDelivery(id: ' +
        JSON.stringify(id) + ') { id state } }');
      if (!data.allocationStartDelivery?.id) throw new Error('TRADESAFE_DELIVERY_START_NOT_CONFIRMED');
      return data.allocationStartDelivery;
    },

    async markAllocationInTransit(allocationId) {
      const id = safeText(allocationId,128);
      if (!id) throw new TypeError('TRADESAFE_ALLOCATION_ID_REQUIRED');
      const data = await graphql('mutation MarketplaceAllocationInTransit { allocationInTransit(id: ' +
        JSON.stringify(id) + ') { id state } }');
      if (!data.allocationInTransit?.id) throw new Error('TRADESAFE_IN_TRANSIT_NOT_CONFIRMED');
      return data.allocationInTransit;
    },

    async completeAllocationDelivery(allocationId) {
      const id = safeText(allocationId,128);
      if (!id) throw new TypeError('TRADESAFE_ALLOCATION_ID_REQUIRED');
      const data = await graphql('mutation CompleteMarketplaceDelivery { allocationCompleteDelivery(id: ' +
        JSON.stringify(id) + ') { id state } }');
      if (!data.allocationCompleteDelivery?.id) throw new Error('TRADESAFE_DELIVERY_COMPLETION_NOT_CONFIRMED');
      return data.allocationCompleteDelivery;
    },

    async acceptAllocationDelivery(allocationId) {
      const id = safeText(allocationId,128);
      if (!id) throw new TypeError('TRADESAFE_ALLOCATION_ID_REQUIRED');
      const data = await graphql('mutation AcceptMarketplaceDelivery { allocationAcceptDelivery(id: ' +
        JSON.stringify(id) + ') { id state } }');
      if (!data.allocationAcceptDelivery?.id) throw new Error('TRADESAFE_ACCEPTANCE_NOT_CONFIRMED');
      return data.allocationAcceptDelivery;
    },

    async disputeAllocationDelivery(allocationId) {
      const id = safeText(allocationId,128);
      if (!id) throw new TypeError('TRADESAFE_ALLOCATION_ID_REQUIRED');
      const data = await graphql('mutation DisputeMarketplaceDelivery { allocationDisputeDelivery(id: ' +
        JSON.stringify(id) + ') { id state } }');
      if (!data.allocationDisputeDelivery?.id) throw new Error('TRADESAFE_DISPUTE_NOT_CONFIRMED');
      return data.allocationDisputeDelivery;
    },

    async cancelTransaction(transactionId, comment) {
      const id = safeText(transactionId,128);
      const reason = safeText(comment,500);
      if (!id || !reason) throw new TypeError('TRADESAFE_CANCELLATION_DETAILS_REQUIRED');
      const data = await graphql(
        'mutation CancelMarketplaceTransaction { transactionCancel(id: ' +
        JSON.stringify(id) + ', comment: ' + JSON.stringify(reason) + ') { state } }'
      );
      if (!data.transactionCancel?.state) throw new Error('TRADESAFE_CANCELLATION_NOT_CONFIRMED');
      return data.transactionCancel;
    },

    async getTransaction(transactionId) {
      const id = safeText(transactionId, 128);
      if (!id) throw new TypeError('TRADESAFE_TRANSACTION_ID_REQUIRED');
      const data = await graphql(
        'query MarketplaceTransaction { transaction(id: ' + JSON.stringify(id) +
        ') { id title state auxiliaryData parties { id role } allocations { id title description value state deliverBy inspectBy } deposits { id method value processed paymentLink } } }'
      );
      const transaction = data.transaction?.data?.[0] || data.transaction;
      if (!transaction?.id) throw new Error('TRADESAFE_TRANSACTION_NOT_FOUND');
      return transaction;
    },

  });
}

export function verifyTradeSafeCallbackSecret(expectedSecret, suppliedSecret) {
  if (typeof expectedSecret !== 'string' || expectedSecret.length < 32 ||
      typeof suppliedSecret !== 'string' || suppliedSecret.length !== expectedSecret.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expectedSecret.length; i++) {
    mismatch |= expectedSecret.charCodeAt(i) ^ suppliedSecret.charCodeAt(i);
  }
  return mismatch === 0;
}
