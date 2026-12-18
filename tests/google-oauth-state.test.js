import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { GoogleWorkspaceOAuth, GOOGLE_CAPABILITY_SCOPES, GOOGLE_REQUIRED_SCOPES } from '../src/integrations/googleWorkspace.js';

const secret = 'test-google-token-encryption-secret-long-enough-32-chars';

function memoryDb() {
  const accounts = new Map();
  const states = new Map();
  return {
    accounts, states,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('SELECT encrypted_tokens FROM mrai_google_accounts')) {
                return accounts.get(args[0] + ':' + args[1]) || null;
              }
              if (sql.includes('DELETE FROM mrai_google_oauth_states')) {
                const saved = states.get(args[0]);
                if (!saved || saved.expires_at <= args[1]) return null;
                states.delete(args[0]);
                return { user_id: saved.user_id, return_to: saved.return_to, requested_scopes: saved.requested_scopes, expires_at: saved.expires_at };
              }
              return null;
            },
            async run() {
              if (sql.includes('INSERT INTO mrai_google_oauth_states')) {
                states.set(args[0], {
                  user_id: args[1], return_to: args[2], requested_scopes: args[3], expires_at: args[4], created_at: args[5]
                });
              }
              if (sql.includes('INSERT INTO mrai_google_accounts')) {
                accounts.set(args[0] + ':' + args[1], { encrypted_tokens: args[2] });
              }
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
}

function mockGoogleFetch(calls) {
  return async (url) => {
    calls.push(String(url));
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({
        access_token: 'access-token', refresh_token: 'refresh-token',
        expires_in: 3600, scope: 'openid email'
      }), { status: 200 });
    }
    if (String(url).includes('/oauth2/v2/userinfo')) {
      return new Response(JSON.stringify({ email: 'person@example.com' }), { status: 200 });
    }
    throw new Error('Unexpected request: ' + url);
  };
}

test('Google OAuth uses a short opaque D1 state and completes the matching authorization', async () => {
  const db = memoryDb();
  const calls = [];
  const oauth = new GoogleWorkspaceOAuth({
    db, clientId: 'client-id', clientSecret: 'client-secret',
    redirectUri: 'https://example.com/api/v26/google/callback',
    encryptionKey: secret, fetchImpl: mockGoogleFetch(calls)
  });
  const authorizationUrl = await oauth.createAuthorizationUrl({
    userId: '27820000000', returnTo: 'GREEN_API', capability: 'gmail'
  });
  const parsed = new URL(authorizationUrl);
  const state = parsed.searchParams.get('state');
  assert.equal(state.length, 40);
  assert.equal(state.includes('27820000000'), false);
  assert.equal(parsed.searchParams.get('response_type'), 'code');
  const requestedScopes = new Set(parsed.searchParams.get('scope').split(' '));
  assert.deepEqual([...requestedScopes].sort(), [...GOOGLE_CAPABILITY_SCOPES.gmail].sort());
  assert.equal(requestedScopes.has(GOOGLE_REQUIRED_SCOPES.drive), false, 'Gmail consent must not request Drive access');
  assert.equal(requestedScopes.has(GOOGLE_REQUIRED_SCOPES.calendar), false, 'Gmail consent must not request Calendar access');
  assert.equal(requestedScopes.has('https://www.googleapis.com/auth/drive'), false, 'full Drive access must not be requested');
  assert.equal(requestedScopes.has('https://www.googleapis.com/auth/contacts'), false, 'unimplemented Contacts access must not be requested');
  assert.equal(requestedScopes.has('https://www.googleapis.com/auth/tasks'), false, 'unimplemented Tasks access must not be requested');
  assert.equal(parsed.searchParams.get('include_granted_scopes'), 'true', 'Google upgrades must preserve previously granted scopes');
  const stateHash = createHash('sha256').update(state).digest('hex');
  assert.equal(db.states.get(stateHash).requested_scopes, [...GOOGLE_CAPABILITY_SCOPES.gmail].sort().join(' '));
  assert.equal(db.states.has(state), false, 'raw OAuth state must not be stored in D1');
  assert.equal(db.states.get(stateHash).user_id, '27820000000');

  const linked = await oauth.completeAuthorization({ code: 'google-one-time-code', state });
  assert.deepEqual(linked, {
    userId: '27820000000', email: 'person@example.com',
    returnTo: 'GREEN_API', connected: true,
    requestedCapabilities: ['gmail'], grantedCapabilities: []
  });
  assert.ok(db.accounts.has('27820000000:person@example.com'));
  await assert.rejects(
    oauth.getAccessToken({userId:'27820000000',email:'person@example.com',requiredScopes:[GOOGLE_REQUIRED_SCOPES.drive]}),
    /GOOGLE_REQUIRED_SCOPE_NOT_GRANTED/
  );
  assert.equal(db.states.has(stateHash), false, 'hashed OAuth state must be consumed after use');
  assert.deepEqual(calls, [
    'https://oauth2.googleapis.com/token',
    'https://www.googleapis.com/oauth2/v2/userinfo'
  ]);
});

