import { buildGmailRawMessage } from './gmail.js';

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com';
// Capability-specific OAuth grants. A Gmail connection does not grant Drive
// or Calendar access, and vice versa. Drive/Docs use per-file access.
export const GOOGLE_IDENTITY_SCOPES = Object.freeze(['openid','email','profile']);
export const GOOGLE_CAPABILITY_SCOPES = Object.freeze({
  gmail: Object.freeze([...GOOGLE_IDENTITY_SCOPES,'https://www.googleapis.com/auth/gmail.modify']),
  calendar: Object.freeze([...GOOGLE_IDENTITY_SCOPES,'https://www.googleapis.com/auth/calendar.events']),
  drive: Object.freeze([...GOOGLE_IDENTITY_SCOPES,'https://www.googleapis.com/auth/drive.file']),
  docs: Object.freeze([...GOOGLE_IDENTITY_SCOPES,'https://www.googleapis.com/auth/drive.file']),
  // An explicit opt-in for users who want the full implemented Workspace set.
  // This remains narrower than unrestricted Drive access.
  workspace: Object.freeze([...new Set(Object.values({
    gmail: 'https://www.googleapis.com/auth/gmail.modify',
    calendar: 'https://www.googleapis.com/auth/calendar.events',
    drive: 'https://www.googleapis.com/auth/drive.file'
  }).concat(GOOGLE_IDENTITY_SCOPES))])
});
export const GOOGLE_WORKSPACE_SCOPES = Object.freeze([
  ...new Set(Object.values(GOOGLE_CAPABILITY_SCOPES).flat())
]);
export const GOOGLE_REQUIRED_SCOPES = Object.freeze({
  gmail: 'https://www.googleapis.com/auth/gmail.modify',
  calendar: 'https://www.googleapis.com/auth/calendar.events',
  drive: 'https://www.googleapis.com/auth/drive.file'
});
const SCOPES = GOOGLE_WORKSPACE_SCOPES;

function parseGrantedScopes(value) {
  if (typeof value !== 'string') return [];
  return [...new Set(value.split(/\s+/).map(scope => scope.trim()).filter(Boolean))].sort();
}

function capabilitiesForScopes(scopes) {
  const granted = new Set(scopes || []);
  return Object.entries(GOOGLE_REQUIRED_SCOPES)
    .filter(([, scope]) => granted.has(scope))
    .map(([capability]) => capability);
}

function assertGrantedScopes(grantedScopes, requiredScopes) {
  const granted = new Set(grantedScopes || []);
  const missing = (requiredScopes || []).filter(scope => !granted.has(scope));
  if (missing.length) {
    const error = new Error('GOOGLE_REQUIRED_SCOPE_NOT_GRANTED');
    error.code = 'GOOGLE_REQUIRED_SCOPE_NOT_GRANTED';
    error.missingScopes = missing;
    throw error;
  }
}

function extractGoogleDocsText(node, chunks = []) {
  if (!node || typeof node !== 'object') return chunks;
  if (Array.isArray(node)) {
    for (const item of node) extractGoogleDocsText(item, chunks);
    return chunks;
  }
  if (typeof node.textRun?.content === 'string') chunks.push(node.textRun.content);
  for (const [key, value] of Object.entries(node)) {
    if (key !== 'textRun') extractGoogleDocsText(value, chunks);
  }
  return chunks;
}
const json = (value) => JSON.stringify(value);
const now = () => Math.floor(Date.now() / 1000);
const b64 = (bytes) => {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
};
const unb64 = (value) => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));


export async function readGoogleResponseTextLimited(response, maxBytes = 256 * 1024) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) return { text: '', truncated: true };
  if (response?.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    let truncated = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const remaining = maxBytes - total;
        if (value.byteLength > remaining) {
          if (remaining > 0) chunks.push(value.subarray(0, remaining));
          total = maxBytes;
          truncated = true;
          await reader.cancel();
          break;
        }
        chunks.push(value);
        total += value.byteLength;
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return { text: new TextDecoder().decode(bytes), truncated };
    } catch {
      try { await reader.cancel(); } catch {}
      return { text: '', truncated: true };
    }
  }
  try {
    const text = await response.text();
    const bytes = new TextEncoder().encode(text);
    if (bytes.byteLength <= maxBytes) return { text, truncated: false };
    return { text: new TextDecoder().decode(bytes.subarray(0, maxBytes)), truncated: true };
  } catch {
    return { text: '', truncated: true };
  }
}

async function encryptionKey(secret) {
  if (!secret || secret.length < 32) throw new Error('GOOGLE_TOKEN_ENCRYPTION_KEY must be at least 32 characters.');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt','decrypt']);
}
async function encrypt(value, secret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await encryptionKey(secret);
  const cipher = await crypto.subtle.encrypt({ name:'AES-GCM', iv }, key, new TextEncoder().encode(json(value)));
  return b64(new Uint8Array([...iv, ...new Uint8Array(cipher)]));
}
async function decrypt(value, secret) {
  const bytes = unb64(value);
  const iv = bytes.slice(0,12);
  const cipher = bytes.slice(12);
  const key = await encryptionKey(secret);
  const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv }, key, cipher);
  return JSON.parse(new TextDecoder().decode(plain));
}

