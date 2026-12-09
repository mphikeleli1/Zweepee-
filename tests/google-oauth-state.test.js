import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleWorkspaceOAuth } from '../src/integrations/googleWorkspace.js';

const secret = 'test-google-token-encryption-secret-long-enough-32-chars';

function memoryDb() {
  const accounts = new Map();
  return {
    accounts,
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('SELECT encrypted_tokens FROM mrai_google_accounts')) {
                return accounts.get(args[0] + ':' + args[1]) || null;
              }
              return null;
            },
            async run() {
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

test('Google OAuth state is encrypted and completes without a D1 state round-trip', async () => {
  const db = memoryDb();
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push(String(url));
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({
        access_token: 'access-token',
        refresh_token: 'refresh-token',
        expires_in: 3600,
        scope: 'openid email'
      }), { status: 200 });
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

  const authorizationUrl = await oauth.createAuthorizationUrl({
    userId: '27820000000', returnTo: 'GREEN_API'
  });
  const parsed = new URL(authorizationUrl);
  const state = parsed.searchParams.get('state');
  assert.ok(state);
  assert.equal(state.includes('27820000000'), false);
  assert.equal(parsed.searchParams.get('response_type'), 'code');

  const linked = await oauth.completeAuthorization({ code: 'google-one-time-code', state });
  assert.deepEqual(linked, {
    userId: '27820000000', email: 'person@example.com',
    returnTo: 'GREEN_API', connected: true
  });
  assert.ok(db.accounts.has('27820000000:person@example.com'));
  assert.deepEqual(calls, [
    'https://oauth2.googleapis.com/token',
    'https://www.googleapis.com/oauth2/v2/userinfo'
  ]);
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
    /GOOGLE_OAUTH_STATE_INVALID/
  );
  await assert.rejects(
    oauth.completeAuthorization({ code: 'code', state: '' }),
    /GOOGLE_OAUTH_STATE_MISSING/
  );
  assert.equal(requests, 0);
});
