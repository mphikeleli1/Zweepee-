/**
 * Deterministic deadline interpretation for tender notices.
 * Uses only a parseable source closing timestamp and an injected clock.
 * It does not replace the issuing authority's latest notice or amendments.
 */
export function assessTenderDeadline(closingAt, now = Date.now()) {
  if (typeof closingAt !== 'string' || !closingAt.trim() ||
      !Number.isFinite(Date.parse(closingAt)) || !Number.isFinite(now)) {
    return Object.freeze({ state: 'DEADLINE_NOT_CONFIRMED', remainingMs: null });
  }
  const closingMs = Date.parse(closingAt);
  const remainingMs = closingMs - now;
  if (remainingMs <= 0) {
    return Object.freeze({ state: 'SOURCE_DEADLINE_PASSED', remainingMs });
  }
  if (remainingMs <= 7 * 24 * 60 * 60 * 1000) {
    return Object.freeze({ state: 'SOURCE_DEADLINE_WITHIN_SEVEN_DAYS', remainingMs });
  }
  return Object.freeze({ state: 'SOURCE_DEADLINE_MORE_THAN_SEVEN_DAYS', remainingMs });
}
