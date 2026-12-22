/**
 * Deterministic research and professional-knowledge retrieval.
 * Retrieval is lexical and explainable; it never certifies source authority,
 * authenticity, accuracy or current legal/technical validity.
 */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const tokens = (value) => String(value || '').toLocaleLowerCase()
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .split(/[^a-z0-9]+/).filter((item) => item.length > 1);

function sourceCurrentness(source, now) {
  const start = source.effectiveFrom ? Date.parse(source.effectiveFrom) : null;
  const end = source.effectiveTo ? Date.parse(source.effectiveTo) : null;
  const publishedAt = source.publishedAt == null ? null :
    (Number.isFinite(source.publishedAt) ? source.publishedAt : Date.parse(source.publishedAt));
  if (source.sourceStatus === 'SUPERSEDED' || source.sourceStatus === 'WITHDRAWN') {
    return { status: source.sourceStatus, reason: 'Recorded source status; not independently checked.' };
  }
  if (Number.isFinite(end) && end < now) {
    return { status: 'PAST_EFFECTIVE_DATE', reason: 'Recorded effective-to date has passed; replacement not established.' };
  }
  if (Number.isFinite(start) && start > now) {
    return { status: 'NOT_YET_EFFECTIVE', reason: 'Recorded effective-from date is in the future.' };
  }
  if (source.sourceStatus === 'CURRENT_CONFIRMED_BY_USER') {
    return { status: 'USER_MARKED_CURRENT_NOT_VERIFIED', reason: 'User assertion only; no independent currency check.' };
  }
  if (Number.isFinite(publishedAt)) {
    const ageDays = Math.max(0, Math.floor((now - publishedAt) / 86400000));
    return { status: 'PUBLICATION_AGE_KNOWN_NOT_CURRENTNESS',
      ageDays, reason: 'Publication age is known; later amendments or withdrawal have not been checked.' };
  }
  return { status: 'CURRENTNESS_UNKNOWN', reason: 'No trusted currentness verification is recorded.' };
}

const AUTHORITY_SIGNALS = Object.freeze({
  PRIMARY_LEGISLATION: { tier: 'PRIMARY_SOURCE', rank: 5 },
  OFFICIAL_REGULATOR: { tier: 'OFFICIAL_REGULATOR', rank: 5 },
  OFFICIAL_GOVERNMENT: { tier: 'OFFICIAL_GOVERNMENT', rank: 5 },
  OFFICIAL_COURT: { tier: 'OFFICIAL_COURT', rank: 5 },
  OFFICIAL_STANDARD: { tier: 'OFFICIAL_STANDARD', rank: 5 },
  PEER_REVIEWED: { tier: 'PEER_REVIEWED_RESEARCH', rank: 4 },
  ACADEMIC_PUBLISHER: { tier: 'ACADEMIC_PUBLISHER', rank: 3 },
  PROFESSIONAL_BODY: { tier: 'PROFESSIONAL_BODY', rank: 3 },
  INDUSTRY_PUBLISHER: { tier: 'INDUSTRY_PUBLISHER', rank: 2 },
  GENERAL_WEB: { tier: 'GENERAL_WEB', rank: 1 }
});

function assessDeclaredAuthority(source) {
  const declaredType = String(source.sourceType || '').trim().toUpperCase();
  const signal = AUTHORITY_SIGNALS[declaredType] || null;
  return signal
    ? { tier: signal.tier, rank: signal.rank,
        basis: 'Provider-declared source type; publisher identity and authority are not independently authenticated.' }
    : { tier: 'UNASSESSED', rank: 0,
        basis: 'No recognised authority classification was supplied; do not infer authority from title or ranking.' };
}

