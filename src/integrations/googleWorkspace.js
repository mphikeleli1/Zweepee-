import { buildGmailRawMessage } from './gmail.js';

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com';
const SCOPES = [
  'openid','email','profile',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/documents'
];
const json = (value) => JSON.stringify(value);
const now = () => Math.floor(Date.now() / 1000);
const b64 = (bytes) => {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
};
const unb64 = (value) => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));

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
function need(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(label + ' is required');
  return value.trim();
}
async function googleFetch(accessToken, path, options = {}, fetchImpl = fetch) {
  const response = await fetchImpl(API + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + accessToken, ...(options.body ? {'Content-Type':'application/json'} : {}), ...(options.headers || {}) }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error?.message || 'Google API request failed.');
    error.status = response.status;
    throw error;
  }
  return payload;
}

/**
 * OAuth state and tokens are stored in D1. State is consumed atomically with
 * DELETE ... RETURNING. Tokens are AES-GCM encrypted using a Worker secret.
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
    this.secret = secret; this.fetchImpl = fetchImpl;
  }

  async createAuthorizationUrl({ userId, returnTo = 'whatsapp' }) {
    userId = need(userId,'userId');
    const state = b64(crypto.getRandomValues(new Uint8Array(32)));
    const expires = now() + 600;
    const fingerprint = await oauthStateFingerprint(state);
    const createdAt = now();
    console.log('[google-oauth] create-start', JSON.stringify({
      fingerprint, userFingerprint: await oauthStateFingerprint(userId),
      returnTo: String(returnTo).slice(0, 40), expiresAt: expires,
      createdAt, dbAvailable: !!this.db?.prepare
    }));
    let insertResult;
    try {
      insertResult = await this.db.prepare(
        'INSERT INTO mrai_google_oauth_states (state,user_id,return_to,expires_at,created_at) VALUES (?,?,?,?,?)'
      ).bind(state,userId,String(returnTo).slice(0,80),expires,createdAt).run();
      console.log('[google-oauth] create-insert-ok', JSON.stringify({
        fingerprint, changes: Number(insertResult?.meta?.changes ?? -1),
        lastRowId: Number(insertResult?.meta?.last_row_id ?? -1)
      }));
    } catch (error) {
      console.error('[google-oauth] create-insert-error', JSON.stringify({
        fingerprint, name: error?.name || 'Error',
        message: String(error?.message || 'unknown').slice(0, 180)
      }));
      throw error;
    }
    let verifiedState;
    try {
      verifiedState = await this.db.prepare(
        'SELECT state,user_id,return_to,expires_at,created_at FROM mrai_google_oauth_states WHERE state = ?'
      ).bind(state).first();
      console.log('[google-oauth] create-readback', JSON.stringify({
        fingerprint, readable: !!verifiedState,
        userMatches: verifiedState?.user_id === userId,
        returnToMatches: verifiedState?.return_to === String(returnTo).slice(0,80),
        expiresAt: Number(verifiedState?.expires_at ?? -1),
        createdAt: Number(verifiedState?.created_at ?? -1)
      }));
    } catch (error) {
      console.error('[google-oauth] create-readback-error', JSON.stringify({
        fingerprint, name: error?.name || 'Error',
        message: String(error?.message || 'unknown').slice(0, 180)
      }));
      throw error;
    }
    if (!verifiedState) throw new Error('GOOGLE_OAUTH_STATE_INSERT_NOT_READABLE');
    const url = new URL(GOOGLE_AUTH);
    url.searchParams.set('client_id',this.clientId);
    url.searchParams.set('redirect_uri',this.redirectUri);
    url.searchParams.set('response_type','code');
    url.searchParams.set('scope',SCOPES.join(' '));
    url.searchParams.set('access_type','offline');
    url.searchParams.set('prompt','consent');
    url.searchParams.set('include_granted_scopes','true');
    url.searchParams.set('state',state);
    return url.toString();
  }

  async completeAuthorization({ code, state }) {
    code = need(code,'OAuth code');
    if (typeof state !== 'string' || !state.trim()) throw new Error('GOOGLE_OAUTH_STATE_MISSING');
    state = state.trim();
    const savedState = await this.db.prepare(
      'SELECT user_id, return_to, expires_at FROM mrai_google_oauth_states WHERE state = ?'
    ).bind(state).first();
    const fingerprint = await oauthStateFingerprint(state);
    if (!savedState) {
      let stateCount = null;
      let recentRows = [];
      try {
        stateCount = await this.db.prepare('SELECT COUNT(*) AS count FROM mrai_google_oauth_states').first();
        recentRows = await this.db.prepare(
          'SELECT state,user_id,return_to,expires_at,created_at FROM mrai_google_oauth_states ORDER BY created_at DESC LIMIT 25'
        ).all();
      } catch (error) {
        console.error('[google-oauth] state-diagnostics-query-error', JSON.stringify({
          fingerprint, name: error?.name || 'Error',
          message: String(error?.message || 'unknown').slice(0, 180)
        }));
      }
      const recent = [];
      for (const row of (recentRows?.results || [])) {
        recent.push({
          fingerprint: await oauthStateFingerprint(row.state),
          userFingerprint: await oauthStateFingerprint(row.user_id),
          returnTo: String(row.return_to || '').slice(0, 40),
          expiresAt: Number(row.expires_at || -1),
          createdAt: Number(row.created_at || -1),
          expired: Number(row.expires_at || 0) <= now()
        });
      }
      console.error('[google-oauth] state-not-found', JSON.stringify({
        fingerprint, callbackAt: now(),
        totalPendingStates: Number(stateCount?.count ?? -1),
        recentPendingStates: recent
      }));
      throw new Error('GOOGLE_OAUTH_STATE_NOT_FOUND');
    }
    console.log('[google-oauth] state-found', JSON.stringify({
      fingerprint, userFingerprint: await oauthStateFingerprint(savedState.user_id),
      returnTo: String(savedState.return_to || '').slice(0, 40),
      expiresAt: Number(savedState.expires_at || -1),
      expired: Number(savedState.expires_at || 0) <= now()
    }));
    if (Number(savedState.expires_at) <= now()) {
      await this.db.prepare('DELETE FROM mrai_google_oauth_states WHERE state = ?').bind(state).run();
      throw new Error('GOOGLE_OAUTH_STATE_EXPIRED');
    }
    const consumed = await this.db.prepare(
      'DELETE FROM mrai_google_oauth_states WHERE state = ? AND expires_at > ? RETURNING user_id, return_to'
    ).bind(state,now()).first();
    if (!consumed) throw new Error('GOOGLE_OAUTH_STATE_ALREADY_USED');
    const response = await this.fetchImpl(GOOGLE_TOKEN, {
      method:'POST',
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({
        code,client_id:this.clientId,client_secret:this.clientSecret,
        redirect_uri:this.redirectUri,grant_type:'authorization_code'
      })
    });
    const tokens = await response.json().catch(() => ({}));
    if (!response.ok || !tokens.access_token) { const reason = String(tokens.error || response.status || 'UNKNOWN').toUpperCase().replace(/[^A-Z0-9_]/g,'_').slice(0,48); throw new Error(`GOOGLE_TOKEN_EXCHANGE_FAILED_${reason}`); }
    const profile = await googleFetch(tokens.access_token,'/oauth2/v2/userinfo',{},this.fetchImpl);
    const email = need(profile.email,'Google account email').toLowerCase();
    const existing = await this.db.prepare(
      'SELECT encrypted_tokens FROM mrai_google_accounts WHERE user_id = ? AND email = ?'
    ).bind(consumed.user_id,email).first();
    const oldTokens = existing?.encrypted_tokens ? await decrypt(existing.encrypted_tokens,this.secret) : {};
    const stored = {
      access_token:tokens.access_token,
      refresh_token:tokens.refresh_token || oldTokens.refresh_token || null,
      token_type:tokens.token_type || 'Bearer',
      scope:tokens.scope || SCOPES.join(' '),
      expiry:now() + Number(tokens.expires_in || 3600),
      email
    };
    if (!stored.refresh_token) throw new Error('GOOGLE_REFRESH_TOKEN_NOT_GRANTED_RECONNECT_REQUIRED');
    const encrypted = await encrypt(stored,this.secret);
    await this.db.prepare(`
      INSERT INTO mrai_google_accounts (user_id,email,encrypted_tokens,updated_at)
      VALUES (?,?,?,?)
      ON CONFLICT(user_id,email) DO UPDATE SET encrypted_tokens=excluded.encrypted_tokens,updated_at=excluded.updated_at
    `).bind(consumed.user_id,email,encrypted,now()).run();
    return { userId:consumed.user_id,email,returnTo:consumed.return_to,connected:true };
  }

  async getAccessToken({ userId, email }) {
    const row = await this.db.prepare(
      'SELECT encrypted_tokens FROM mrai_google_accounts WHERE user_id = ? AND email = ?'
    ).bind(need(userId,'userId'),need(email,'Google account email').toLowerCase()).first();
    if (!row) throw new Error('GOOGLE_ACCOUNT_NOT_CONNECTED');
    const tokens = await decrypt(row.encrypted_tokens,this.secret);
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
    await this.db.prepare(
      'UPDATE mrai_google_accounts SET encrypted_tokens = ?, updated_at = ? WHERE user_id = ? AND email = ?'
    ).bind(await encrypt(updated,this.secret),now(),userId,email.toLowerCase()).run();
    return updated.access_token;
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
      await this.fetchImpl('https://oauth2.googleapis.com/revoke?token='+encodeURIComponent(tokens.refresh_token || tokens.access_token),{method:'POST'});
    }
    await this.db.prepare('DELETE FROM mrai_google_accounts WHERE user_id = ? AND email = ?')
      .bind(userId,email.toLowerCase()).run();
    return true;
  }
}

/** Provider adapter for approved Google Workspace actions. */
export class GoogleWorkspaceAdapter {
  constructor({ oauth, fetchImpl = fetch }) { this.oauth = oauth; this.fetchImpl = fetchImpl; }

