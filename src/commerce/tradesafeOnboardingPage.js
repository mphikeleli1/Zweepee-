export function renderTradeSafeOnboardingPage({ token, role, sellerType = 'INDIVIDUAL', nonce } = {}) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
      !['BUYER','SELLER'].includes(role) || !['INDIVIDUAL','BUSINESS'].includes(sellerType) ||
      typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(nonce)) {
    throw new TypeError('TRADESAFE_ONBOARDING_PAGE_INPUT_INVALID');
  }
  const isSeller = role === 'SELLER';
  const isBusiness = isSeller && sellerType === 'BUSINESS';
  const sellerFields = isSeller ? `
    <fieldset><legend>Seller payout details</legend>
      <label>Bank code <input name="bank" required maxlength="30" autocomplete="off" placeholder="Use your bank's TradeSafe code"></label>
      <label>Account number <input name="accountNumber" required maxlength="30" inputmode="numeric" autocomplete="off"></label>
      <label>Account type
        <select name="accountType" required>
          <option value="">Choose</option><option value="CHEQUE">Cheque/current</option>
          <option value="SAVINGS">Savings</option><option value="TRANSMISSION">Transmission</option>
        </select>
      </label>
    </fieldset>` : '';
  const businessFields = isBusiness ? `
    <fieldset><legend>Business details</legend>
      <label>Registered legal name <input name="organizationName" required maxlength="160" autocomplete="organization"></label>
      <label>Trading name <input name="organizationTradeName" maxlength="160"></label>
      <label>Company registration number <input name="organizationRegistrationNumber" required maxlength="80"></label>
      <label>Tax number (if registered) <input name="organizationTaxNumber" maxlength="40"></label>
    </fieldset>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>Secure TradeSafe setup — mrAI</title>
<style>
body{font:16px system-ui,sans-serif;max-width:620px;margin:24px auto;padding:0 16px;color:#17202a}
h1{font-size:1.45rem}p{line-height:1.5;color:#34495e}form{display:grid;gap:14px}
fieldset{border:1px solid #cbd5e1;border-radius:10px;padding:14px;display:grid;gap:12px}
label{display:grid;gap:6px;font-weight:600}input,select{font:inherit;padding:11px;border:1px solid #94a3b8;border-radius:7px;width:100%;box-sizing:border-box}
button{font:inherit;font-weight:700;padding:13px;border:0;border-radius:8px;background:#153e75;color:white}
small{color:#475569}#status{white-space:pre-wrap}
</style></head><body>
<h1>Secure TradeSafe setup</h1>
<p>This one-time secure form sends your details directly to TradeSafe so it can create your escrow identity. mrAI stores only the TradeSafe token reference, not your ID number or bank account details.</p>
<p>Your buyer or seller will not see your personal contact details. TradeSafe and the courier receive only the information needed to operate the transaction.</p>
<form id="onboard">
  <fieldset><legend>Personal details</legend>
    <label>First name <input name="givenName" required maxlength="80" autocomplete="given-name"></label>
    <label>Last name <input name="familyName" required maxlength="80" autocomplete="family-name"></label>
    <label>Email address <input name="email" type="email" required maxlength="160" autocomplete="email"></label>
    <label>Mobile number <input name="mobile" type="tel" required maxlength="30" autocomplete="tel"></label>
    <label>Identity document type
      <select name="idType" required><option value="ID">South African ID</option><option value="PASSPORT">Passport</option></select>
    </label>
    <label>ID/passport number <input name="idNumber" required maxlength="40" autocomplete="off"></label>
    <label>Issuing country code <input name="idCountry" required maxlength="3" value="ZA" autocomplete="country"></label>
  </fieldset>
  ${businessFields}
  ${sellerFields}
  <label style="display:flex;grid-template-columns:auto 1fr;align-items:start;gap:10px;font-weight:400">
    <input type="checkbox" name="consent" required style="width:auto;margin-top:4px">
    I consent to mrAI sending these details to TradeSafe to create my transaction token and, for sellers, enable payout.
  </label>
  <small>Do not use this form on a shared device. This link works once and expires shortly.</small>
  <button type="submit">Continue securely</button>
  <p id="status" role="status" aria-live="polite"></p>
</form>
<script nonce="${nonce}">
const form=document.getElementById('onboard');
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=form.querySelector('button');
  const status=document.getElementById('status');
  const values=Object.fromEntries(new FormData(form).entries());
  if(!values.consent){status.textContent='Please confirm consent to continue.';return;}
  button.disabled=true;status.textContent='Sending details securely to TradeSafe…';
  const payload={
    token:'${token}',
    consent:true,
    user:{givenName:values.givenName,familyName:values.familyName,email:values.email,
      mobile:values.mobile,idNumber:values.idNumber,idType:values.idType,idCountry:values.idCountry}
  };
  ${isBusiness ? "payload.organization={name:values.organizationName,tradeName:values.organizationTradeName||undefined,type:'PRIVATE',registrationNumber:values.organizationRegistrationNumber,taxNumber:values.organizationTaxNumber||undefined};" : ''}
  ${isSeller ? "payload.bankAccount={bank:values.bank,accountNumber:values.accountNumber,accountType:values.accountType};" : ''}
  try{
    const response=await fetch('/api/v1/marketplace/tradesafe/onboard',{
      method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)
    });
    const result=await response.json();
    if(!response.ok||!result.success)throw new Error(result.error||'Setup could not be completed.');
    form.replaceChildren();
    status.textContent='TradeSafe setup completed. You can return to WhatsApp and continue your mrAI Marketplace transaction.';
  }catch(error){
    button.disabled=false;
    status.textContent=error.message||'Setup failed. Return to WhatsApp and request a new secure link.';
  }
});
</script></body></html>`;
}