function compareExplicitClaims(sources) {
  const groups = new Map();
  for (const source of sources) {
    if (!Array.isArray(source.claims)) continue;
    for (const claim of source.claims) {
      if (!isRecord(claim) || typeof claim.claimKey !== 'string' ||
          typeof claim.position !== 'string' ||
          !['AFFIRMS', 'DENIES'].includes(claim.position)) continue;
      const key = claim.claimKey.trim().toLocaleLowerCase();
      if (!key || key.length > 180) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({
        sourceId: source.sourceId,
        title: source.title,
        publisher: source.publisher || null,
        url: source.url || null,
        position: claim.position,
        statement: typeof claim.statement === 'string' ? claim.statement.slice(0, 500) : null,
        provenance: 'PROVIDER_STRUCTURED_CLAIM_NOT_INDEPENDENTLY_VERIFIED'
      });
    }
  }
  const comparisons = [...groups.entries()].filter(([, entries]) =>
    entries.some((entry) => entry.position === 'AFFIRMS') &&
    entries.some((entry) => entry.position === 'DENIES'));
  return {
    conflictAssessment: comparisons.length ? 'EXPLICIT_OPPOSING_POSITIONS_FOUND' :
      groups.size ? 'NO_EXPLICIT_OPPOSING_POSITIONS_FOUND' : 'NO_STRUCTURED_CLAIMS_AVAILABLE',
    conflicts: comparisons.map(([claimKey, entries]) => ({
      claimKey, status: 'UNRESOLVED_CONFLICT', positions: entries
    })),
    comparedClaimCount: groups.size,
    limitation: 'Only provider-supplied structured claim positions are compared. This does not independently verify claims or detect unstated semantic contradictions.'
  };
}

