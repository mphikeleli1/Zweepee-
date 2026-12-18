import { PLAIN_LANGUAGE_INSTRUCTIONS } from '../core/presentation/plainLanguage.js';

/**
 * AI-assisted employment intelligence.
 *
 * AI may discover semantic links and useful follow-up questions. It cannot
 * create candidate facts, decide eligibility, approve an application, or submit.
 * Every displayed match must point to exact candidate-supplied evidence.
 */
const MODELS = [
  '@cf/zai-org/glm-4.7-flash',
  '@cf/openai/gpt-oss-120b',
  '@cf/google/gemma-4-26b-a4b-it'
];

const clean = (value, max = 500) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const normalise = (value) => clean(value, 4000).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const values = (value) => Array.isArray(value) ? value : (typeof value === 'string' ? value.split(/[,;\n]/) : []);

const evidenceTokens = (value) => new Set(normalise(value).split(' ')
  .filter((token) => token.length > 3 && !['with', 'from', 'that', 'this', 'your', 'have', 'will', 'work', 'role', 'job'].includes(token))
  .map((token) => token.endsWith('s') && !token.endsWith('ss') ? token.slice(0, -1) : token));

function hasVacancyEvidenceAnchor(vacancy, factText) {
  const vacancyText = [vacancy?.title, vacancy?.description, vacancy?.requirements]
    .map((value) => clean(value, 3000)).join(' ');
  const vacancyWords = evidenceTokens(vacancyText);
  for (const token of evidenceTokens(factText)) {
    if (vacancyWords.has(token)) return true;
  }
  return false;
}

