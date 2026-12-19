import { PaystackPaymentGateway } from './paystack.js';
import { RestaurantMenuService } from '../commerce/restaurantMenus.js';
import { assessFoodPaymentReadiness } from '../commerce/foodOrderOperations.js';

function required(value, name, max = 160) {
  const result = String(value ?? '').trim();
  if (!result || result.length > max) throw new TypeError(name + ' is required');
  return result;
}

function validCheckoutUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'checkout.paystack.com' &&
      !url.username && !url.password;
  } catch { return false; }
}

/**
 * Creates the existing restaurant/courier flat-split checkout link only.
 * The signed Paystack webhook and food settlement coordinator remain the
 * sole authorities for payment verification and order fulfilment.
 */
export class PaystackFoodCheckoutExecutionAdapter {
  constructor({ db, gateway, courierSubaccount, callbackUrl = null } = {}) {
    if (!db?.prepare || !gateway || typeof gateway.initializeFoodSplitPayment !== 'function') {
      throw new TypeError('D1 and a configured Paystack food gateway are required');
    }
    if (!/^ACCT_[A-Za-z0-9]{6,}$/.test(String(courierSubaccount || ''))) {
      throw new TypeError('A configured Paystack courier subaccount is required');
    }
    if (callbackUrl && !/^https:\/\//i.test(String(callbackUrl))) {
      throw new TypeError('The Paystack callback URL must use HTTPS');
    }
    this.orders = new RestaurantMenuService(db);
    this.gateway = gateway;
    this.courierSubaccount = courierSubaccount;
    this.callbackUrl = callbackUrl;
  }