export function buildProfessionalResearchKnowledgeBrief(record = {}, query = '', { now = Date.now(), limit = 12 } = {}) {
  if (!isRecord(record) || record.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
    return { ok: false, code: 'PROFESSIONAL_WORK_RECORD_INVALID' };
  }
  const queryTokens = [...new Set(tokens(query))];
  const sources = Array.isArray(record.researchSources) ? record.researchSources.filter(isRecord) : [];
  const knowledge = Array.isArray(record.knowledge) ? record.knowledge.filter(isRecord) : [];
  const score = (entry) => {
    const title = new Set(tokens(entry.title));
    const body = new Set(tokens([entry.content, entry.contentText, entry.notes, entry.publisher, entry.topic,
      entry.jurisdiction, ...(Array.isArray(entry.tags) ? entry.tags : [])].join(' ')));
    return queryTokens.reduce((total, token) => total + (title.has(token) ? 4 : body.has(token) ? 1 : 0), 0);
  };
  const requestedJurisdiction = String(record.jurisdiction || '').trim().toLocaleLowerCase();
  const rankedSources = sources.map((source) => {
    const lexicalScore = score(source);
    const sourceJurisdiction = String(source.jurisdiction || '').trim().toLocaleLowerCase();
    const jurisdictionMatch = Boolean(requestedJurisdiction && sourceJurisdiction &&
      (sourceJurisdiction === requestedJurisdiction ||
       sourceJurisdiction.includes(requestedJurisdiction) ||
       requestedJurisdiction.includes(sourceJurisdiction)));
    const jurisdictionMismatch = Boolean(requestedJurisdiction && sourceJurisdiction && !jurisdictionMatch);
    const authority = assessDeclaredAuthority(source);
    const currentness = sourceCurrentness(source, now);
    const publishedAt = source.publishedAt == null ? null :
      (Number.isFinite(source.publishedAt) ? source.publishedAt : Date.parse(source.publishedAt));
    const rankingReasons = [];
    if (lexicalScore) rankingReasons.push('TEXT_RELEVANCE');
    if (jurisdictionMatch) rankingReasons.push('JURISDICTION_MATCH');
    if (jurisdictionMismatch) rankingReasons.push('JURISDICTION_MISMATCH_PENALTY');
    if (authority.rank) rankingReasons.push('DECLARED_AUTHORITY_SIGNAL');
    if (Number.isFinite(publishedAt)) rankingReasons.push('PUBLICATION_DATE_AVAILABLE');
    return {
      sourceId: source.sourceId, title: source.title, publisher: source.publisher || null,
      url: source.url || null, sourceType: source.sourceType || 'UNSPECIFIED',
      jurisdiction: source.jurisdiction || null, topic: source.topic || null,
      publishedAt: source.publishedAt ?? null, effectiveFrom: source.effectiveFrom || null,
      effectiveTo: source.effectiveTo || null,
      verificationStatus: source.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED',
      sourceProviderId: source.sourceProviderId || null,
      sourceToolId: source.sourceToolId || null,
      sourceProviderIds: Array.isArray(source.sourceProviderIds) ? source.sourceProviderIds : [],
      sourceToolIds: Array.isArray(source.sourceToolIds) ? source.sourceToolIds : [],
      contentExcerpt: typeof source.contentText === 'string' ? source.contentText.slice(0, 4000) : null,
      contentStatus: source.contentStatus || (source.contentText ? 'PROVIDER_SUPPLIED_TEXT_NOT_AUTHENTICATED' : 'CONTENT_NOT_CAPTURED'),
      claims: Array.isArray(source.claims) ? source.claims : [],
      authorityAssessment: authority, currentness, jurisdictionMatch,
      matchScore: lexicalScore + (jurisdictionMatch ? 3 : 0) -
        (jurisdictionMismatch ? 5 : 0) + authority.rank,
      rankingReasons
    };
  }).filter((item) => !queryTokens.length || item.matchScore > 0)
    .sort((a, b) => b.matchScore - a.matchScore ||
      ((Number.isFinite(Date.parse(b.publishedAt)) ? Date.parse(b.publishedAt) : Number(b.publishedAt) || 0) -
       (Number.isFinite(Date.parse(a.publishedAt)) ? Date.parse(a.publishedAt) : Number(a.publishedAt) || 0)))
    .slice(0, Math.max(1, Math.min(30, limit)));
  const rankedKnowledge = knowledge.map((item) => ({
    knowledgeId: item.knowledgeId, title: item.title, content: item.content,
    tags: Array.isArray(item.tags) ? item.tags : [],
    sourceReferences: Array.isArray(item.sourceReferences) ? item.sourceReferences : [],
    recordedAt: item.recordedAt || null, matchScore: score(item)
  })).filter((item) => !queryTokens.length || item.matchScore > 0)
    .sort((a, b) => b.matchScore - a.matchScore || (b.recordedAt || 0) - (a.recordedAt || 0))
    .slice(0, Math.max(1, Math.min(30, limit)));
  const referencedIds = new Set(rankedKnowledge.flatMap((item) => item.sourceReferences));
  const missingReferences = [...referencedIds].filter((id) => !sources.some((source) => source.sourceId === id));
  const claimComparison = compareExplicitClaims(sources);
  return {
    ok: true, query: String(query || '').slice(0, 300),
    matchingSources: rankedSources, matchingKnowledge: rankedKnowledge,
    sourceReferenceGaps: missingReferences,
    claimComparison,
    researchQuality: {
      authorityClassification: 'DECLARED_SOURCE_TYPE_ONLY',
      jurisdictionAssessment: requestedJurisdiction ? 'MATCHED_WHEN_SOURCE_JURISDICTION_IS_RECORDED' : 'NO_RECORD_JURISDICTION_FILTER',
      conflictAssessment: claimComparison.conflictAssessment,
      currentnessAssessment: 'PUBLICATION_AGE_AND_RECORDED_EFFECTIVE_DATES_ONLY'
    },
    limitations: [
      'Source text is only available when a connected provider supplies it; captured text is not independently authenticated or checked against the live source.',
      'Search is based on recorded text and tags, not a comprehensive web or scholarly search.',
      'Authority tiers are provider-declared signals, not independent publisher or source authentication.',
      'Jurisdiction is only compared when the work record contains an explicit jurisdiction.',
      'Conflict detection compares only explicit provider-supplied structured claim positions; it does not independently verify or infer semantic contradictions.',
      'Publication age and recorded effective dates do not prove that a source remains current.',
      'Do not treat a matching source or stored knowledge as a current standard or professional conclusion.'
    ]
  };
}