async function oauthStateHash(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function signOAuthState(payload, secret) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey('raw', digest, {name:'HMAC',hash:'SHA-256'}, false, ['sign','verify']);
  const encoded = b64(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encoded)));
  return encoded + '.' + b64(signature);
}
async function verifyOAuthState(state, secret) {
  const parts = state.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) throw new Error('invalid-format');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const key = await crypto.subtle.importKey('raw', digest, {name:'HMAC',hash:'SHA-256'}, false, ['verify']);
  const signature = unb64(parts[1]);
  const valid = await crypto.subtle.verify('HMAC', key, signature, new TextEncoder().encode(parts[0]));
  if (!valid) throw new Error('signature-mismatch');
  const bytes = unb64(parts[0]);
  return JSON.parse(new TextDecoder().decode(bytes));
}
function need(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(label + ' is required');
  return value.trim();
}
async function googleFetch(accessToken, path, options = {}, fetchImpl = fetch) {
  const response = await fetchImpl(API + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + accessToken, ...(options.body ? {'Content-Type':'application/json'} : {}), ...(options.headers || {}) }
  });
  const bounded = await readGoogleResponseTextLimited(response, 5 * 1024 * 1024);
  if (bounded.truncated) {
    const error = new Error('Google API response exceeded the 5 MiB safety limit.');
    error.status = 502;
    error.code = 'GOOGLE_API_RESPONSE_TOO_LARGE';
    throw error;
  }
  let payload = {};
  if (bounded.text) {
    try { payload = JSON.parse(bounded.text); }
    catch {
      const error = new Error('Google API returned invalid JSON.');
      error.status = 502;
      error.code = 'GOOGLE_API_INVALID_JSON';
      throw error;
    }
  }
  if (!response.ok) {
    const error = new Error(payload.error?.message || 'Google API request failed.');
    error.status = response.status;
    const reason = payload.error?.errors?.[0]?.reason;
    error.code = 'GOOGLE_API_' + String(reason || response.status)
      .toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 48);
    throw error;
  }
  return payload;
}

/**
 * OAuth state and tokens are stored in D1. State is consumed atomically with
 * DELETE ... RETURNING. Tokens are AES-GCM encrypted using a Worker secret.
 * Callback diagnostics are captured in the extended post-deploy log window.
 */

async function oauthStateFingerprint(value) {
  if (typeof value !== 'string' || !value) return 'missing';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest).slice(0, 8), b => b.toString(16).padStart(2, '0')).join('');
}

export class GoogleWorkspaceOAuth {
  constructor({ db, clientId, clientSecret, redirectUri, encryptionKey: secret, fetchImpl = fetch }) {
    if (!db?.prepare) throw new TypeError('D1 database required');
    this.db = db; this.clientId = need(clientId,'Google OAuth client ID');
    this.clientSecret = need(clientSecret,'Google OAuth client secret');
    this.redirectUri = need(redirectUri,'Google OAuth redirect URI');
    this.secret = secret; this.fetchImpl = fetchImpl.bind(globalThis);
  }

  async createAuthorizationUrl({ userId, returnTo = 'whatsapp', capability = null, scopes = null }) {
    userId = need(userId,'userId');
    const selectedScopes = scopes || (capability
      ? (Array.isArray(capability) ? capability : [capability]).flatMap(name => {
          const selected = GOOGLE_CAPABILITY_SCOPES[String(name).toLowerCase()];
          if (!selected) throw new Error('GOOGLE_OAUTH_CAPABILITY_NOT_SUPPORTED');
          return selected;
        })
      : GOOGLE_IDENTITY_SCOPES);
    if (!Array.isArray(selectedScopes) || !selectedScopes.length) throw new Error('GOOGLE_OAUTH_CAPABILITY_NOT_SUPPORTED');
    const requestedScopes = parseGrantedScopes(selectedScopes.join(' '));
    if (!requestedScopes.length || requestedScopes.some(scope => !SCOPES.includes(scope) && !['openid','email','profile'].includes(scope))) {
      throw new Error('GOOGLE_OAUTH_SCOPE_REQUEST_NOT_ALLOWED');
    }
    // Use a short opaque state so messaging clients and browser redirects
    // cannot alter a long signed payload. The user mapping stays server-side in D1.
    const state = Array.from(crypto.getRandomValues(new Uint8Array(20)), b => b.toString(16).padStart(2, '0')).join('');
    const createdAt = now();
    const expiresAt = createdAt + 600;
    const stateHash = await oauthStateHash(state);
    await this.db.prepare(
      'INSERT INTO mrai_google_oauth_states (state,user_id,return_to,requested_scopes,expires_at,created_at) VALUES (?,?,?,?,?,?)'
    ).bind(stateHash,userId,String(returnTo).slice(0,80),requestedScopes.join(' '),expiresAt,createdAt).run();

    const url = new URL(GOOGLE_AUTH);
    url.searchParams.set('client_id',this.clientId);
    url.searchParams.set('redirect_uri',this.redirectUri);
    url.searchParams.set('response_type','code');
    url.searchParams.set('scope',requestedScopes.join(' '));
    url.searchParams.set('access_type','offline');
    url.searchParams.set('prompt','consent');
    url.searchParams.set('include_granted_scopes','true');
    url.searchParams.set('state',state);
    console.log('[google-oauth] authorization-url-created', JSON.stringify({
      stateLength: state.length,
      stateFingerprint: await oauthStateFingerprint(state),
      returnTo: String(returnTo).slice(0,40),
      expiresAt
    }));
    return url.toString();
  }

