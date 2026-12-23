import { PayFastPaymentGateway } from '../../payments/payfast.js';

const validEmail = value => typeof value === 'string' && value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validReference = value => typeof value === 'string' &&
  /^[A-Za-z0-9._:-]{8,160}$/.test(value);
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const fromB64url = value => Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
const hmac = async (secret, value) => {
  const key = await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),
    {name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  return new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(value)));
};
const escapeHtml = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function createPayFastUniversalMerchantPaymentAdapter({
  env, fetchImpl=globalThis.fetch, now=()=>Date.now()
}={}) {
  const gateway=new PayFastPaymentGateway(env?.PAYFAST_MERCHANT_ID,env?.PAYFAST_MERCHANT_KEY,
    env?.PAYFAST_PASSPHRASE,{sandbox:env?.PAYFAST_SANDBOX==='true',fetchImpl,now,
      notifyUrl:env?.PAYFAST_NOTIFY_URL,returnUrl:env?.PAYFAST_RETURN_URL,cancelUrl:env?.PAYFAST_CANCEL_URL});
  const handoffSecret=String(env?.PAYFAST_HANDOFF_SECRET||'');
  const baseUrl=String(env?.PAYFAST_CHECKOUT_BASE_URL||'').replace(/\/$/,'');
  let verifiedNotification=null;

  async function issueHandoffToken(reference,expiresAt) {
    if(!handoffSecret||handoffSecret.length<32||!/^https:\/\//.test(baseUrl)) {
      throw new Error('PAYFAST_HOSTED_HANDOFF_NOT_CONFIGURED');
    }
    const payload=b64url(new TextEncoder().encode(JSON.stringify({r:reference,e:expiresAt})));
    return payload+'.'+b64url(await hmac(handoffSecret,payload));
  }
  async function verifyHandoffToken(token) {
    if(!handoffSecret||typeof token!=='string'||token.length>1024) return null;
    const [payload,signature,...extra]=token.split('.');
    if(!payload||!signature||extra.length) return null;
    const expected=await hmac(handoffSecret,payload);
    const supplied=fromB64url(signature);
    let diff=expected.length^supplied.length;
    for(let i=0;i<Math.min(expected.length,supplied.length);i++) diff|=expected[i]^supplied[i];
    if(diff!==0) return null;
    let data;
    try{data=JSON.parse(new TextDecoder().decode(fromB64url(payload)));}catch{return null;}
    if(!validReference(data.r)||!Number.isSafeInteger(data.e)||data.e<=now()) return null;
    return data;
  }

  return Object.freeze({
    providerId:'PAYFAST',
    async createSession({idempotencyKey,orderId,actorId,amountCents,currency,customerEmail,merchantName,description}={}) {
      if(!gateway.merchantId||!gateway.merchantKey||!gateway.passphrase||
         !validReference(orderId)||!validReference(actorId)||!validEmail(customerEmail)||
         !Number.isSafeInteger(amountCents)||amountCents<500||currency!=='ZAR'||
         !String(idempotencyKey||'').trim()||!/^https:\/\//.test(gateway.notifyUrl)||
         !/^https:\/\//.test(gateway.returnUrl)||!/^https:\/\//.test(gateway.cancelUrl)) throw new TypeError('PAYFAST_MERCHANT_CHECKOUT_INPUT_INVALID');
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(String(idempotencyKey)));
      const reference='MRAI'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').slice(0,56);
      const expiresAt=now()+30*60*1000;
      const token=await issueHandoffToken(reference,expiresAt);
      return {success:true,provider:'PAYFAST',reference,
        checkoutUrl:baseUrl+'/api/v25/payments/payfast/checkout?token='+encodeURIComponent(token),
        amountCents,currency:'ZAR',expiresAt};
    },
    async lookupSession({reference}={}) {
      if(reference) return {found:false,definitive:false};
      return {found:false,definitive:true};
    },
    async verifyNotification({rawPayload}={}) {
      let params;
      try{params=Object.fromEntries(new URLSearchParams(String(rawPayload||'')));}catch{return false;}
      if(!validReference(params.m_payment_id)||params.payment_status!=='COMPLETE'||
         params.merchant_id!==String(env?.PAYFAST_MERCHANT_ID||'')) return false;
      const valid=await gateway.verifyInstantTransaction(params);
      if(!valid) return false;
      verifiedNotification=params;
      return true;
    },
    async lookupPayment({reference}={}) {
      const p=verifiedNotification;
      if(!p||p.m_payment_id!==reference) throw new Error('PAYFAST_VERIFIED_ITN_NOT_AVAILABLE');
      const amount=Number(p.amount_gross);
      if(!Number.isFinite(amount)||Math.round(amount*100)<=0) throw new Error('PAYFAST_ITN_AMOUNT_INVALID');
      return {success:true,provider:'PAYFAST',reference,status:'PAID',
        amountCents:Math.round(amount*100),currency:'ZAR',
        transactionId:String(p.pf_payment_id||''),
        orderHint:validReference(p.custom_str1)&&validReference(p.custom_str2)
          ? {order_id:p.custom_str1,actor_id:p.custom_str2}:null};
    },
    async createRefund({paymentTransactionId,refundReference,amountCents,expectedPaymentAmountCents}={}) {
      if(!/^[0-9]{1,20}$/.test(String(paymentTransactionId||''))||
         !validReference(refundReference)||
         !Number.isSafeInteger(expectedPaymentAmountCents)||expectedPaymentAmountCents<=0||
         !Number.isSafeInteger(amountCents)||amountCents<=0||amountCents>expectedPaymentAmountCents) {
        throw new Error('PAYFAST_REFUND_INPUT_INVALID');
      }
      // PayFast's refund API has no documented mrAI refund-reference or
      // idempotency field. A payment ID alone cannot prove whether this exact
      // refund was already submitted, so never issue a potentially duplicate POST.
      throw new Error('PAYFAST_REFUND_TRACEABILITY_REQUIRED');
    },
    async lookupRefund({paymentTransactionId}={}) {
      if(!/^[0-9]{1,20}$/.test(String(paymentTransactionId||''))) {
        throw new Error('PAYFAST_REFUND_PAYMENT_ID_REQUIRED');
      }
      // The PayFast history endpoint exposes transactions but not a unique
      // mapping to mrAI's refund reference. It is not definitive reconciliation.
      throw new Error('PAYFAST_REFUND_TRACEABILITY_REQUIRED');
    },
    async verifyHandoffToken(token){return verifyHandoffToken(token);},
    async renderHostedCheckout({token,order}={}) {
      const verified=await verifyHandoffToken(token);
      if(!verified||!order||order.payment_provider!=='PAYFAST'||
         order.payment_reference!==verified.r||order.payment_status!=='PENDING'||
         Number(order.payment_expires_at)!==verified.e||Number(order.payment_expires_at)<=now()||
         !validEmail(order.customer_email)||!Number.isSafeInteger(Number(order.customer_total_cents))) {
        return new Response('This payment link is invalid or expired.',{status:410,headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}});
      }
      const fields={merchant_id:gateway.merchantId,
        return_url:gateway.returnUrl,cancel_url:gateway.cancelUrl,notify_url:gateway.notifyUrl,
        email_address:order.customer_email,m_payment_id:verified.r,
        amount:(Number(order.customer_total_cents)/100).toFixed(2),
        item_name:String(order.merchant_name||'mrAI merchant order').slice(0,100),
        custom_str1:order.order_id,custom_str2:order.actor_id};
      for(const key of Object.keys(fields)) if(!fields[key]) delete fields[key];
      fields.signature=gateway.generateCheckoutSignature(fields);
      const inputs=Object.entries(fields).map(([k,v])=>'<input type="hidden" name="'+escapeHtml(k)+'" value="'+escapeHtml(v)+'">').join('');
      const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Secure mrAI payment</title><body><main><h1>Continue to secure payment</h1><p>PayFast will process your payment. Do not close this page until PayFast confirms the result.</p><form method="post" action="https://'+(gateway.sandbox?'sandbox.payfast.co.za':'www.payfast.co.za')+'/eng/process">'+inputs+'<button type="submit">Continue to PayFast</button></form></main></body></html>';
      return new Response(html,{status:200,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, private','Content-Security-Policy':"default-src 'none'; form-action https://www.payfast.co.za https://sandbox.payfast.co.za; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
    }
  });
}
