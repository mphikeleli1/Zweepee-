const encoder = new TextEncoder();

function md5(input) {
  const bytes = encoder.encode(input);
  const bitLength = bytes.length * 8;
  const paddedLength = (((bytes.length + 8) >>> 6) + 1) * 64;
  const data = new Uint8Array(paddedLength);
  data.set(bytes); data[bytes.length] = 0x80;
  const view = new DataView(data.buffer);
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000), true);
  const shifts = [7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21];
  const constants = Array.from({length:64},(_,i)=>Math.floor(Math.abs(Math.sin(i+1))*0x100000000)>>>0);
  let a0=0x67452301,b0=0xefcdab89,c0=0x98badcfe,d0=0x10325476;
  for(let offset=0;offset<paddedLength;offset+=64){
    const m=Array.from({length:16},(_,i)=>view.getUint32(offset+i*4,true));
    let a=a0,b=b0,c=c0,d=d0;
    for(let i=0;i<64;i++){
      let f,g,s;
      if(i<16){f=(b&c)|(~b&d);g=i;s=shifts[i%4];}
      else if(i<32){f=(d&b)|(~d&c);g=(5*i+1)%16;s=shifts[4+i%4];}
      else if(i<48){f=b^c^d;g=(3*i+5)%16;s=shifts[8+i%4];}
      else{f=c^(b|~d);g=(7*i)%16;s=shifts[12+i%4];}
      const sum=(a+f+constants[i]+m[g])>>>0;
      const rotated=((sum<<s)|(sum>>>(32-s)))>>>0;
      const next=(b+rotated)>>>0;
      a=d;d=c;c=b;b=next;
    }
    a0=(a0+a)>>>0;b0=(b0+b)>>>0;c0=(c0+c)>>>0;d0=(d0+d)>>>0;
  }
  return [a0,b0,c0,d0].map(n=>[0,8,16,24].map(s=>((n>>>s)&255).toString(16).padStart(2,'0')).join('')).join('');
}
const enc = value => encodeURIComponent(String(value).trim()).replace(/%20/g,'+').replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase()).replace(/%[0-9a-f]{2}/gi,m=>m.toUpperCase());
const formString = (data, passphrase, alphabetical=false) => {
  const keys=Object.keys(data).filter(k=>k!=='signature' && data[k]!=='' && data[k]!==null && data[k]!==undefined);
  if(alphabetical) keys.sort();
  let result=keys.map(k=>k+'='+enc(data[k])).join('&');
  if(passphrase) result+=(result?'&':'')+'passphrase='+enc(passphrase);
  return result;
};
const safeJson = async response => {
  const raw=await response.text();
  if(raw.length>32768) throw new Error('PAYFAST_RESPONSE_TOO_LARGE');
  try{return JSON.parse(raw);}catch{throw new Error('PAYFAST_RESPONSE_INVALID');}
};

export class PayFastPaymentGateway {
  constructor(merchantId, merchantKey, passphrase, {
    sandbox=false, fetchImpl=globalThis.fetch, now=()=>Date.now(),
    notifyUrl='', returnUrl='', cancelUrl=''
  }={}) {
    this.merchantId=String(merchantId||'');
    this.merchantKey=String(merchantKey||'');
    this.passphrase=String(passphrase||'');
    this.sandbox=sandbox===true;
    this.fetchImpl=fetchImpl;
    this.now=now;
    this.notifyUrl=notifyUrl;
    this.returnUrl=returnUrl;
    this.cancelUrl=cancelUrl;
    this.zeroFeeThresholdCents=300000;
    this.host=this.sandbox?'sandbox.payfast.co.za':'www.payfast.co.za';
    this.apiHost=this.sandbox?'https://api.payfast.co.za':'https://api.payfast.co.za';
  }

  isInstantZeroFeePayFastEligible(amountCents) {
    return Number.isSafeInteger(amountCents)&&amountCents>0&&amountCents<=this.zeroFeeThresholdCents;
  }

  generateCheckoutSignature(data={}) { return md5(formString(data,this.passphrase,false)); }

  async verifyWebhookSignature(payload={}) {
    if(!payload||typeof payload!=='object'||Array.isArray(payload)||typeof payload.signature!=='string') return false;
    const expected=md5(formString(payload,this.passphrase,false));
    return expected.length===payload.signature.length &&
      [...expected].reduce((acc,ch,i)=>acc|(ch.charCodeAt(0)^payload.signature.charCodeAt(i)),0)===0;
  }

  async verifyInstantTransaction(payload={}) {
    if (!await this.verifyWebhookSignature(payload)) return false;
    return this.validateWebhookWithPayFast(payload);
  }