  async prepare(input, context) {
    const action = context.action;
    if (action === 'gmail.send') {
      const message = input.message || {};
      const preview = { service:'Gmail',action:'Send email',to:message.to,cc:message.cc||[],subject:message.subject,body:message.text };
      const raw = buildGmailRawMessage(message);
      return {preview,operation:{kind:'gmail.send',email:need(input.email,'Connected Gmail address'),raw}};
    }
    if (action === 'calendar.create') {
      const event = input.event || {};
      need(event.summary,'Event title'); need(event.start?.dateTime || event.start?.date,'Event start');
      need(event.end?.dateTime || event.end?.date,'Event end');
      const preview = {service:'Google Calendar',action:'Create event',title:event.summary,start:event.start,end:event.end,attendees:event.attendees||[]};
      return {preview,operation:{kind:'calendar.create',calendarId:input.calendarId||'primary',email:need(input.email,'Connected Google address'),event}};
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
    throw new Error('GOOGLE_ACTION_NOT_SUPPORTED');
  }

  async execute(operation, context) {
    const token = await this.oauth.getAccessToken({userId:context.userId,email:operation.email});
    if (operation.kind === 'gmail.send') {
      const result = await googleFetch(token,'/gmail/v1/users/me/messages/send',{
        method:'POST',body:json({raw:operation.raw})
      },this.fetchImpl);
      return {provider:'gmail',messageId:result.id,threadId:result.threadId};
    }
    if (operation.kind === 'calendar.create') {
      const id = encodeURIComponent(operation.calendarId);
      const result = await googleFetch(token,`/calendar/v3/calendars/${id}/events`,{
        method:'POST',body:json(operation.event)
      },this.fetchImpl);
      return {provider:'calendar',eventId:result.id,calendarId:operation.calendarId,htmlLink:result.htmlLink};
    }
    if (operation.kind === 'docs.create') {
      const doc = await googleFetch(token,'/docs/v1/documents',{
        method:'POST',body:json({title:operation.title})
      },this.fetchImpl);
      if (operation.text) await googleFetch(token,`/docs/v1/documents/${encodeURIComponent(doc.documentId)}:batchUpdate`,{
        method:'POST',body:json({requests:[{insertText:{location:{index:1},text:operation.text}}]})
      },this.fetchImpl);
      return {provider:'docs',documentId:doc.documentId,title:doc.title};
    }
    if (operation.kind === 'drive.create') {
      const boundary = 'mrai-' + crypto.randomUUID();
      const body = '--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+
        json({name:operation.name,mimeType:operation.mimeType})+'\r\n--'+boundary+
        '\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n'+operation.content+'\r\n--'+boundary+'--';
      const result = await googleFetch(token,'/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink',{
        method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body
      },this.fetchImpl);
      return {provider:'drive',fileId:result.id,name:result.name,mimeType:result.mimeType,webViewLink:result.webViewLink};
    }
    throw new Error('GOOGLE_ACTION_NOT_SUPPORTED');
  }

  async verify(submission, context) {
    const operationKind = submission.provider;
    const operation = submission;
    const token = await this.oauth.getAccessToken({userId:context.userId,email:context.accountId});
    if (operationKind === 'gmail') {
      const result = await googleFetch(token,`/gmail/v1/users/me/messages/${encodeURIComponent(operation.messageId)}?format=metadata`,{},this.fetchImpl);
      return {verified:!!result.id,evidence:{messageId:result.id,threadId:result.threadId}};
    }
    if (operationKind === 'calendar') {
      const calendarId = encodeURIComponent(operation.calendarId || 'primary');
      const result = await googleFetch(token,`/calendar/v3/calendars/${calendarId}/events/${encodeURIComponent(operation.eventId)}`,{},this.fetchImpl);
      return {verified:!!result.id,evidence:{eventId:result.id,htmlLink:result.htmlLink}};
    }
    if (operationKind === 'docs') {
      const result = await googleFetch(token,`/docs/v1/documents/${encodeURIComponent(operation.documentId)}`,{},this.fetchImpl);
      return {verified:!!result.documentId,evidence:{documentId:result.documentId,title:result.title}};
    }
    if (operationKind === 'drive') {
      const result = await googleFetch(token,`/drive/v3/files/${encodeURIComponent(operation.fileId)}?fields=id,name,webViewLink`,{},this.fetchImpl);
      return {verified:!!result.id,evidence:{fileId:result.id,name:result.name,webViewLink:result.webViewLink}};
    }
    return {verified:false};
  }
}
