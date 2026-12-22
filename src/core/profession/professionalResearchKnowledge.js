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
  return { status: 'CURRENTNESS_UNKNOWN', reason: 'No trusted currentness verification is recorded.' };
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
    const body = new Set(tokens([entry.content, entry.notes, entry.publisher, entry.topic,
      entry.jurisdiction, ...(Array.isArray(entry.tags) ? entry.tags : [])].join(' ')));
    return queryTokens.reduce((total, token) => total + (title.has(token) ? 4 : body.has(token) ? 1 : 0), 0);
  };
  const rankedSources = sources.map((source) => ({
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
    currentness: sourceCurrentness(source, now), matchScore: score(source)
  })).filter((item) => !queryTokens.length || item.matchScore > 0)
    .sort((a, b) => b.matchScore - a.matchScore || (b.publishedAt || 0) - (a.publishedAt || 0))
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
  return {
    ok: true, query: String(query || '').slice(0, 300),
    matchingSources: rankedSources, matchingKnowledge: rankedKnowledge,
    sourceReferenceGaps: missingReferences,
    limitations: [
      'Search is based on recorded text and tags, not a comprehensive web or scholarly search.',
      'Source authenticity, authority, accuracy and currentness are not independently verified.',
      'Do not treat a matching source or stored knowledge as a current standard or professional conclusion.'
    ]
  };
}
