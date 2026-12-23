/**
 * Conservative, explainable tender relevance scoring.
 *
 * This ranks discovery notices for review; it never decides supplier eligibility,
 * legal compliance, or whether a bid should be submitted.
 */
const GENERIC_TERMS = new Set(['the', 'and', 'for', 'with', 'from', 'supply', 'delivery', 'goods', 'services', 'service', 'work', 'works', 'business', 'company', 'looking']);
export function tenderTerms(value) {
  return typeof value === 'string'
    ? [...new Set(value.toLowerCase().split(/[^a-z0-9]+/)
        .filter((word) => word.length >= 3 && !GENERIC_TERMS.has(word)))]
    : [];
}

export function rankTenderMatches(results, profile = {}) {
  if (!Array.isArray(results)) return [];
  const scope = tenderTerms(profile.workScope);
  const category = tenderTerms(profile.industryCategory);
  const location = typeof profile.operatingLocation === 'string'
    ? profile.operatingLocation.trim().toLowerCase() : '';
  return results.map((notice) => {
    const haystack = tenderTerms([
      notice?.title, notice?.description, notice?.category, notice?.procuringEntity,
      ...(Array.isArray(notice?.additionalCategories) ? notice.additionalCategories : [])
    ].join(' '));
    const available = new Set(haystack);
    const scopeMatches = scope.filter((word) => available.has(word));
    const categoryMatches = category.filter((word) => available.has(word));
    const sourceLocation = notice?.matchEvidence?.operatingLocation;
    const locationEvidence = sourceLocation === 'TEXT_MATCH_IN_NOTICE'
      ? 'EXPLICIT_NOTICE_TEXT_MATCH'
      : location ? 'NOT_CONFIRMED_BY_SOURCE' : 'NOT_REQUESTED';
    const matched = scopeMatches.length + categoryMatches.length;
    const denominator = scope.length + category.length;
    const relevance = denominator ? Math.round((matched / denominator) * 100) : 0;
    return {
      ...notice,
      businessMatch: {
        relevanceScore: relevance,
        scopeMatches,
        categoryMatches,
        locationEvidence,
        decision: matched > 0 ? 'RELEVANCE_MATCH_REQUIRES_HUMAN_REVIEW' : 'WEAK_OR_NO_TEXT_MATCH',
        eligibility: 'NOT_ASSESSED',
        compliance: 'NOT_VERIFIED'
      }
    };
  }).sort((a, b) =>
    (b.businessMatch.relevanceScore - a.businessMatch.relevanceScore) ||
    ((a.closingAt || '9999').localeCompare(b.closingAt || '9999'))
  );
}