function parseModelJson(output) {
  const raw = typeof output === 'string'
    ? output
    : output?.response ?? output?.result?.response ?? output?.choices?.[0]?.message?.content ?? '';
  const text = String(raw || '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

export function buildEmploymentEvidenceLedger(profile = {}) {
  const facts = [];
  const add = (id, value, source) => {
    const text = clean(value, 1000)
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted contact]')
      .replace(/(?:\+?27|0)\d[\d\s-]{7,}/g, '[redacted contact]')
      .replace(/\b\d{13}\b/g, '[redacted identity number]');
    if (text) facts.push({ id, text, source });
  };
  values(profile.skills).forEach((v, i) => add(`skills.${i}`, v, 'candidate-declared skill'));
  values(profile.coreSkills).forEach((v, i) => add(`coreSkills.${i}`, v, 'candidate-declared skill'));
  add('profile.summary', profile.professionalProfile || profile.professionalSummary || profile.summary || profile.story, 'candidate-provided professional summary');
  add('experience.summary', profile.experienceAndSkills, 'candidate-described work and practical skills');
  add('experience.nonFormal', profile.nonFormalExperience, 'candidate-described informal or volunteer experience');
  add('experience.nonFormalExample', profile.nonFormalExperienceExample, 'candidate-described informal or volunteer example');
  add('education.summary', profile.highestEducation || profile.qualification, 'candidate-declared education');
  add('credentials.tradeTest', profile.tradeTest, 'candidate-declared trade test');
  add('credentials.driverLicence', profile.driverLicence, 'candidate-declared driving credential');
  add('credentials.professional', profile.professionalCredentials, 'candidate-declared professional credential');
  values(profile.languages).forEach((v, i) => add(`languages.${i}`, v, 'candidate-declared language'));
  (Array.isArray(profile.experience) ? profile.experience : []).forEach((item, i) => {
    add(`experience.${i}.title`, item?.title || item?.role, 'candidate-declared work history');
    add(`experience.${i}.description`, item?.description || item?.responsibilities, 'candidate-declared work history');
    (Array.isArray(item?.achievements) ? item.achievements : []).forEach((v, j) =>
      add(`experience.${i}.achievements.${j}`, v, 'candidate-declared achievement'));
  });
  (Array.isArray(profile.education) ? profile.education : []).forEach((item, i) => {
    add(`education.${i}.qualification`, item?.qualification || item?.title, 'candidate-declared education');
    add(`education.${i}.field`, item?.field, 'candidate-declared education');
  });
  (Array.isArray(profile.certifications) ? profile.certifications : []).forEach((v, i) =>
    add(`certifications.${i}`, v, 'candidate-declared certification'));
  (Array.isArray(profile.certificates) ? profile.certificates : []).forEach((v, i) =>
    add(`certificates.${i}`, v, 'candidate-declared certificate'));
  (Array.isArray(profile.projects) ? profile.projects : []).forEach((item, i) => {
    add(`projects.${i}.name`, item?.name || item?.title, 'candidate-declared project');
    add(`projects.${i}.description`, item?.description, 'candidate-declared project');
  });
  return facts;
}

export async function analyseEmploymentFitWithAI(env, profile = {}, vacancy = {}) {
  if (!env?.AI || typeof env.AI.run !== 'function') {
    return { success: false, status: 'AI_UNAVAILABLE', requirementMatches: [], transferableSkills: [], gaps: [], followUpQuestions: [] };
  }
  const evidence = buildEmploymentEvidenceLedger(profile);
  if (!evidence.length) {
    return { success: false, status: 'NO_CANDIDATE_EVIDENCE', requirementMatches: [], transferableSkills: [], gaps: [], followUpQuestions: [] };
  }
  const vacancyText = [
    vacancy.title, vacancy.description, vacancy.requirements, vacancy.qualifications
  ].map((v) => clean(v, 3000)).filter(Boolean).join('\n').slice(0, 7000);
  if (!vacancyText) {
    return { success: false, status: 'NO_VACANCY_DETAIL', requirementMatches: [], transferableSkills: [], gaps: [], followUpQuestions: [] };
  }
  const messages = [
    {
      role: 'system',
      content: [
        ...PLAIN_LANGUAGE_INSTRUCTIONS,
        'You are an employment evidence analyst for South African job seekers.',
        'The candidate may describe work informally, colloquially, or in imperfect English. Identify relevant transferable experience without judging writing quality.',
        'Use only the supplied vacancy and candidate evidence. Never invent qualifications, licences, years, achievements, authority, or responsibilities.',
        'Every possible match must cite one or more exact evidence IDs from the supplied ledger. A match without a valid evidence ID is invalid.',
        'Distinguish direct evidence from transferable evidence. Do not decide legal eligibility or whether a candidate meets a mandatory qualification.',
        'A missing item means only that the supplied profile does not yet evidence it; it does not mean the candidate lacks it.',
        'Suggest concise follow-up questions that could uncover relevant experience. Ask, do not assume.',
        'Return JSON only: {"requirementMatches":[{"requirement":"exact phrase from vacancy","factIds":["experience.0.description"],"kind":"direct|transferable","reason":"short explanation"}],"transferableSkills":[{"skill":"short skill label","factIds":["skills.0"],"reason":"short explanation"}],"gaps":[{"requirement":"exact phrase from vacancy","reason":"not yet evidenced in supplied profile"}],"followUpQuestions":["one focused question"]}.'
      ].join('\n')
    },
    {
      role: 'user',
      content: JSON.stringify({
        vacancy: { title: clean(vacancy.title, 200), description: vacancyText },
        candidateEvidence: evidence
      }).slice(0, 12000)
    }
  ];
  const primary = clean(env.AI_MODEL, 100) || MODELS[0];
  const models = [...new Set([primary, ...MODELS])];
  for (const model of models) {
    try {
      const output = await env.AI.run(model, { messages, max_tokens: 1100, temperature: 0.1 });
      const parsed = parseModelJson(output);
      if (!parsed) continue;
      const validIds = new Set(evidence.map((item) => item.id));
      const evidenceById = new Map(evidence.map((item) => [item.id, item]));
      const vacancyNormal = normalise(vacancyText);
      const validPhrase = (value) => {
        const phrase = normalise(value);
        return phrase.length >= 4 && vacancyNormal.includes(phrase);
      };
      const lexicalAnchor = (phrase, fact) => {
        const tokens = (value) => normalise(value).split(' ').filter(token => token.length > 3)
          .map(token => token.endsWith('s') && !token.endsWith('ss') ? token.slice(0, -1) : token);
        const factTokens = new Set(tokens(fact));
        return tokens(phrase).some(token => factTokens.has(token));
      };
      const requirementMatches = (Array.isArray(parsed.requirementMatches) ? parsed.requirementMatches : [])
        .slice(0, 12).map((item) => {
          const factIds = [...new Set((Array.isArray(item?.factIds) ? item.factIds : []).filter((id) => validIds.has(id) && lexicalAnchor(item?.requirement, evidenceById.get(id).text)))];
          return {
            requirement: clean(item?.requirement, 180),
            kind: item?.kind === 'direct' ? 'direct' : 'transferable',
            reason: clean(item?.reason, 280),
            evidence: factIds.map((id) => ({ id, text: evidenceById.get(id).text, source: evidenceById.get(id).source }))
          };
        }).filter((item) => validPhrase(item.requirement) && item.evidence.length);
      const transferableSkills = (Array.isArray(parsed.transferableSkills) ? parsed.transferableSkills : [])
        .slice(0, 8).map((item) => {
          const factIds = [...new Set((Array.isArray(item?.factIds) ? item.factIds : []).filter((id) => validIds.has(id) && lexicalAnchor(item?.skill, evidenceById.get(id).text)))];
          return {
            skill: clean(item?.skill, 100),
            reason: clean(item?.reason, 240),
            evidence: factIds.map((id) => ({ id, text: evidenceById.get(id).text }))
          };
        }).filter((item) => item.skill && item.evidence.length);
      const matchedRequirements = new Set(requirementMatches.map((item) => normalise(item.requirement)));
      const gaps = (Array.isArray(parsed.gaps) ? parsed.gaps : []).slice(0, 8)
        .map((item) => ({ requirement: clean(item?.requirement, 180), reason: clean(item?.reason, 180) }))
        .filter((item) => validPhrase(item.requirement) && !matchedRequirements.has(normalise(item.requirement)));
      const followUpQuestions = (Array.isArray(parsed.followUpQuestions) ? parsed.followUpQuestions : [])
        .map((item) => clean(item, 240))
        .filter((item) => item.length >= 12 && item.length <= 240).slice(0, 4);
      return {
        success: true,
        status: 'AI_EVIDENCE_ANALYSIS_READY',
        model,
        requirementMatches,
        transferableSkills,
        gaps,
        followUpQuestions,
        disclaimer: 'AI suggestions are evidence-linked prompts for candidate review, not a qualification or hiring decision.'
      };
    } catch { /* try the next supported model */ }
  }
  return { success: false, status: 'AI_ANALYSIS_FAILED', requirementMatches: [], transferableSkills: [], gaps: [], followUpQuestions: [] };
}


/**
 * Draft polished CV and cover-letter wording from the same evidence ledger.
 * The text is always a private review draft; candidate approval remains separate.
 */
export async function draftEmploymentNarrativeWithAI(env, profile = {}, vacancy = {}) {
  if (!env?.AI || typeof env.AI.run !== 'function') {
    return { success: false, status: 'AI_UNAVAILABLE' };
  }
  const evidence = buildEmploymentEvidenceLedger(profile);
  if (!evidence.length) return { success: false, status: 'NO_CANDIDATE_EVIDENCE' };
  const vacancyFacts = {
    title: clean(vacancy.title, 180),
    company: clean(vacancy.companyName || vacancy.company_name, 180),
    description: clean(vacancy.description, 3500)
  };
  const allowedNumbers = new Set(
    (evidence.map(item => item.text).join(' ') + ' ' + JSON.stringify(vacancyFacts))
      .match(/\b\d+(?:[.,]\d+)?\b/g) || []
  );
  const messages = [
    {
      role: 'system',
      content: [
        ...PLAIN_LANGUAGE_INSTRUCTIONS,
        'You are a professional CV and application writer for South African job seekers.',
        'The candidate may describe work informally, colloquially, or with imperfect grammar. Improve clarity, structure and professional wording without judging the person.',
        'Use only the supplied candidate evidence and vacancy facts. Do not invent qualifications, years, metrics, achievements, licences, authority, job titles, employers or responsibilities.',
        'Do not upgrade helping into managing, assisting into leading, exposure into expertise, or participation into ownership.',
        'Do not add numbers, dates, employers or qualifications that are not in the source evidence.',
        'Write a concise, professional third-person-free CV summary and a vacancy-specific cover letter in first person.',
        'Do not include the candidate name, phone, email, address, placeholders or unsupported claims.',
        'Return JSON only: {"professionalSummary":"...","coverLetter":"..."}'
      ].join('\n')
    },
    { role: 'user', content: JSON.stringify({ candidateEvidence: evidence, vacancy: vacancyFacts }).slice(0, 12000) }
  ];
  const primary = clean(env.AI_MODEL, 100) || MODELS[0];
  for (const model of [...new Set([primary, ...MODELS])]) {
    try {
      const output = await env.AI.run(model, { messages, max_tokens: 1000, temperature: 0.1 });
      const parsed = parseModelJson(output);
      if (!parsed) continue;
      const professionalSummary = clean(parsed.professionalSummary, 1000);
      const coverLetter = String(parsed.coverLetter ?? '').replace(/\r/g, '').split('\n')
        .map(line => clean(line, 240)).filter(Boolean).join('\n\n').slice(0, 2200);
      const generatedNumbers = (professionalSummary + ' ' + coverLetter).match(/\b\d+(?:[.,]\d+)?\b/g) || [];
      if (generatedNumbers.some(number => !allowedNumbers.has(number))) continue;
      if (professionalSummary.length < 30 || coverLetter.length < 60) continue;
      return {
        success: true,
        status: 'AI_NARRATIVE_DRAFT_READY',
        model,
        professionalSummary,
        coverLetter,
        reviewRequired: true,
        disclaimer: 'Private AI-assisted draft. Candidate must check every statement and approve the CV and application separately.'
      };
    } catch { /* try the next supported model */ }
  }
  return { success: false, status: 'AI_NARRATIVE_FAILED' };
}


/**
 * One-call semantic reranking for a shortlist of current vacancies.
 * Hard eligibility and location filters are applied by the deterministic
 * journey engine before this function is called. AI can only rank supplied
 * vacancy IDs and cite candidate evidence IDs; it cannot create facts.
 */
export async function rankEmploymentVacanciesWithAI(env, profile = {}, vacancies = []) {
  const empty = { success: false, status: 'AI_UNAVAILABLE', rankings: [] };
  if (!env?.AI || typeof env.AI.run !== 'function') return empty;
  const evidence = buildEmploymentEvidenceLedger(profile);
  if (!evidence.length) return { ...empty, status: 'NO_CANDIDATE_EVIDENCE' };
  const candidates = (Array.isArray(vacancies) ? vacancies : []).slice(0, 50).map((vacancy) => ({
    id: clean(vacancy.vacancy_id, 120),
    title: clean(vacancy.title, 180),
    company: clean(vacancy.company_name, 180),
    location: clean(vacancy.location, 180),
    description: clean(vacancy.description, 1800),
    requirements: clean(vacancy.raw_json ? (() => {
      try {
        const raw = JSON.parse(vacancy.raw_json);
        return JSON.stringify(raw.requirements || raw.qualifications || '');
      } catch { return ''; }
    })() : '', 700)
  })).filter((item) => item.id && item.title);
  if (!candidates.length) return { ...empty, status: 'NO_VACANCIES' };
  const messages = [
    {
      role: 'system',
      content: [
        ...PLAIN_LANGUAGE_INSTRUCTIONS,
        'You are a semantic job matching analyst for South African job seekers.',
        'Find direct and transferable fit, including informal work, practical skills and different wording for equivalent duties.',
        'Do not judge writing quality. Do not invent candidate facts, qualifications, licences, years, authority or experience.',
        'Only rank vacancy IDs supplied in the input. Every ranking must cite at least one exact candidate evidence ID.',
        'Do not decide legal eligibility or override hard requirements. Missing evidence is unknown, not proof the candidate lacks a skill.',
        'Prefer relevant work and realistic transferable fit over title similarity alone. Exclude vacancies with no defensible evidence link.',
        'Return JSON only: {"rankings":[{"vacancyId":"exact supplied ID","factIds":["exact evidence ID"],"kind":"direct|transferable","reason":"short evidence-based explanation","score":0}]}'
      ].join('\n')
    },
    {
      role: 'user',
      content: JSON.stringify({ candidateEvidence: evidence, vacancies: candidates }).slice(0, 24000)
    }
  ];
  const models = [...new Set([clean(env.AI_MODEL, 100) || MODELS[0], ...MODELS])];
  for (const model of models) {
    try {
      const parsed = parseModelJson(await env.AI.run(model, { messages, max_tokens: 1600, temperature: 0.1 }));
      if (!parsed || !Array.isArray(parsed.rankings)) continue;
      const allowedVacancies = new Set(candidates.map((item) => item.id));
      const vacancyById = new Map(candidates.map((item) => [item.id, item]));
      const evidenceById = new Map(evidence.map((item) => [item.id, item]));
      const seen = new Set();
      const rankings = parsed.rankings.slice(0, 50).map((item) => {
        const vacancyId = clean(item?.vacancyId, 120);
        const vacancy = vacancyById.get(vacancyId);
        const factIds = [...new Set((Array.isArray(item?.factIds) ? item.factIds : [])
          .filter((factId) => evidenceById.has(factId) &&
            hasVacancyEvidenceAnchor(vacancy, evidenceById.get(factId).text)))];
        if (!allowedVacancies.has(vacancyId) || !factIds.length || seen.has(vacancyId)) return null;
        seen.add(vacancyId);
        return {
          vacancyId,
          kind: item?.kind === 'direct' ? 'direct' : 'transferable',
          reason: clean(item?.reason, 240),
          score: Math.max(0, Math.min(100, Number(item?.score) || 0)),
          evidence: factIds.map((factId) => ({
            id: factId,
            text: evidenceById.get(factId).text,
            source: evidenceById.get(factId).source
          }))
        };
      }).filter(Boolean).sort((a, b) => b.score - a.score);
      if (rankings.length) return { success: true, status: 'AI_SEMANTIC_RANKING_READY', model, rankings };
    } catch { /* Try the next configured Workers AI model. */ }
  }
  return { ...empty, status: 'AI_RANKING_FAILED' };
}