  async validateWebhookWithPayFast(payload={}) {
    const body=new URLSearchParams();
    for(const [key,value] of Object.entries(payload)) if(value!==undefined&&value!==null) body.set(key,String(value));
    const response=await this.fetchImpl('https://'+this.host+'/eng/query/validate',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:body.toString()
    });
    return response.ok && (await response.text()).trim()==='VALID';
  }

  async createPaymentSession({reference,amountCents,customerEmail,itemName,description,customStr1,customStr2}={}) {
    if(!this.merchantId||!this.merchantKey||!this.passphrase||
       typeof reference!=='string'||!reference||reference.length>100||
       !Number.isSafeInteger(amountCents)||amountCents<500||
       typeof customerEmail!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)||
       !this.notifyUrl||!/^https:\/\//.test(this.notifyUrl)) {
      throw new TypeError('PAYFAST_CHECKOUT_INPUT_INVALID');
    }
    const data={
      merchant_id:this.merchantId,merchant_key:this.merchantKey,
      ...(this.returnUrl?{return_url:this.returnUrl}:{}),
      ...(this.cancelUrl?{cancel_url:this.cancelUrl}:{}),
      notify_url:this.notifyUrl,email_address:customerEmail.toLowerCase(),
      m_payment_id:reference,amount:(amountCents/100).toFixed(2),
      item_name:String(itemName||'mrAI merchant order').slice(0,100),
      ...(description?{item_description:String(description).slice(0,255)}:{}),
      ...(customStr1?{custom_str1:String(customStr1).slice(0,255)}:{}),
      ...(customStr2?{custom_str2:String(customStr2).slice(0,255)}:{})
    };
    data.signature=this.generateCheckoutSignature(data);
    const body=new URLSearchParams();
    for(const [key,value] of Object.entries(data)) body.set(key,String(value));
    const response=await this.fetchImpl('https://'+this.host+'/onsite/process',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:body.toString()
    });
    const result=await safeJson(response);
    if(!response.ok||typeof result.uuid!=='string'||!/^[0-9a-f-]{20,60}$/i.test(result.uuid)){
      throw new Error('PAYFAST_ONSITE_IDENTIFIER_NOT_CONFIRMED');
    }
    return {success:true,gateway:'PAYFAST',uuid:result.uuid,reference,amountCents,currency:'ZAR'};
  }

  async apiRequest(path,{method='GET',body={}}={}) {
    if(!this.merchantId||!this.passphrase) throw new Error('PAYFAST_API_CREDENTIALS_NOT_CONFIGURED');
    const timestamp=new Date(this.now()).toISOString().replace(/\.\d{3}Z$/,'+00:00');
    const signed={...body,'merchant-id':this.merchantId,version:'v1',timestamp};
    const signature=md5(formString(signed,this.passphrase,true));
    const response=await this.fetchImpl(this.apiHost+path,{
      method,redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/json','merchant-id':this.merchantId,
        version:'v1','timestamp':timestamp,signature},
      ...(method==='GET'?{}:{body:JSON.stringify(signed)})
    });
    const result=await safeJson(response);
    if(!response.ok||result.status!=='success'||result.data?.response===false){
      throw new Error('PAYFAST_API_REQUEST_NOT_CONFIRMED');
    }
    return result.data?.response ?? result.data;
  }

  async queryRefund(pfPaymentId) {
    if(!/^[0-9]{1,20}$/.test(String(pfPaymentId||''))) throw new TypeError('PAYFAST_PAYMENT_ID_INVALID');
    return this.apiRequest('/refunds/query/'+encodeURIComponent(pfPaymentId));
  }

  async processRefund({pfPaymentId,amountCents,reason='Refund requested'}={}) {
    if(!Number.isSafeInteger(amountCents)||amountCents<=0||typeof reason!=='string'||reason.trim().length<3||reason.length>255){
      throw new TypeError('PAYFAST_REFUND_INPUT_INVALID');
    }
    const eligibility=await this.queryRefund(pfPaymentId);
    if(eligibility.status!=='REFUNDABLE'||!Number.isSafeInteger(Number(eligibility.amount_available_for_refund))||
       amountCents>Number(eligibility.amount_available_for_refund)) throw new Error('PAYFAST_REFUND_NOT_ELIGIBLE');
    const method=amountCents===Number(eligibility.amount_available_for_refund)
      ? eligibility.refund_full?.method : eligibility.refund_partial?.method;
    if(method!=='PAYMENT_SOURCE') throw new Error('PAYFAST_REFUND_REQUIRES_MANUAL_BANK_PAYOUT');
    const result=await this.apiRequest('/refunds/'+encodeURIComponent(pfPaymentId),{
      method:'POST',body:{amount:String(amountCents),reason:reason.trim(),notify_buyer:true,notify_merchant:false}
    });
    if(result!==true) throw new Error('PAYFAST_REFUND_ACKNOWLEDGEMENT_INVALID');
    return {success:true,status:'SUBMITTED',pfPaymentId:String(pfPaymentId),amountCents,currency:'ZAR'};
  }

  async getRefund(pfPaymentId) {
    if(!/^[0-9]{1,20}$/.test(String(pfPaymentId||''))) throw new TypeError('PAYFAST_PAYMENT_ID_INVALID');
    return this.apiRequest('/refunds/'+encodeURIComponent(pfPaymentId));
  }

  async createConciergePaymentUrl() {
    return {success:false,gateway:'PAYFAST',status:'HOSTED_HANDOFF_REQUIRED',
      message:'PayFast Onsite requires a browser-hosted payment modal; no standalone payment URL was fabricated.'};
  }
}