test('Google OAuth grants are isolated by requested service capability', async () => {
  const db = memoryDb();
  const oauth = new GoogleWorkspaceOAuth({
    db, clientId:'client-id', clientSecret:'client-secret',
    redirectUri:'https://example.com/api/v26/google/callback',
    encryptionKey:secret, fetchImpl:async()=>new Response('{}',{status:200})
  });
  for (const capability of ['gmail','drive','docs','calendar']) {
    const url = new URL(await oauth.createAuthorizationUrl({userId:'capability-test',capability}));
    const requested = new Set(url.searchParams.get('scope').split(' '));
    assert.deepEqual([...requested].sort(),[...GOOGLE_CAPABILITY_SCOPES[capability]].sort());
  }
  await assert.rejects(
    oauth.createAuthorizationUrl({userId:'capability-test',capability:'contacts'}),
    /GOOGLE_OAUTH_CAPABILITY_NOT_SUPPORTED/
  );
});

test('Google OAuth lets users choose multiple services or all supported Workspace services', async () => {
  const db = memoryDb();
  const oauth = new GoogleWorkspaceOAuth({
    db, clientId:'client-id', clientSecret:'client-secret',
    redirectUri:'https://example.com/api/v26/google/callback',
    encryptionKey:secret, fetchImpl:async()=>new Response('{}',{status:200})
  });
  const gmailAndDrive = new URL(await oauth.createAuthorizationUrl({
    userId:'multi-capability-test', capability:['gmail','drive','docs']
  }));
  const requested = new Set(gmailAndDrive.searchParams.get('scope').split(' '));
  const expected = new Set([
    ...GOOGLE_CAPABILITY_SCOPES.gmail,
    ...GOOGLE_CAPABILITY_SCOPES.drive,
    ...GOOGLE_CAPABILITY_SCOPES.docs
  ]);
  assert.deepEqual([...requested].sort(),[...expected].sort());
  assert.equal(requested.has(GOOGLE_REQUIRED_SCOPES.calendar),false,
    'choosing Gmail and Drive/Docs must not silently add Calendar');

  const allServices = new URL(await oauth.createAuthorizationUrl({
    userId:'all-capability-test', capability:'workspace'
  }));
  const allRequested = new Set(allServices.searchParams.get('scope').split(' '));
  const allExpected = new Set([
    ...GOOGLE_CAPABILITY_SCOPES.gmail,
    ...GOOGLE_CAPABILITY_SCOPES.drive,
    ...GOOGLE_CAPABILITY_SCOPES.calendar
  ]);
  assert.deepEqual([...allRequested].sort(),[...allExpected].sort());
  assert.equal(allRequested.has('https://www.googleapis.com/auth/drive'),false,
    'all-services opt-in must still avoid unrestricted Drive access');
  assert.equal(allRequested.has('https://www.googleapis.com/auth/contacts'),false);
  assert.equal(allRequested.has('https://www.googleapis.com/auth/tasks'),false);
});