  async completeAuthorization({ code, state }) {
    code = need(code,'OAuth code');
    if (typeof state !== 'string' || !state.trim()) throw new Error('GOOGLE_OAUTH_STATE_MISSING');

    let stage = 'state-lookup';
    try {
      const suppliedState = state.trim();
      // Consume the state exactly once. D1 stores only the opaque random token
      // and the WhatsApp identity associated with the authorization request.
      const stateHash = await oauthStateHash(suppliedState);
      const savedState = await this.db.prepare(
        'DELETE FROM mrai_google_oauth_states WHERE state = ? AND expires_at > ? RETURNING user_id, return_to, requested_scopes, expires_at'
      ).bind(stateHash,now()).first();

      if (!savedState) {
        console.error('[google-oauth] state-not-found', JSON.stringify({
          stateLength: suppliedState.length,
          stateFingerprint: await oauthStateFingerprint(suppliedState)
        }));
        throw new Error('GOOGLE_OAUTH_STATE_NOT_FOUND');
      }
      const userId = need(savedState.user_id,'OAuth userId');
      const returnTo = savedState.return_to || 'whatsapp';
      console.log('[google-oauth] state-verified', JSON.stringify({
        returnTo: String(returnTo).slice(0,40),
        expiresAt: savedState.expires_at
      }));

      stage = 'google-token-exchange';
      const response = await this.fetchImpl(GOOGLE_TOKEN, {
        method:'POST',
        headers:{'Content-Type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams({
          code,client_id:this.clientId,client_secret:this.clientSecret,
          redirect_uri:this.redirectUri,grant_type:'authorization_code'
        })
      });
      const tokens = await response.json().catch(() => ({}));
      if (!response.ok || !tokens.access_token) {
        const reason = String(tokens.error || response.status || 'UNKNOWN').toUpperCase().replace(/[^A-Z0-9_]/g,'_').slice(0,48);
        throw new Error(`GOOGLE_TOKEN_EXCHANGE_FAILED_${reason}`);
      }

      stage = 'google-user-profile';
      const profile = await googleFetch(tokens.access_token,'/oauth2/v2/userinfo',{},this.fetchImpl);
      const email = need(profile.email,'Google account email').toLowerCase();

      stage = 'existing-account-lookup';
      const existing = await this.db.prepare(
        'SELECT encrypted_tokens FROM mrai_google_accounts WHERE user_id = ? AND email = ?'
      ).bind(userId,email).first();

      stage = 'existing-token-decryption';
      const oldTokens = existing?.encrypted_tokens ? await decrypt(existing.encrypted_tokens,this.secret) : {};
      // OAuth's scope response is optional only when the granted scope set is
      // identical to the requested set. Never substitute the product's full
      // scope catalogue. Unknown legacy grants are intentionally not trusted.
      const grantedScopes = parseGrantedScopes(
        typeof tokens.scope === 'string' && tokens.scope.trim()
          ? tokens.scope
          : [...new Set([
              ...(Array.isArray(oldTokens.granted_scopes) ? oldTokens.granted_scopes : []),
              ...parseGrantedScopes(savedState.requested_scopes)
            ])].join(' ')
      );
      if (!grantedScopes.includes('openid') || !grantedScopes.includes('email')) {
        throw new Error('GOOGLE_IDENTITY_SCOPE_NOT_GRANTED');
      }
      const stored = {
        access_token:tokens.access_token,
        refresh_token:tokens.refresh_token || oldTokens.refresh_token || null,
        token_type:tokens.token_type || 'Bearer',
        granted_scopes:grantedScopes,
        scope_verified:true,
        expiry:now() + Number(tokens.expires_in || 3600),
        email
      };
      if (!stored.refresh_token) throw new Error('GOOGLE_REFRESH_TOKEN_NOT_GRANTED_RECONNECT_REQUIRED');

      stage = 'token-encryption';
      const encrypted = await encrypt(stored,this.secret);

      stage = 'account-save';
      await this.db.prepare(`
        INSERT INTO mrai_google_accounts (user_id,email,encrypted_tokens,updated_at)
        VALUES (?,?,?,?)
        ON CONFLICT(user_id,email) DO UPDATE SET encrypted_tokens=excluded.encrypted_tokens,updated_at=excluded.updated_at
      `).bind(userId,email,encrypted,now()).run();

      console.log('[google-oauth] callback-completed', JSON.stringify({stage:'account-save',emailDomain:email.split('@')[1] || 'unknown'}));
      return {
        userId,email,returnTo,connected:true,
        requestedCapabilities:capabilitiesForScopes(parseGrantedScopes(savedState.requested_scopes)),
        grantedCapabilities:capabilitiesForScopes(grantedScopes)
      };
    } catch (error) {
      const message = String(error?.message || error || 'unknown').replace(/(access_token|refresh_token|client_secret|authorization code)[^ ]*/gi,'[redacted]').slice(0,180);
      console.error('[google-oauth] callback-stage-failed', JSON.stringify({
        stage,
        errorName: String(error?.name || 'Error').slice(0,40),
        error: message
      }));
      throw error;
    }
  }

  async getAccessToken({ userId, email, requiredScopes = [] }) {
    const row = await this.db.prepare(
      'SELECT encrypted_tokens FROM mrai_google_accounts WHERE user_id = ? AND email = ?'
    ).bind(need(userId,'userId'),need(email,'Google account email').toLowerCase()).first();
    if (!row) throw new Error('GOOGLE_ACCOUNT_NOT_CONNECTED');
    const tokens = await decrypt(row.encrypted_tokens,this.secret);
    if (tokens.scope_verified !== true || !Array.isArray(tokens.granted_scopes)) {
      throw new Error('GOOGLE_SCOPE_GRANTS_REQUIRE_REAUTHORIZATION');
    }
    assertGrantedScopes(tokens.granted_scopes,requiredScopes);
    if (tokens.expiry > now() + 60) return tokens.access_token;
    if (!tokens.refresh_token) throw new Error('GOOGLE_REAUTHORIZATION_REQUIRED');
    const response = await this.fetchImpl(GOOGLE_TOKEN, {
      method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({
        client_id:this.clientId,client_secret:this.clientSecret,
        refresh_token:tokens.refresh_token,grant_type:'refresh_token'
      })
    });
    const refreshed = await response.json().catch(() => ({}));
    if (!response.ok || !refreshed.access_token) throw new Error('GOOGLE_TOKEN_REFRESH_FAILED');
    const updated = {...tokens,access_token:refreshed.access_token,expiry:now()+Number(refreshed.expires_in||3600)};
    assertGrantedScopes(updated.granted_scopes,requiredScopes);
    await this.db.prepare(
      'UPDATE mrai_google_accounts SET encrypted_tokens = ?, updated_at = ? WHERE user_id = ? AND email = ?'
    ).bind(await encrypt(updated,this.secret),now(),userId,email.toLowerCase()).run();
    return updated.access_token;
  }

  async listDriveFiles(args) {
    return new GoogleWorkspaceAdapter({oauth:this,fetchImpl:this.fetchImpl}).listDriveFiles(args);
  }

  async getDriveFile(args) {
    return new GoogleWorkspaceAdapter({oauth:this,fetchImpl:this.fetchImpl}).getDriveFile(args);
  }

  async listDriveFolders(args) {
    return new GoogleWorkspaceAdapter({oauth:this,fetchImpl:this.fetchImpl}).listDriveFolders(args);
  }

  async listCalendarEvents(args) {
    return new GoogleWorkspaceAdapter({oauth:this,fetchImpl:this.fetchImpl}).listCalendarEvents(args);
  }

  async listGmailMessages(args) {
    return new GoogleWorkspaceAdapter({oauth:this,fetchImpl:this.fetchImpl}).listGmailMessages(args);
  }

  async getGmailMessage(args) {
    return new GoogleWorkspaceAdapter({oauth:this,fetchImpl:this.fetchImpl}).getGmailMessage(args);
  }

  async listAccounts(userId) {
    const result = await this.db.prepare(
      'SELECT email, updated_at FROM mrai_google_accounts WHERE user_id = ? ORDER BY updated_at DESC'
    ).bind(need(userId,'userId')).all();
    return (result.results || []).map(row => ({ email:row.email,connectedAt:row.updated_at }));
  }

  async revoke({ userId, email }) {
    const row = await this.db.prepare(
      'SELECT encrypted_tokens FROM mrai_google_accounts WHERE user_id = ? AND email = ?'
    ).bind(userId,email.toLowerCase()).first();
    if (!row) return false;
    const tokens = await decrypt(row.encrypted_tokens,this.secret);
    if (tokens.access_token) {
      const response = await this.fetchImpl('https://oauth2.googleapis.com/revoke?token='+encodeURIComponent(tokens.refresh_token || tokens.access_token),{method:'POST'});
      if (!response.ok) throw new Error('GOOGLE_TOKEN_REVOCATION_FAILED');
    }
    await this.db.prepare('DELETE FROM mrai_google_accounts WHERE user_id = ? AND email = ?')
      .bind(userId,email.toLowerCase()).run();
    return true;
  }
}

