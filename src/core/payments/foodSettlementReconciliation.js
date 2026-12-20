const MAX_RESPONSE_BYTES = 512 * 1024;
const MAX_SETTLEMENTS = 10;
const MAX_TRANSACTION_PAGES = 5;
const PER_PAGE = 100;

function normalizeId(value) {
  if (typeof value === 'number' && (!Number.isSafeInteger(value) || value <= 0)) return null;
  const id = String(value ?? '').trim();
  if (!/^[1-9][0-9]{0,19}$/.test(id)) return null;
  try { return BigInt(id) <= 18446744073709551615n ? id : null; }
  catch { return null; }
}

async function readProviderJson(response) {
  const declaredHeader = response?.headers?.get?.('content-length');
  if (declaredHeader !== null && declaredHeader !== undefined &&
      (!/^\\d+$/.test(String(declaredHeader)) || Number(declaredHeader) > MAX_RESPONSE_BYTES)) {
    throw new Error('PAYSTACK_SETTLEMENT_RESPONSE_TOO_LARGE');
  }
  let raw;
  if (response?.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          await reader.cancel().catch(() => {});
          throw new Error('PAYSTACK_SETTLEMENT_RESPONSE_TOO_LARGE');
        }
        chunks.push(value);
      }
    } finally {
      try { reader.releaseLock(); } catch {}
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } else {
    raw = await response.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_RESPONSE_BYTES) {
      throw new Error('PAYSTACK_SETTLEMENT_RESPONSE_TOO_LARGE');
    }
  }
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw new Error('PAYSTACK_SETTLEMENT_INVALID_JSON'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('PAYSTACK_SETTLEMENT_INVALID_RESPONSE');
  }
  return parsed;
}

