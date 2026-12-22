/**
 * Server-side VerifyNow connector for South African provider onboarding.
 *
 * This is a data-source client, not a certification engine. It verifies only
 * the specific identity/business facts returned by VerifyNow. Trade licences,
 * qualifications, insurance and identity-to-account binding require separate
 * trusted attestations before a provider can become VERIFIED.
 *
 * Keep VERIFYNOW_API_KEY in a Worker secret. Never expose it to WhatsApp,
 * browser clients, logs, or persisted provider profiles.
 */
const BASE_URL = 'https://www.verifynow.co.za/api/external';
const clean = (value, max = 200) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
const normalise = (value) => String(value || '').normalize('NFKC').trim().replace(/\\s+/g, ' ').toLocaleUpperCase('en-ZA');
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

function readIdentityResult(payload) {
  const result = payload?.results?.said_verification?.realTimeResults?.Verification
    || payload?.result?.said_verification?.realTimeResults?.Verification
    || payload?.results?.said_verification?.Verification
    || null;
  if (!result || typeof result !== 'object') return null;
  return {
    idValid: result.IDValid === true,
    firstNames: clean(result.Firstnames || result.Names, 120),
    surname: clean(result.Lastname || result.Surname, 120),
    deceasedStatus: clean(result.DeceasedStatus, 40),
    transactionId: clean(result.TransactionID || result.transaction_id || payload?.requestId, 200)
  };
}

function readCompanyResult(payload) {
  const result = payload?.results && typeof payload.results === 'object' ? payload.results : null;
  if (!result) return null;
  return {
    sourceSuccess: result.success === true,
    registrationNumber: clean(result.registration_number, 40),
    companyName: clean(result.company_name, 200),
    status: clean(result.status, 80),
    transactionId: clean(payload?.requestId, 200)
  };
}

export function createVerifyNowClient({
  apiKey,
  mode = 'sandbox',
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000
} = {}) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) {
    return Object.freeze({
      configured: false,
      verifySaIdentity: async () => fail('VERIFYNOW_API_KEY_NOT_CONFIGURED'),
      verifyCipcCompany: async () => fail('VERIFYNOW_API_KEY_NOT_CONFIGURED')
    });
  }
  if (!['sandbox', 'production'].includes(mode) ||
      typeof fetchImpl !== 'function' ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
    throw new TypeError('VerifyNow client configuration is invalid');
  }

  async function post(path, body, idempotencyKey) {
    if (!/^[a-z0-9-]{8,160}$/i.test(idempotencyKey || '')) return fail('VERIFYNOW_IDEMPOTENCY_KEY_INVALID');
    let response;
    try {
      response = await fetchImpl(BASE_URL + path, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey
        },
        body: JSON.stringify({ ...body, mode }),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (_) {
      return fail('VERIFYNOW_NETWORK_OR_TIMEOUT');
    }
    let payload;
    try { payload = await response.json(); } catch (_) { return fail('VERIFYNOW_INVALID_RESPONSE'); }
    if (!response.ok || payload?.success !== true) {
      return fail('VERIFYNOW_CHECK_NOT_COMPLETED', {
        httpStatus: response.status,
        providerCode: clean(payload?.error?.code || payload?.code, 100)
      });
    }
    return { ok: true, payload };
  }

  return Object.freeze({
    configured: true,
    mode,

    async verifySaIdentity({ idNumber, expectedFirstNames, expectedSurname, idempotencyKey } = {}) {
      if (typeof idNumber !== 'string' || !/^\\d{13}$/.test(idNumber) ||
          !clean(expectedFirstNames, 120) || !clean(expectedSurname, 120)) {
        return fail('VERIFYNOW_IDENTITY_INPUT_INVALID');
      }
      const response = await post('/verify', {
        reportType: 'said_verification',
        idNumber
      }, idempotencyKey);
      if (!response.ok) return response;
      const result = readIdentityResult(response.payload);
      if (!result) return fail('VERIFYNOW_IDENTITY_RESULT_UNRECOGNISED');
      const identityMatches = result.idValid === true &&
        normalise(result.firstNames) === normalise(expectedFirstNames) &&
        normalise(result.surname) === normalise(expectedSurname) &&
        result.deceasedStatus !== 'Deceased';
      return {
        ok: true,
        verified: identityMatches,
        source: 'VERIFYNOW_HOME_AFFAIRS_SA_ID',
        checkedAt: new Date().toISOString(),
        transactionReference: result.transactionId,
        match: {
          idValid: result.idValid,
          namesMatch: normalise(result.firstNames) === normalise(expectedFirstNames),
          surnameMatch: normalise(result.surname) === normalise(expectedSurname),
          notRecordedAsDeceased: result.deceasedStatus !== 'Deceased'
        }
      };
    },

    async verifyCipcCompany({ registrationNumber, idempotencyKey } = {}) {
      if (typeof registrationNumber !== 'string' ||
          !/^\\d{4}\\/\\d{6}\\/\\d{2}$/.test(registrationNumber)) {
        return fail('VERIFYNOW_CIPC_REGISTRATION_INPUT_INVALID');
      }
      const response = await post('/cipc', {
        reportType: 'cipc_company_match',
        registration_number: registrationNumber
      }, idempotencyKey);
      if (!response.ok) return response;
      const result = readCompanyResult(response.payload);
      if (!result) return fail('VERIFYNOW_CIPC_RESULT_UNRECOGNISED');
      const verified = result.sourceSuccess === true &&
        result.registrationNumber === registrationNumber &&
        /in business|active/i.test(result.status || '');
      return {
        ok: true,
        verified,
        source: 'VERIFYNOW_CIPC_COMPANY_MATCH',
        checkedAt: new Date().toISOString(),
        transactionReference: result.transactionId,
        company: {
          registrationNumber: result.registrationNumber,
          companyName: result.companyName,
          status: result.status
        },
        limitation: 'Confirms the company record and status only. It does not verify ownership, authority to represent the company, trade competence, qualifications or insurance.'
      };
    }
  });
}