  async prepare(input = {}, context = {}) {
    if (context.action !== 'food.checkout.initialize') {
      throw new Error('PAYSTACK_FOOD_ACTION_NOT_SUPPORTED');
    }
    const orderId = required(input.orderId, 'Order ID', 80);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)) throw new TypeError('Invalid food order ID');
    const email = required(input.email, 'Customer email', 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new TypeError('A valid customer email is required');
    }
    const customerPhone = required(context.userId, 'Customer identity', 32);
    const order = await this.orders.getCustomerOrder(orderId, customerPhone);
    if (!order) throw new Error('FOOD_ORDER_NOT_FOUND_FOR_CUSTOMER');
    const readiness = assessFoodPaymentReadiness(order, {
      courierSubaccount: this.courierSubaccount
    });
    if (readiness.code !== 'READY_TO_CLAIM') {
      const error = new Error('FOOD_PAYMENT_NOT_READY:' + readiness.code);
      error.code = 'FOOD_PAYMENT_NOT_READY';
      throw error;
    }
    const reference = 'mrai-food-' + orderId;
    const foodSubtotalCents = Number(order.item_price_cents);
    const courierCostCents = Number(order.courier_amount_cents);
    const amountCents = Number(order.customer_total_cents);
    const courierMarginCents = amountCents - foodSubtotalCents - courierCostCents;
    if (!Number.isSafeInteger(courierMarginCents) || courierMarginCents < 0 ||
        foodSubtotalCents !== readiness.expectedRestaurantShareCents ||
        courierCostCents !== readiness.expectedCourierShareCents ||
        courierMarginCents !== readiness.expectedPlatformShareCents ||
        foodSubtotalCents + courierCostCents + courierMarginCents !== amountCents) {
      throw new Error('FOOD_PAYMENT_SPLIT_DOES_NOT_MATCH_PERSISTED_ORDER');
    }
    return {
      preview: {
        provider: 'Paystack',
        action: 'Create food-order checkout link',
        orderId,
        restaurant: String(order.restaurant_name || 'Restaurant').slice(0, 120),
        amountCents,
        currency: 'ZAR',
        restaurantShareCents: foodSubtotalCents,
        courierShareCents: courierCostCents,
        mrAIPlatformShareCents: courierMarginCents,
        reference,
        notice: 'This creates a checkout link only. No payment has been made. Paystack must confirm the charge and exact split through its signed webhook before the order is fulfilled.'
      },
      operation: {
        kind: 'paystack.food_checkout',
        orderId, customerPhone, email, reference,
        foodSubtotalCents, courierCostCents, courierMarginCents,
        restaurantSubaccount: readiness.restaurantSubaccount,
        courierSubaccount: readiness.courierSubaccount,
        amountCents
      }
    };
  }

  async execute(operation) {
    if (operation?.kind !== 'paystack.food_checkout') {
      throw new Error('PAYSTACK_FOOD_OPERATION_NOT_SUPPORTED');
    }
    const claimed = await this.orders.claimPaymentInitialization({
      orderId: operation.orderId,
      customerPhone: operation.customerPhone,
      email: operation.email,
      reference: operation.reference,
      restaurantSubaccount: operation.restaurantSubaccount,
      courierSubaccount: operation.courierSubaccount,
      expectedRestaurantShareCents: operation.foodSubtotalCents,
      expectedCourierShareCents: operation.courierCostCents,
      expectedPlatformShareCents: operation.courierMarginCents
    });
    if (!claimed) {
      const error = new Error('FOOD_PAYMENT_INITIALIZATION_CLAIM_NOT_ACQUIRED');
      error.code = 'FOOD_PAYMENT_INITIALIZATION_CLAIM_NOT_ACQUIRED';
      throw error;
    }
    let initialized;
    try {
      initialized = await this.gateway.initializeFoodSplitPayment({
        email: operation.email,
        reference: operation.reference,
        foodSubtotalCents: operation.foodSubtotalCents,
        courierCostCents: operation.courierCostCents,
        courierMarginCents: operation.courierMarginCents,
        restaurantSubaccount: operation.restaurantSubaccount,
        courierSubaccount: operation.courierSubaccount,
        callbackUrl: this.callbackUrl || undefined,
        metadata: { order_id: operation.orderId, order_type: 'FOOD_DELIVERY' }
      });
    } catch (error) {
      await this.orders.markPaymentInitializationUncertain(operation.orderId);
      const uncertain = new Error('PAYSTACK_FOOD_INITIALIZATION_OUTCOME_UNCERTAIN');
      uncertain.code = 'PAYSTACK_FOOD_INITIALIZATION_OUTCOME_UNCERTAIN';
      throw uncertain;
    }
    if (initialized?.success !== true || initialized.gateway !== 'PAYSTACK' ||
        initialized.reference !== operation.reference ||
        initialized.amountCents !== operation.amountCents ||
        initialized.status !== 'PENDING' || !validCheckoutUrl(initialized.authorizationUrl)) {
      await this.orders.markPaymentInitializationUncertain(operation.orderId);
      const error = new Error('PAYSTACK_FOOD_INITIALIZATION_ACKNOWLEDGEMENT_INVALID');
      error.code = 'PAYSTACK_FOOD_INITIALIZATION_ACKNOWLEDGEMENT_INVALID';
      throw error;
    }
    let saved = false;
    try {
      saved = await this.orders.savePaymentInitialization({
        orderId: operation.orderId,
        customerPhone: operation.customerPhone,
        email: operation.email,
        reference: operation.reference,
        authorizationUrl: initialized.authorizationUrl,
        restaurantSubaccount: operation.restaurantSubaccount,
        courierSubaccount: operation.courierSubaccount,
        expectedRestaurantShareCents: operation.foodSubtotalCents,
        expectedCourierShareCents: operation.courierCostCents,
        expectedPlatformShareCents: operation.courierMarginCents
      });
    } catch (_) {
      saved = false;
    }
    if (!saved) {
      await this.orders.markPaymentInitializationUncertain(operation.orderId, 'PAYSTACK_LINK_PERSISTENCE_UNCERTAIN');
      const error = new Error('PAYSTACK_FOOD_LINK_PERSISTENCE_UNCERTAIN');
      error.code = 'PAYSTACK_FOOD_LINK_PERSISTENCE_UNCERTAIN';
      throw error;
    }
    return {
      provider: 'paystack-food-checkout',
      orderId: operation.orderId,
      customerPhone: operation.customerPhone,
      reference: operation.reference,
      amountCents: operation.amountCents,
      currency: 'ZAR',
      authorizationUrl: initialized.authorizationUrl,
      status: 'PAYMENT_LINK_CREATED'
    };
  }

  async verify(submission) {
    const shapeValid = submission?.provider === 'paystack-food-checkout' &&
      typeof submission.orderId === 'string' && !!submission.orderId &&
      typeof submission.customerPhone === 'string' && !!submission.customerPhone &&
      typeof submission.reference === 'string' &&
      submission.reference === 'mrai-food-' + submission.orderId &&
      Number.isSafeInteger(submission.amountCents) && submission.amountCents > 0 &&
      submission.currency === 'ZAR' &&
      submission.status === 'PAYMENT_LINK_CREATED' &&
      validCheckoutUrl(submission.authorizationUrl);
    if (!shapeValid) return {
      verified: false,
      evidence: { status: 'PAYMENT_LINK_NOT_VERIFIED', paymentCompleted: false }
    };
    const order = await this.orders.getCustomerOrder(submission.orderId, submission.customerPhone);
    const verified = !!order &&
      order.payment_initialization_state === 'READY' &&
      order.status === 'PAYMENT_PENDING' &&
      order.payment_status === 'PENDING' &&
      order.payment_split_state === 'UNVERIFIED' &&
      String(order.payment_reference) === submission.reference &&
      Number(order.customer_total_cents) === submission.amountCents &&
      String(order.payment_authorization_url) === submission.authorizationUrl;
    return {
      verified,
      evidence: verified ? {
        orderId: submission.orderId,
        reference: submission.reference,
        amountCents: submission.amountCents,
        currency: 'ZAR',
        status: 'PAYMENT_LINK_CREATED',
        paymentCompleted: false,
        authorizationUrl: submission.authorizationUrl
      } : { status: 'PAYMENT_LINK_NOT_DURABLY_CONFIRMED', paymentCompleted: false }
    };
  }
}
