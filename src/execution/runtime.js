import { ConnectorRegistry, ExecutionService } from './index.js';
import { D1ExecutionStore } from './d1Store.js';
import { GoogleWorkspaceOAuth, GoogleWorkspaceAdapter } from '../integrations/googleWorkspace.js';
import { PayShapPaymentGateway } from '../payments/payshap.js';
import { StitchPaymentExecutionAdapter } from '../payments/stitchPaymentExecutionAdapter.js';
import { PaystackPaymentGateway } from '../payments/paystack.js';
import { PaystackFoodCheckoutExecutionAdapter } from '../payments/paystackFoodCheckoutExecutionAdapter.js';

/**
 * Build the per-request universal execution runtime from Cloudflare bindings.
 * OAuth is registered only when all required secrets are present.
 */
export function createUniversalExecutionRuntime(env) {
  if (!env?.DB?.prepare) return { registry: new ConnectorRegistry(), service: null, googleOAuth: null };
  const registry = new ConnectorRegistry();
  let googleOAuth = null;
  let stitchPayments = null;
  let paystackFoodCheckout = null;
  if (env.STITCH_CLIENT_ID && env.STITCH_CLIENT_SECRET &&
      env.STITCH_MERCHANT_ID && env.EXECUTION_DATA_ENCRYPTION_KEY) {
    const gateway = new PayShapPaymentGateway(
      env.STITCH_CLIENT_ID,
      env.STITCH_CLIENT_SECRET,
      globalThis.fetch,
      env.STITCH_MERCHANT_ID
    );
    stitchPayments = new StitchPaymentExecutionAdapter({ gateway });
    registry.register({
      provider: 'stitch-payshap',
      domains: ['commerce'],
      adapter: stitchPayments
    });
  }
  if (env.PAYSTACK_SECRET_KEY && env.PAYSTACK_FOOD_COURIER_SUBACCOUNT_CODE &&
      env.EXECUTION_DATA_ENCRYPTION_KEY) {
    paystackFoodCheckout = new PaystackFoodCheckoutExecutionAdapter({
      db: env.DB,
      gateway: new PaystackPaymentGateway(env.PAYSTACK_SECRET_KEY),
      courierSubaccount: env.PAYSTACK_FOOD_COURIER_SUBACCOUNT_CODE,
      callbackUrl: env.PAYSTACK_FOOD_CALLBACK_URL || null
    });
    registry.register({
      provider: 'paystack-food',
      domains: ['commerce'],
      adapter: paystackFoodCheckout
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
      ? new ExecutionService({ registry, store: new D1ExecutionStore(env.DB, env.EXECUTION_DATA_ENCRYPTION_KEY) })
      : null,
    googleOAuth,
    stitchPayments,
    paystackFoodCheckout
  };
}