test('adding a Google service later preserves the previously granted service scopes', async () => {
  const db = memoryDb();
  const calls = [];
  let exchange = 0;
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      exchange++;
      const body = exchange === 1
        ? {
            access_token: 'gmail-access-token',
            refresh_token: 'original-refresh-token',
            expires_in: 3600,
            scope: [...GOOGLE_CAPABILITY_SCOPES.gmail].join(' ')
          }
        : {
            access_token: 'calendar-access-token',
            expires_in: 3600
            // Simulate a provider response without an explicit scope field.
          };
      return new Response(JSON.stringify(body), { status: 200 });
    }
    if (String(url).includes('/oauth2/v2/userinfo')) {
      return new Response(JSON.stringify({ email: 'person@example.com' }), { status: 200 });
    }
    throw new Error('Unexpected request: ' + url);
  };
  const oauth = new GoogleWorkspaceOAuth({
    db, clientId: 'client-id', clientSecret: 'client-secret',
    redirectUri: 'https://example.com/api/v26/google/callback',
    encryptionKey: secret, fetchImpl
  });

  const gmailUrl = new URL(await oauth.createAuthorizationUrl({
    userId: 'incremental-user', capability: 'gmail'
  }));
  const gmailLinked = await oauth.completeAuthorization({
    code: 'gmail-code', state: gmailUrl.searchParams.get('state')
  });
  assert.deepEqual(gmailLinked.grantedCapabilities, ['gmail']);

  const calendarUrl = new URL(await oauth.createAuthorizationUrl({
    userId: 'incremental-user', capability: 'calendar'
  }));
  assert.equal(calendarUrl.searchParams.get('include_granted_scopes'), 'true');
  const calendarLinked = await oauth.completeAuthorization({
    code: 'calendar-code', state: calendarUrl.searchParams.get('state')
  });
  assert.deepEqual(new Set(calendarLinked.grantedCapabilities), new Set(['gmail', 'calendar']));

  await assert.doesNotReject(oauth.getAccessToken({
    userId: 'incremental-user', email: 'person@example.com',
    requiredScopes: [GOOGLE_REQUIRED_SCOPES.gmail]
  }), 'the original Gmail permission must remain available');
  await assert.doesNotReject(oauth.getAccessToken({
    userId: 'incremental-user', email: 'person@example.com',
    requiredScopes: [GOOGLE_REQUIRED_SCOPES.calendar]
  }), 'the newly granted Calendar permission must be available');
  assert.equal(exchange, 2);
});

test('Google OAuth rejects altered or missing state before contacting Google', async () => {
  const db = memoryDb();
  let requests = 0;
  const oauth = new GoogleWorkspaceOAuth({
    db, clientId: 'client-id', clientSecret: 'client-secret',
    redirectUri: 'https://example.com/api/v26/google/callback',
    encryptionKey: secret,
    fetchImpl: async () => { requests++; throw new Error('Must not call Google'); }
  });
  const authorizationUrl = await oauth.createAuthorizationUrl({ userId: '27820000000' });
  const state = new URL(authorizationUrl).searchParams.get('state');
  const altered = state.slice(0, -1) + (state.endsWith('A') ? 'B' : 'A');
  await assert.rejects(
    oauth.completeAuthorization({ code: 'code', state: altered }),
    /GOOGLE_OAUTH_STATE_NOT_FOUND/
  );
  await assert.rejects(
    oauth.completeAuthorization({ code: 'code', state: '' }),
    /GOOGLE_OAUTH_STATE_MISSING/
  );
  assert.equal(requests, 0);
});


test('Google OAuth invokes an injected fetch implementation with the Worker global receiver', async () => {
  const db = memoryDb();
  const calls = [];
  async function receiverSensitiveFetch(url) {
    assert.equal(this, globalThis, 'fetch must be called with the global receiver');
    calls.push(String(url));
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({
        access_token: 'access-token', refresh_token: 'refresh-token', expires_in: 3600
      }), { status: 200 });
    }
    if (String(url).includes('/oauth2/v2/userinfo')) {
      return new Response(JSON.stringify({ email: 'person@example.com' }), { status: 200 });
    }
    throw new Error('Unexpected request');
  }
  const oauth = new GoogleWorkspaceOAuth({
    db, clientId: 'client-id', clientSecret: 'client-secret',
    redirectUri: 'https://example.com/api/v26/google/callback',
    encryptionKey: secret, fetchImpl: receiverSensitiveFetch
  });
  const authorizationUrl = await oauth.createAuthorizationUrl({ userId: 'test-user', capability:'drive' });
  const state = new URL(authorizationUrl).searchParams.get('state');
  const result = await oauth.completeAuthorization({ code: 'test-code', state });
  assert.equal(result.connected, true);
  assert.deepEqual(result.requestedCapabilities,['drive']);
  assert.deepEqual(result.grantedCapabilities,['drive']);
  await assert.doesNotReject(oauth.getAccessToken({userId:'test-user',email:'person@example.com',requiredScopes:[GOOGLE_REQUIRED_SCOPES.drive]}));
  assert.deepEqual(calls, [
    'https://oauth2.googleapis.com/token',
    'https://www.googleapis.com/oauth2/v2/userinfo'
  ]);
});