/** Provider adapter for approved Google Workspace actions. */
export class GoogleWorkspaceAdapter {
  // Only Calendar creation opts into automatic recovery: its client-generated
  // event ID is unique within the calendar. Other Google write APIs stay off.
  supportsIdempotencyKey = true;
  constructor({ oauth, fetchImpl = fetch }) { this.oauth = oauth; this.fetchImpl = fetchImpl.bind(globalThis); }

  async lookupByIdempotencyKey(operation, context) {
    if (operation.kind !== 'calendar.create' || !operation.eventId) return { status:'UNSUPPORTED' };
    const token = await this.oauth.getAccessToken({userId:context.userId,email:operation.email,requiredScopes:[GOOGLE_REQUIRED_SCOPES.calendar]});
    try {
      const event = await googleFetch(token,
        '/calendar/v3/calendars/'+encodeURIComponent(operation.calendarId || 'primary')+
        '/events/'+encodeURIComponent(operation.eventId), {}, this.fetchImpl);
      return { status:'FOUND', submission:{
        provider:'calendar',eventId:event.id,calendarId:operation.calendarId || 'primary',
        htmlLink:event.htmlLink
      }};
    } catch (error) {
      if (error?.status === 404 || error?.code === 'GOOGLE_API_404') return { status:'NOT_FOUND', definitive:true };
      throw error;
    }
  }

