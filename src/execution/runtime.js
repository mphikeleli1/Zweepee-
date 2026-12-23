import { ConnectorRegistry, ExecutionService } from './index.js';
import { D1ExecutionStore } from './d1Store.js';
import { GoogleWorkspaceOAuth, GoogleWorkspaceAdapter } from '../integrations/googleWorkspace.js';
import { createSubmissionPartnerAdapters, SA_GOVERNMENT_SUBMISSION_PARTNER_PROVIDER } from '../commerce/submissionPartnerAdapter.js';
import { AgentSelfAwareness } from '../agents/selfAwareness.js';

/**
 * Build the per-request universal execution runtime from Cloudflare bindings.
 * OAuth is registered only when all required secrets are present.
 */
export function createUniversalExecutionRuntime(env) {
  if (!env?.DB?.prepare) return { registry: new ConnectorRegistry(), service: null, googleOAuth: null };
  const registry = new ConnectorRegistry();
  let googleOAuth = null;
  const partnerAdapters = createSubmissionPartnerAdapters(env);
  const governmentSubmissionPartner = partnerAdapters[SA_GOVERNMENT_SUBMISSION_PARTNER_PROVIDER];
  if (governmentSubmissionPartner) {
    registry.register({
      provider: SA_GOVERNMENT_SUBMISSION_PARTNER_PROVIDER,
      domains: ['applications', 'forms'],
      adapter: governmentSubmissionPartner
    });
  }
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET &&
      env.GOOGLE_OAUTH_REDIRECT_URI && env.GOOGLE_TOKEN_ENCRYPTION_KEY && env.EXECUTION_DATA_ENCRYPTION_KEY) {
    googleOAuth = new GoogleWorkspaceOAuth({
      db: env.DB,
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI,
      encryptionKey: env.GOOGLE_TOKEN_ENCRYPTION_KEY
    });
    registry.register({
      provider: 'google-workspace',
      domains: ['email','calendar','documents'],
      adapter: new GoogleWorkspaceAdapter({ oauth: googleOAuth })
    });
  }
  return {
    registry,
    service: env.EXECUTION_DATA_ENCRYPTION_KEY
      ? new ExecutionService({
        registry,
        store: new D1ExecutionStore(env.DB, env.EXECUTION_DATA_ENCRYPTION_KEY),
        outcomeObserver: new AgentSelfAwareness(env.DB)
      })
      : null,
    googleOAuth
  };
}