async function getPaystackJson(url, secretKey, fetchImpl) {
  const response = await fetchImpl(url, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${secretKey}`, Accept: 'application/json' }
  });
  const payload = await readProviderJson(response);
  if (!response.ok || payload.status !== true || !Array.isArray(payload.data)) {
    throw new Error('PAYSTACK_SETTLEMENT_LOOKUP_FAILED');
  }
  return payload;
}

/**
 * Read-only check of one payout account for one paid food order.
 * A successful result proves inclusion in Paystack's successful settlement
 * record; it does not prove the beneficiary bank has credited the account.
 */
export async function fetchFoodSettlementEvidence({
  secretKey, order, accountRole, accountCode, fetchImpl = fetch, now = Date.now()
}) {
  if (!secretKey || secretKey === 'sk_test_mock_paystack_key' ||
      !['restaurant', 'courier', 'platform'].includes(accountRole) ||
      (accountRole === 'platform' ? accountCode !== 'none' : !/^ACCT_[A-Za-z0-9]{6,}$/.test(String(accountCode || ''))) ||
      !order || order.payment_status !== 'PAID' ||
      !['VERIFIED', 'MISMATCH'].includes(order.payment_split_state) ||
      !normalizeId(order.paystack_transaction_id) ||
      !String(order.payment_reference || '').trim() ||
      !Number.isFinite(Number(order.paid_at)) || Number(order.paid_at) <= 0) {
    return { state: 'UNKNOWN', scanComplete: false, matches: [], reason: 'INVALID_SETTLEMENT_LOOKUP_INPUT' };
  }

  let settlementAccountFilter = 'none';
  if (accountRole !== 'platform') {
    const subaccounts = [];
    try {
      const firstPage = await getPaystackJson(
        'https://api.paystack.co/subaccount?perPage=100&page=1', secretKey, fetchImpl
      );
      const pageCount = Number(firstPage.meta?.pageCount);
      if (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 5 || (firstPage.data.length === 0 && pageCount !== 0)) {
        return { state: 'UNKNOWN', scanComplete: false, matches: [], reason: 'SUBACCOUNT_LOOKUP_PAGINATION_UNSAFE' };
      }
      subaccounts.push(...firstPage.data);
      for (let page = 2; page <= pageCount; page++) {
        const next = await getPaystackJson(
          `https://api.paystack.co/subaccount?perPage=100&page=${page}`, secretKey, fetchImpl
        );
        subaccounts.push(...next.data);
      }
      const matchesForCode = subaccounts.filter(item =>
        String(item?.subaccount_code || '') === String(accountCode)
      );
      if (matchesForCode.length !== 1) {
        return {
          state: 'UNKNOWN', scanComplete: false, matches: [],
          reason: matchesForCode.length ? 'DUPLICATE_SUBACCOUNT_CODE' : 'SUBACCOUNT_NOT_FOUND'
        };
      }
      settlementAccountFilter = normalizeId(matchesForCode[0].id);
      if (!settlementAccountFilter) {
        return { state: 'UNKNOWN', scanComplete: false, matches: [], reason: 'INVALID_SUBACCOUNT_ID' };
      }
    } catch (error) {
      return {
        state: 'UNKNOWN', scanComplete: false, matches: [],
        reason: String(error?.message || 'PAYSTACK_SUBACCOUNT_LOOKUP_FAILED').slice(0, 100)
      };
    }
  }

  const paidAt = Number(order.paid_at);
  const from = new Date(Math.max(0, paidAt - 24 * 60 * 60 * 1000)).toISOString();
  const to = new Date(Math.max(now, paidAt)).toISOString();
  const params = new URLSearchParams({
    perPage: String(PER_PAGE), page: '1', from, to, subaccount: settlementAccountFilter
  });
  let scanComplete = true;
  let reason = null;
  const matches = [];

  try {
    const list = await getPaystackJson(
      `https://api.paystack.co/settlement?${params.toString()}`, secretKey, fetchImpl
    );
    const pageCount = Number(list.meta?.pageCount);
    if (!Number.isSafeInteger(pageCount) || pageCount < 0 || (list.data.length > 0 && pageCount === 0)) {
      return { state: 'UNKNOWN', scanComplete: false, matches, reason: 'INVALID_SETTLEMENT_PAGINATION' };
    }
    if (pageCount > 1) {
      scanComplete = false;
      reason = 'SETTLEMENT_LIST_PAGE_LIMIT_REACHED';
    }
    const settlements = list.data.slice(0, MAX_SETTLEMENTS);
    if (list.data.length > MAX_SETTLEMENTS) {
      scanComplete = false;
      reason = 'SETTLEMENT_SCAN_LIMIT_REACHED';
    }

    for (const settlement of settlements) {
      const settlementId = normalizeId(settlement?.id);
      const settlementStatus = String(settlement?.status || '').toLowerCase();
      if (!settlementId || !['success', 'pending', 'processing', 'failed'].includes(settlementStatus)) {
        scanComplete = false;
        reason = 'INVALID_SETTLEMENT_RECORD';
        continue;
      }
      let page = 1;
      let pageCountForSettlement = null;
      while (page <= MAX_TRANSACTION_PAGES) {
        const txUrl = new URL(`https://api.paystack.co/settlement/${settlementId}/transactions`);
        txUrl.searchParams.set('perPage', String(PER_PAGE));
        txUrl.searchParams.set('page', String(page));
        const transactions = await getPaystackJson(txUrl.toString(), secretKey, fetchImpl);
        const pages = Number(transactions.meta?.pageCount);
        if (!Number.isSafeInteger(pages) || pages < 0 || (transactions.data.length > 0 && pages === 0)) {
          scanComplete = false;
          reason = 'INVALID_SETTLEMENT_TRANSACTION_PAGINATION';
          break;
        }
        pageCountForSettlement = pages;
        for (const tx of transactions.data) {
          const providerTransactionId = normalizeId(tx?.id);
          if (!providerTransactionId) {
            if (String(tx?.reference || '') === String(order.payment_reference)) {
              scanComplete = false;
              reason = 'UNSAFE_PROVIDER_TRANSACTION_ID';
            }
            continue;
          }
          if (providerTransactionId !== normalizeId(order.paystack_transaction_id)) continue;
          if (String(tx?.reference || '') !== String(order.payment_reference)) {
            scanComplete = false;
            reason = 'TRANSACTION_ID_REFERENCE_CONFLICT';
            continue;
          }
          const currency = String(tx?.currency || '').toUpperCase();
          const txStatus = String(tx?.status || '').toLowerCase();
          if (currency !== 'ZAR' || !['success', 'failed', 'reversed'].includes(txStatus)) {
            scanComplete = false;
            reason = 'INVALID_MATCHED_SETTLEMENT_TRANSACTION';
            continue;
          }
          matches.push({
            settlementId,
            settlementStatus,
            transactionStatus: txStatus,
            transactionReference: String(tx.reference),
            transactionId: normalizeId(tx.id),
            settlementDate: settlement.settlement_date || null,
            currency
          });
        }
        if (page >= pages) break;
        if (pageCountForSettlement > MAX_TRANSACTION_PAGES) {
          scanComplete = false;
          reason = 'SETTLEMENT_TRANSACTION_PAGE_LIMIT_REACHED';
          break;
        }
        page++;
      }
      if (pageCountForSettlement > MAX_TRANSACTION_PAGES) {
        scanComplete = false;
        reason = 'SETTLEMENT_TRANSACTION_PAGE_LIMIT_REACHED';
      }
    }
  } catch (error) {
    return {
      state: 'UNKNOWN', scanComplete: false, matches,
      reason: String(error?.message || 'PAYSTACK_SETTLEMENT_LOOKUP_FAILED').slice(0, 100)
    };
  }

  if (matches.length > 1) {
    return { state: 'UNKNOWN', scanComplete: false, matches, reason: 'DUPLICATE_SETTLEMENT_TRANSACTION_MATCH' };
  }
  if (matches.length === 1) {
    if (!scanComplete) {
      return { state: 'UNKNOWN', scanComplete: false, matches, reason: reason || 'SETTLEMENT_SCAN_INCOMPLETE' };
    }
    const match = matches[0];
    if (match.settlementStatus === 'success' && match.transactionStatus === 'success') {
      return { state: 'SETTLED', scanComplete, matches, reason };
    }
    if (match.settlementStatus === 'failed' || ['failed', 'reversed'].includes(match.transactionStatus)) {
      return { state: 'FAILED', scanComplete, matches, reason };
    }
    return { state: 'PENDING', scanComplete, matches, reason };
  }
  return {
    state: scanComplete ? 'PENDING' : 'UNKNOWN',
    scanComplete, matches, reason: reason || (scanComplete ? 'NOT_YET_INCLUDED_IN_SETTLEMENT' : 'SETTLEMENT_SCAN_INCOMPLETE')
  };
}