  // Read-only Gmail operations. These do not enter the approval queue because
  // they do not modify the user's mailbox or send anything.
  async listGmailMessages({ userId, email, query = '', maxResults = 10 }) {
    const token = await this.oauth.getAccessToken({ userId, email, requiredScopes:[GOOGLE_REQUIRED_SCOPES.gmail] });
    const limit = Math.max(1, Math.min(25, Number(maxResults) || 10));
    const params = new URLSearchParams({ maxResults:String(limit) });
    if (typeof query === 'string' && query.trim()) params.set('q', query.trim().slice(0,500));
    const page = await googleFetch(token, `/gmail/v1/users/me/messages?${params.toString()}`, {}, this.fetchImpl);
    const messages = await Promise.all((page.messages || []).map(async (item) => {
      const message = await googleFetch(token,
        `/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
        {}, this.fetchImpl);
      const headers = Object.fromEntries((message.payload?.headers || []).map(h => [String(h.name || '').toLowerCase(), h.value || '']));
      return {
        id: message.id,
        threadId: message.threadId,
        snippet: message.snippet || '',
        from: headers.from || '',
        to: headers.to || '',
        subject: headers.subject || '(no subject)',
        date: headers.date || '',
        unread: (message.labelIds || []).includes('UNREAD')
      };
    }));
    return { messages, nextPageToken: page.nextPageToken || null, resultSizeEstimate: page.resultSizeEstimate || 0 };
  }

  async listCalendarEvents({ userId, email, timeMin = new Date().toISOString(), maxResults = 10 }) {
    const token = await this.oauth.getAccessToken({ userId, email, requiredScopes:[GOOGLE_REQUIRED_SCOPES.calendar] });
    const limit = Math.max(1, Math.min(25, Number(maxResults) || 10));
    const params = new URLSearchParams({
      timeMin,
      maxResults:String(limit),
      orderBy:'startTime',
      singleEvents:'true'
    });
    const result = await googleFetch(token,
      `/calendar/v3/calendars/primary/events?${params.toString()}`, {}, this.fetchImpl);
    return {
      events:(result.items || []).map(event => ({
        id:event.id,
        summary:event.summary || '(untitled event)',
        start:event.start?.dateTime || event.start?.date || '',
        end:event.end?.dateTime || event.end?.date || '',
        location:event.location || '',
        status:event.status || '',
        htmlLink:event.htmlLink || ''
      })),
      nextPageToken:result.nextPageToken || null
    };
  }

  async listDriveFiles({ userId, email, query = '', folderId = '', maxResults = 10, pageToken = '' }) {
    const token = await this.oauth.getAccessToken({ userId, email, requiredScopes:[GOOGLE_REQUIRED_SCOPES.drive] });
    const limit = Math.max(1, Math.min(25, Number(maxResults) || 10));
    const clauses = ["trashed = false"];
    if (folderId) {
      const safeFolderId = need(folderId,'Drive folder ID');
      if (!/^[A-Za-z0-9_-]{10,200}$/.test(safeFolderId)) throw new TypeError('Invalid Google Drive folder ID');
      clauses.push(`'${safeFolderId}' in parents`);
    }
    if (typeof query === 'string' && query.trim()) {
      const escaped = query.trim().slice(0,200).replace(/\\/g,'\\\\').replace(/'/g,"\\'");
      clauses.push(`name contains '${escaped}'`);
    }
    const params = new URLSearchParams({
      q:clauses.join(' and '),
      pageSize:String(limit),
      orderBy:'modifiedTime desc',
      fields:'nextPageToken,files(id,name,mimeType,modifiedTime,size,webViewLink,description)'
    });
    if (pageToken) params.set('pageToken',pageToken);
    const result = await googleFetch(token,`/drive/v3/files?${params.toString()}`,{},this.fetchImpl);
    return {
      files:(result.files || []).map(file => ({
        id:file.id,name:file.name || '(unnamed file)',mimeType:file.mimeType || '',
        modifiedTime:file.modifiedTime || '',size:file.size || null,
        webViewLink:file.webViewLink || '',description:file.description || ''
      })),
      nextPageToken:result.nextPageToken || null
    };
  }

  async listDriveFolders({ userId, email, query = '', maxResults = 10 }) {
    const token = await this.oauth.getAccessToken({ userId, email, requiredScopes:[GOOGLE_REQUIRED_SCOPES.drive] });
    const clauses = ["trashed = false", "mimeType = 'application/vnd.google-apps.folder'"];
    if (query.trim()) {
      const escaped = query.trim().slice(0,200).replace(/\\/g,'\\\\').replace(/'/g,"\\'");
      clauses.push(`name contains '${escaped}'`);
    }
    const params = new URLSearchParams({
      q:clauses.join(' and '), pageSize:String(Math.max(1,Math.min(25,Number(maxResults)||10))),
      orderBy:'name', fields:'files(id,name,webViewLink)'
    });
    const result = await googleFetch(token,`/drive/v3/files?${params.toString()}`,{},this.fetchImpl);
    return { folders:(result.files || []).map(folder=>({id:folder.id,name:folder.name || '(unnamed folder)',webViewLink:folder.webViewLink || ''})) };
  }

  async getDriveFile({ userId, email, fileId }) {
    const token = await this.oauth.getAccessToken({ userId, email, requiredScopes:[GOOGLE_REQUIRED_SCOPES.drive] });
    const id = need(fileId,'Google Drive file ID');
    const file = await googleFetch(token,
      `/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,modifiedTime,size,webViewLink,description`,
      {},this.fetchImpl);
    let content = null;
    let contentNote = '';
    const exportTypes = {
      'application/vnd.google-apps.document':'text/plain',
      'application/vnd.google-apps.spreadsheet':'text/csv'
    };
    const exportMime = exportTypes[file.mimeType];
    const nativeGoogleType = String(file.mimeType || '').startsWith('application/vnd.google-apps.');
    if (exportMime) {
      const response = await this.fetchImpl(API+`/drive/v3/files/${encodeURIComponent(id)}/export?mimeType=${encodeURIComponent(exportMime)}`,{
        headers:{Authorization:'Bearer '+token}
      });
      if (!response.ok) throw new Error('GOOGLE_DRIVE_EXPORT_FAILED');
      const preview = await readGoogleResponseTextLimited(response, 256 * 1024);
      content = preview.text.slice(0, 20000);
      if (preview.truncated) contentNote = 'Preview was capped for safety. Open the file in Google Drive for the complete content.';
    } else if (nativeGoogleType) {
      contentNote = 'This Google Workspace file is available by its Drive link. Inline text extraction is not supported for this file type yet.';
    } else {
      const response = await this.fetchImpl(API+`/drive/v3/files/${encodeURIComponent(id)}?alt=media`,{
        headers:{Authorization:'Bearer '+token}
      });
      if (!response.ok) throw new Error('GOOGLE_DRIVE_DOWNLOAD_FAILED');
      const mime = response.headers.get('content-type') || file.mimeType || '';
      if (/^text\//i.test(mime) || /json|xml|csv/i.test(mime)) {
        const preview = await readGoogleResponseTextLimited(response, 256 * 1024);
        content = preview.text.slice(0, 20000);
        if (preview.truncated) contentNote = 'Preview was capped for safety. Open the file in Google Drive for the complete content.';
      } else {
        contentNote = 'File is available in Drive but is not plain text. Open the Drive link to view or download it.';
      }
    }
    return {
      id:file.id,name:file.name || '(unnamed file)',mimeType:file.mimeType || '',
      modifiedTime:file.modifiedTime || '',size:file.size || null,
      webViewLink:file.webViewLink || '',description:file.description || '',
      content,contentNote
    };
  }

  async getGmailMessage({ userId, email, messageId }) {
    const token = await this.oauth.getAccessToken({ userId, email, requiredScopes:[GOOGLE_REQUIRED_SCOPES.gmail] });
    const id = need(messageId, 'Gmail message ID');
    const message = await googleFetch(token,
      `/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`, {}, this.fetchImpl);
    const headers = Object.fromEntries((message.payload?.headers || []).map(h => [String(h.name || '').toLowerCase(), h.value || '']));
    const decodePart = (data) => {
      if (!data) return '';
      const normalised = data.replace(/-/g, '+').replace(/_/g, '/');
      const binary = atob(normalised.padEnd(Math.ceil(normalised.length / 4) * 4, '='));
      const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
      return new TextDecoder().decode(bytes);
    };
    const bodies = [];
    const visit = (part) => {
      if (!part) return;
      if (part.body?.data && (part.mimeType === 'text/plain' || part.mimeType === 'text/html')) {
        bodies.push({ mimeType:part.mimeType, text:decodePart(part.body.data) });
      }
      for (const child of part.parts || []) visit(child);
    };
    visit(message.payload);
    const plain = bodies.find(part => part.mimeType === 'text/plain');
    const html = bodies.find(part => part.mimeType === 'text/html');
    return {
      id:message.id, threadId:message.threadId, snippet:message.snippet || '',
      from:headers.from || '', to:headers.to || '', cc:headers.cc || '',
      subject:headers.subject || '(no subject)', date:headers.date || '',
      rfc822MessageId:headers['message-id'] || '', references:headers.references || '',
      body:plain?.text || html?.text || message.snippet || '',
      attachments:(() => {
        const found = [];
        const collect = (part) => {
          if (part?.filename) found.push({ filename:part.filename, mimeType:part.mimeType || 'application/octet-stream', attachmentId:part.body?.attachmentId || null });
          for (const child of part?.parts || []) collect(child);
        };
        collect(message.payload);
        return found;
      })()
    };
  }

  #requiredScopesForOperation(operation) {
    if (operation.kind.startsWith('gmail.')) return [GOOGLE_REQUIRED_SCOPES.gmail];
    if (operation.kind === 'calendar.create') return [GOOGLE_REQUIRED_SCOPES.calendar];
    if (operation.kind.startsWith('drive.') || operation.kind === 'docs.create') return [GOOGLE_REQUIRED_SCOPES.drive];
    return [];
  }

  async prepare(input, context) {
    const action = context.action;
    if (action === 'gmail.send') {
      const message = input.message || {};
      const preview = { service:'Gmail',action:'Send email',to:message.to,cc:message.cc||[],subject:message.subject,body:message.text };
      const raw = buildGmailRawMessage(message);
      return {preview,operation:{kind:'gmail.send',email:need(input.email,'Connected Gmail address'),raw}};
    }
    if (action === 'gmail.reply') {
      const message = input.message || {};
      const threadId = need(message.threadId, 'Gmail thread ID');
      const inReplyTo = need(message.inReplyTo, 'Original email Message-ID');
      const to = need(message.to, 'Reply recipient');
      const subject = need(message.subject, 'Reply subject');
      const raw = buildGmailRawMessage({
        to, subject, text:message.text, inReplyTo,
        references:[message.references, inReplyTo].filter(Boolean).join(' ')
      });
      const preview = { service:'Gmail',action:'Reply to email',to,subject,body:message.text,threadId };
      return {preview,operation:{kind:'gmail.reply',email:need(input.email,'Connected Gmail address'),raw,threadId}};
    }
    if (action === 'gmail.archive' || action === 'gmail.trash') {
      const message = input.message || {};
      const messageId = need(message.messageId, 'Gmail message ID');
      const destructive = action === 'gmail.trash';
      const preview = {
        service:'Gmail',
        action:destructive ? 'Move email to Trash' : 'Archive email',
        email:need(input.email,'Connected Gmail address'),
        messageId,
        subject:message.subject || '(no subject)',
        from:message.from || ''
      };
      return {preview,operation:{
        kind:action,email:input.email,messageId
      }};
    }
    if (action === 'calendar.create') {
      const event = input.event || {};
      need(event.summary,'Event title'); need(event.start?.dateTime || event.start?.date,'Event start');
      need(event.end?.dateTime || event.end?.date,'Event end');
      const preview = {service:'Google Calendar',action:'Create event',title:event.summary,start:event.start,end:event.end,attendees:event.attendees||[]};
      const eventId = crypto.randomUUID().replace(/-/g, '').toLowerCase();
      return {preview,operation:{kind:'calendar.create',calendarId:input.calendarId||'primary',email:need(input.email,'Connected Google address'),event:{...event,id:eventId},eventId}};
    }
    if (action === 'docs.create') {
      const title = need(input.title,'Document title');
      const text = typeof input.text === 'string' ? input.text : '';
      const preview = {service:'Google Docs',action:'Create document',title,characterCount:text.length};
      return {preview,operation:{kind:'docs.create',email:need(input.email,'Connected Google address'),title,text}};
    }
    if (action === 'drive.create') {
      const name = need(input.name,'File name');
      const mimeType = need(input.mimeType,'File MIME type');
      const content = typeof input.content === 'string' ? input.content : '';
      const preview = {service:'Google Drive',action:'Create file',name,mimeType,characterCount:content.length};
      return {preview,operation:{kind:'drive.create',email:need(input.email,'Connected Google address'),name,mimeType,content}};
    }
    if (action === 'drive.createFolder') {
      const name = need(input.name,'Folder name');
      const parentId = input.parentId ? need(input.parentId,'Parent folder ID') : null;
      return {preview:{service:'Google Drive',action:'Create folder',name,parentFolderId:parentId},operation:{kind:'drive.createFolder',email:need(input.email,'Connected Google address'),name,parentId}};
    }
    if (action === 'drive.update') {
      const fileId = need(input.fileId,'Drive file ID'), name = need(input.name,'File name');
      const mimeType = need(input.mimeType,'File MIME type'), content = typeof input.content === 'string' ? input.content : '';
      return {preview:{service:'Google Drive',action:'Replace file contents',fileId,name,characterCount:content.length},operation:{kind:'drive.update',email:need(input.email,'Connected Google address'),fileId,name,mimeType,content}};
    }
    if (action === 'drive.rename') {
      const fileId = need(input.fileId,'Drive file ID'), name = need(input.name,'New file name');
      return {preview:{service:'Google Drive',action:'Rename file',fileId,newName:name},operation:{kind:'drive.rename',email:need(input.email,'Connected Google address'),fileId,name}};
    }
    if (action === 'drive.move') {
      const fileId = need(input.fileId,'Drive file ID'), folderId = need(input.folderId,'Destination folder ID');
      return {preview:{service:'Google Drive',action:'Move file',fileId,destinationFolderId:folderId},operation:{kind:'drive.move',email:need(input.email,'Connected Google address'),fileId,folderId}};
    }
    if (action === 'drive.share') {
      const fileId = need(input.fileId,'Drive file ID'), emailAddress = need(input.emailAddress,'Share recipient email');
      const role = ['reader','commenter','writer'].includes(input.role) ? input.role : 'reader';
      return {preview:{service:'Google Drive',action:'Share file',fileId,recipient:emailAddress,permission:role},operation:{kind:'drive.share',email:need(input.email,'Connected Google address'),fileId,emailAddress,role}};
    }
    if (action === 'drive.delete') {
      const fileId = need(input.fileId,'Drive file ID'), name = need(input.name,'File name');
      return {preview:{service:'Google Drive',action:'Move file to trash',fileId,name,warning:'The file will be moved to Google Drive trash.'},operation:{kind:'drive.delete',email:need(input.email,'Connected Google address'),fileId,name}};
    }
    throw new Error('GOOGLE_ACTION_NOT_SUPPORTED');
  }

  async execute(operation, context) {
    const token = await this.oauth.getAccessToken({userId:context.userId,email:operation.email,requiredScopes:this.#requiredScopesForOperation(operation)});
    if (operation.kind === 'gmail.send') {
      const result = await googleFetch(token,'/gmail/v1/users/me/messages/send',{
        method:'POST',body:json({raw:operation.raw})
      },this.fetchImpl);
      return {provider:'gmail',messageId:result.id,threadId:result.threadId};
    }
    if (operation.kind === 'gmail.reply') {
      const result = await googleFetch(token,'/gmail/v1/users/me/messages/send',{
        method:'POST',body:json({raw:operation.raw,threadId:operation.threadId})
      },this.fetchImpl);
      return {provider:'gmail',messageId:result.id,threadId:result.threadId,action:'reply'};
    }
    if (operation.kind === 'gmail.archive') {
      await googleFetch(token,`/gmail/v1/users/me/messages/${encodeURIComponent(operation.messageId)}/modify`,{
        method:'POST',body:json({removeLabelIds:['INBOX']})
      },this.fetchImpl);
      return {provider:'gmail',messageId:operation.messageId,action:'archive'};
    }
    if (operation.kind === 'gmail.trash') {
      await googleFetch(token,`/gmail/v1/users/me/messages/${encodeURIComponent(operation.messageId)}/trash`,{
        method:'POST',body:json({})
      },this.fetchImpl);
      return {provider:'gmail',messageId:operation.messageId,action:'trash'};
    }
    if (operation.kind === 'calendar.create') {
      const id = encodeURIComponent(operation.calendarId);
      const result = await googleFetch(token,`/calendar/v3/calendars/${id}/events`,{
        method:'POST',body:json({...operation.event,id:operation.eventId || operation.event?.id})
      },this.fetchImpl);
      return {provider:'calendar',eventId:result.id,calendarId:operation.calendarId,htmlLink:result.htmlLink};
    }
    if (operation.kind === 'docs.create') {
      const doc = await googleFetch(token,'/docs/v1/documents',{
        method:'POST',body:json({title:operation.title})
      },this.fetchImpl);
      let contentWriteStatus = operation.text ? 'SUBMITTED' : 'NOT_REQUIRED';
      if (operation.text) {
        try {
          await googleFetch(token,`/docs/v1/documents/${encodeURIComponent(doc.documentId)}:batchUpdate`,{
            method:'POST',body:json({requests:[{insertText:{location:{index:1},text:operation.text}}]})
          },this.fetchImpl);
        } catch {
          // Keep the provider document identity so verification can reconcile
          // a lost/failed batchUpdate response instead of claiming success.
          contentWriteStatus = 'UNKNOWN';
        }
      }
      return {
        provider:'docs',documentId:doc.documentId,title:doc.title,contentWriteStatus,
        expectedTextHash:await oauthStateHash(operation.text || ''),
        expectedTextWithNewlineHash:await oauthStateHash((operation.text || '')+'\n')
      };
    }
    if (operation.kind === 'drive.create' || operation.kind === 'drive.update') {
      const boundary = 'mrai-' + crypto.randomUUID();
      const metadata = {name:operation.name,mimeType:operation.mimeType};
      const body = '--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+
        json(metadata)+'\r\n--'+boundary+'\r\nContent-Type: '+operation.mimeType+'\r\n\r\n'+operation.content+'\r\n--'+boundary+'--';
      const updating = operation.kind === 'drive.update';
      const endpoint = updating ? '/upload/drive/v3/files/'+encodeURIComponent(operation.fileId)+'?uploadType=multipart&fields=id,name,mimeType,webViewLink' : '/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink';
      const result = await googleFetch(token,endpoint,{method:updating?'PATCH':'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body},this.fetchImpl);
      return {
        provider:'drive',action:updating?'update':'create',fileId:result.id,
        name:result.name,mimeType:result.mimeType,webViewLink:result.webViewLink,
        contentHash:await oauthStateHash(operation.content)
      };
    }
    if (operation.kind === 'drive.createFolder') {
      const metadata = {name:operation.name,mimeType:'application/vnd.google-apps.folder'};
      if (operation.parentId) metadata.parents = [operation.parentId];
      const result = await googleFetch(token,'/drive/v3/files?fields=id,name,mimeType,webViewLink',{
        method:'POST',body:json(metadata)
      },this.fetchImpl);
      return {provider:'drive',action:'createFolder',fileId:result.id,name:result.name,mimeType:result.mimeType,webViewLink:result.webViewLink};
    }
    if (operation.kind === 'drive.rename') {
      const result = await googleFetch(token,'/drive/v3/files/'+encodeURIComponent(operation.fileId)+'?fields=id,name,webViewLink',{method:'PATCH',body:json({name:operation.name})},this.fetchImpl);
      return {provider:'drive',action:'rename',fileId:result.id,name:result.name,webViewLink:result.webViewLink};
    }
    if (operation.kind === 'drive.move') {
      const current = await googleFetch(token,'/drive/v3/files/'+encodeURIComponent(operation.fileId)+'?fields=id,parents',{},this.fetchImpl);
      const params = new URLSearchParams({addParents:operation.folderId,fields:'id,name,parents,webViewLink'});
      if (current.parents?.length) params.set('removeParents',current.parents.join(','));
      const result = await googleFetch(token,'/drive/v3/files/'+encodeURIComponent(operation.fileId)+'?'+params.toString(),{method:'PATCH',body:json({})},this.fetchImpl);
      return {provider:'drive',action:'move',fileId:result.id,name:result.name,folderId:operation.folderId,webViewLink:result.webViewLink};
    }
    if (operation.kind === 'drive.share') {
      const params = new URLSearchParams({sendNotificationEmail:'true',fields:'id,type,role,emailAddress'});
      const result = await googleFetch(token,'/drive/v3/files/'+encodeURIComponent(operation.fileId)+'/permissions?'+params.toString(),{method:'POST',body:json({type:'user',role:operation.role,emailAddress:operation.emailAddress})},this.fetchImpl);
      return {provider:'drive',action:'share',fileId:operation.fileId,permissionId:result.id,emailAddress:result.emailAddress,role:result.role};
    }
    if (operation.kind === 'drive.delete') {
      await googleFetch(token,'/drive/v3/files/'+encodeURIComponent(operation.fileId),{method:'PATCH',body:json({trashed:true})},this.fetchImpl);
      return {provider:'drive',action:'delete',fileId:operation.fileId,name:operation.name};
    }
    throw new Error('GOOGLE_ACTION_NOT_SUPPORTED');
  }

  async verify(submission, context) {
    const operationKind = submission.provider;
    const operation = submission;
    const requiredScopes = operationKind === 'gmail' ? [GOOGLE_REQUIRED_SCOPES.gmail]
      : operationKind === 'calendar' ? [GOOGLE_REQUIRED_SCOPES.calendar]
      : operationKind === 'docs' || operationKind === 'drive' ? [GOOGLE_REQUIRED_SCOPES.drive] : [];
    const token = await this.oauth.getAccessToken({userId:context.userId,email:context.accountId,requiredScopes});
    if (operationKind === 'gmail') {
      const result = await googleFetch(token,`/gmail/v1/users/me/messages/${encodeURIComponent(operation.messageId)}?format=metadata`,{},this.fetchImpl);
      const labels = result.labelIds || [];
      if (operation.action === 'archive') {
        return {verified:!!result.id && !labels.includes('INBOX'),evidence:{messageId:result.id,labels}};
      }
      if (operation.action === 'trash') {
        return {verified:!!result.id && labels.includes('TRASH'),evidence:{messageId:result.id,labels}};
      }
      return {verified:!!result.id,evidence:{messageId:result.id,threadId:result.threadId}};
    }
    if (operationKind === 'calendar') {
      const calendarId = encodeURIComponent(operation.calendarId || 'primary');
      const result = await googleFetch(token,`/calendar/v3/calendars/${calendarId}/events/${encodeURIComponent(operation.eventId)}`,{},this.fetchImpl);
      return {verified:!!result.id,evidence:{eventId:result.id,htmlLink:result.htmlLink}};
    }
    if (operationKind === 'docs') {
      const result = await googleFetch(token,`/docs/v1/documents/${encodeURIComponent(operation.documentId)}`,{},this.fetchImpl);
      const actualText = extractGoogleDocsText(result.body?.content || []).join('');
      const actualHash = await oauthStateHash(actualText);
      const contentMatches = operation.expectedTextHash
        ? actualHash === operation.expectedTextHash || actualHash === operation.expectedTextWithNewlineHash
        : false;
      const titleMatches = result.title === operation.title;
      return {
        verified:!!result.documentId && titleMatches && contentMatches,
        evidence:{
          documentId:result.documentId,title:result.title,
          titleMatches,contentMatches,contentWriteStatus:operation.contentWriteStatus || 'UNKNOWN'
        }
      };
    }
    if (operationKind === 'drive' && operation.action === 'delete') {
      const result = await googleFetch(token,`/drive/v3/files/${encodeURIComponent(operation.fileId)}?fields=id,trashed`,{},this.fetchImpl);
      return {verified:result.trashed === true,evidence:{fileId:result.id,trashed:result.trashed}};
    }
    if (operationKind === 'drive') {
      const fields = operation.action === 'share' ? 'id,name,webViewLink,permissions' : 'id,name,mimeType,webViewLink,parents';
      const result = await googleFetch(token,`/drive/v3/files/${encodeURIComponent(operation.fileId)}?fields=${fields}`,{},this.fetchImpl);
      const evidence = {fileId:result.id,name:result.name,webViewLink:result.webViewLink,mimeType:result.mimeType};
      if (operation.action === 'createFolder') {
        return {verified:result.mimeType === 'application/vnd.google-apps.folder' && result.name === operation.name,evidence};
      }
      if (operation.action === 'share') {
        const match = (result.permissions || []).find(p => p.emailAddress === operation.emailAddress && p.role === operation.role);
        return {verified:!!match,evidence:{...evidence,permissionId:match?.id,emailAddress:operation.emailAddress,role:operation.role}};
      }
      if (operation.action === 'rename') {
        return {verified:!!result.id && result.name === operation.name,evidence};
      }
      if (operation.action === 'move') {
        evidence.parents = result.parents || [];
        return {verified:!!result.id && evidence.parents.includes(operation.folderId),evidence};
      }
      if (operation.action === 'create' || operation.action === 'update') {
        const metadataMatches = !!result.id && result.name === operation.name && result.mimeType === operation.mimeType;
        let contentMatches = false;
        let contentStatus = 'NOT_VERIFIED';
        if (metadataMatches && operation.contentHash) {
          const response = await this.fetchImpl(API+`/drive/v3/files/${encodeURIComponent(operation.fileId)}?alt=media`,{
            headers:{Authorization:'Bearer '+token}
          });
          if (response.ok) {
            const actual = await readGoogleResponseTextLimited(response, 5 * 1024 * 1024);
            if (actual.truncated) {
              contentStatus = 'TOO_LARGE_TO_VERIFY';
            } else {
              contentMatches = await oauthStateHash(actual.text) === operation.contentHash;
              contentStatus = contentMatches ? 'MATCH' : 'MISMATCH';
            }
          } else {
            contentStatus = 'DOWNLOAD_FAILED';
          }
        }
        evidence.contentStatus = contentStatus;
        return {verified:metadataMatches && contentMatches,evidence};
      }
      return {verified:!!result.id,evidence};
    }
    return {verified:false};
  }
}
