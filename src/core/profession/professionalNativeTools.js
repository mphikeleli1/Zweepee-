/**
 * In-house deterministic tools for the universal professional workspace.
 *
 * These tools are deliberately local and side-effect free. They do not call
 * external providers, claim professional approval, or replace competent review.
 */

const fail = (code) => ({ ok: false, code });
const finite = (value) => Number.isFinite(value) && Math.abs(value) <= 1e15;

function normaliseUnit(value) {
  return String(value || '').trim().toLowerCase().replace(/[²]/g, '2')
    .replace(/[³]/g, '3').replace(/\s+/g, ' ');
}

const UNIT_GROUPS = Object.freeze({
  length: Object.freeze({
    m: 1, metre: 1, meter: 1, metres: 1, meters: 1,
    mm: 0.001, millimetre: 0.001, millimeter: 0.001,
    cm: 0.01, centimetre: 0.01, centimeter: 0.01,
    km: 1000, kilometre: 1000, kilometer: 1000,
    in: 0.0254, inch: 0.0254, inches: 0.0254,
    ft: 0.3048, foot: 0.3048, feet: 0.3048,
    yd: 0.9144, yard: 0.9144, yards: 0.9144,
    mi: 1609.344, mile: 1609.344, miles: 1609.344
  }),
  area: Object.freeze({
    'm2': 1, 'square metre': 1, 'square meter': 1,
    'mm2': 1e-6, 'cm2': 1e-4, 'km2': 1e6,
    ha: 10000, hectare: 10000, hectares: 10000,
    acre: 4046.8564224, acres: 4046.8564224,
    'ft2': 0.09290304, 'square foot': 0.09290304,
    'in2': 0.00064516, 'square inch': 0.00064516
  }),
  volume: Object.freeze({
    'm3': 1, 'cubic metre': 1, 'cubic meter': 1,
    litre: 0.001, liter: 0.001, l: 0.001, ml: 1e-6,
    'cm3': 1e-6, 'mm3': 1e-9,
    'ft3': 0.028316846592, 'cubic foot': 0.028316846592,
    'in3': 1.6387064e-5, 'us gallon': 0.003785411784,
    gallon: 0.003785411784
  }),
  mass: Object.freeze({
    kg: 1, kilogram: 1, kilograms: 1, g: 0.001, gram: 0.001,
    grams: 0.001, mg: 1e-6, tonne: 1000, tonnes: 1000,
    t: 1000, lb: 0.45359237, lbs: 0.45359237,
    pound: 0.45359237, pounds: 0.45359237, oz: 0.028349523125
  }),
  pressure: Object.freeze({
    pa: 1, kpa: 1000, mpa: 1e6, bar: 100000,
    mbar: 100, psi: 6894.757293168, atm: 101325
  }),
  energy: Object.freeze({
    j: 1, joule: 1, joules: 1, kj: 1000,
    mj: 1e6, wh: 3600, kwh: 3600000, cal: 4.184, kcal: 4184
  }),
  power: Object.freeze({ w: 1, watt: 1, watts: 1, kw: 1000, mw: 1e6, hp: 745.699871582 }),
  speed: Object.freeze({ 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, knot: 0.514444444444, knots: 0.514444444444 })
});

function resolveUnit(unit) {
  const key = normaliseUnit(unit);
  for (const [dimension, units] of Object.entries(UNIT_GROUPS)) {
    if (Object.prototype.hasOwnProperty.call(units, key)) {
      return { dimension, factor: units[key], canonical: key };
    }
  }
  return null;
}

function evaluateArithmetic(expression) {
  if (typeof expression !== 'string' || !expression.trim() || expression.length > 240) {
    return fail('CALCULATION_EXPRESSION_INVALID');
  }
  const source = expression.replace(/\s+/g, '');
  let index = 0;
  let operations = 0;
  const peek = () => source[index];
  const take = () => source[index++];

  function primary() {
    if (peek() === '+') { take(); return primary(); }
    if (peek() === '-') { take(); return -primary(); }
    if (peek() === '(') {
      take();
      const value = addSub();
      if (take() !== ')') throw new Error('CALCULATION_PARENTHESES_INVALID');
      return value;
    }
    const start = index;
    while (/[0-9.]/.test(peek() || '')) take();
    const token = source.slice(start, index);
    if (!token || !/^\d+(\.\d+)?$|^\.\d+$/.test(token)) {
      throw new Error('CALCULATION_TOKEN_INVALID');
    }
    const value = Number(token);
    if (!finite(value)) throw new Error('CALCULATION_VALUE_OUT_OF_RANGE');
    return value;
  }
  function power() {
    let left = primary();
    if (peek() === '^') {
      take();
      const right = power();
      if (Math.abs(right) > 12) throw new Error('CALCULATION_EXPONENT_OUT_OF_RANGE');
      left = left ** right;
    }
    if (!finite(left)) throw new Error('CALCULATION_RESULT_OUT_OF_RANGE');
    return left;
  }
  function multiplyDivide() {
    let value = power();
    while (peek() === '*' || peek() === '/') {
      const op = take();
      const right = power();
      if (op === '/' && right === 0) throw new Error('CALCULATION_DIVISION_BY_ZERO');
      value = op === '*' ? value * right : value / right;
      if (!finite(value)) throw new Error('CALCULATION_RESULT_OUT_OF_RANGE');
      operations++;
    }
    return value;
  }
  function addSub() {
    let value = multiplyDivide();
    while (peek() === '+' || peek() === '-') {
      const op = take();
      const right = multiplyDivide();
      value = op === '+' ? value + right : value - right;
      if (!finite(value)) throw new Error('CALCULATION_RESULT_OUT_OF_RANGE');
      operations++;
    }
    return value;
  }
  try {
    const value = addSub();
    if (index !== source.length) return fail('CALCULATION_TOKEN_INVALID');
    if (operations > 80) return fail('CALCULATION_COMPLEXITY_LIMIT');
    return { ok: true, value, expression };
  } catch (error) {
    return fail(error?.message || 'CALCULATION_FAILED');
  }
}

const TOOL_DESCRIPTORS = Object.freeze([
  Object.freeze({
    toolId: 'professional.calculator',
    name: 'Professional calculator',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    description: 'Evaluate bounded arithmetic expressions without executing code.',
    input: Object.freeze(['expression']),
    sideEffects: false,
    professionalSignOff: false
  }),
  Object.freeze({
    toolId: 'professional.unit_converter',
    name: 'Measurement unit converter',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    description: 'Convert supported length, area, volume, mass, pressure, energy, power and speed units.',
    input: Object.freeze(['value', 'fromUnit', 'toUnit']),
    sideEffects: false,
    professionalSignOff: false
  }),
  Object.freeze({
    toolId: 'professional.percentage',
    name: 'Percentage calculator',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    description: 'Calculate a percentage of a value or apply a percentage increase or decrease.',
    input: Object.freeze(['value', 'rate', 'operation']),
    sideEffects: false,
    professionalSignOff: false
  }),
  Object.freeze({
    toolId: 'professional.statistics',
    name: 'Descriptive statistics',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    description: 'Calculate count, sum, mean, median, minimum, maximum, range and population standard deviation for supplied numeric values.',
    input: Object.freeze(['values']),
    sideEffects: false,
    professionalSignOff: false
  }),
  Object.freeze({
    toolId: 'professional.dataset_profile',
    name: 'Dataset quality profiler',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    description: 'Profile a supplied rectangular dataset for missing values, distinct values, duplicate rows and numeric column summaries without inferring meaning.',
    input: Object.freeze(['columns', 'rows']),
    sideEffects: false,
    professionalSignOff: false
  }),
  Object.freeze({
    toolId: 'professional.document_assemble',
    name: 'Professional document assembler',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    description: 'Assemble explicitly supplied document sections into a clean Markdown work product without inventing content.',
    input: Object.freeze(['title', 'documentType', 'sections']),
    sideEffects: false,
    professionalSignOff: false
  }),
  Object.freeze({
    toolId: 'professional.knowledge_synthesis',
    name: 'Professional knowledge synthesis',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    description: 'Build a traceable professional knowledge atlas from saved knowledge, research and evidence, grouping only explicit shared tags and preserving source links and verification gaps.',
    input: Object.freeze(['title', 'focus', 'knowledge', 'sources', 'evidence']),
    sideEffects: false,
    professionalSignOff: false
  }),
  Object.freeze({
    toolId: 'professional.research_compare',
    name: 'Professional research comparison',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    description: 'Compare saved research source metadata, recorded notes, dates and verification gaps without inventing findings or deciding which source is authoritative.',
    input: Object.freeze(['title', 'query', 'sources']),
    sideEffects: false,
    professionalSignOff: false
  }),
  Object.freeze({
    toolId: 'professional.evidence_report',
    name: 'Evidence-to-report compiler',
    kind: 'NATIVE_DETERMINISTIC',
    availability: 'BUILT_IN',
    description: 'Compile supplied evidence and report sections into a traceable draft with source register, evidence links and explicit gaps.',
    input: Object.freeze(['title', 'documentType', 'sections', 'evidence']),
    sideEffects: false,
    professionalSignOff: false
  })
]);

export function createProfessionalNativeTools() {
  return Object.freeze({
    list() {
      return TOOL_DESCRIPTORS.map((tool) => ({ ...tool, input: [...tool.input] }));
    },
    run({ toolId, input } = {}) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        return fail('PROFESSIONAL_TOOL_INPUT_INVALID');
      }
      if (toolId === 'professional.calculator') {
        const result = evaluateArithmetic(input.expression);
        return result.ok ? {
          ok: true, toolId, toolVersion: 1, result: result.value,
          expression: result.expression, provenance: 'DETERMINISTIC_IN_HOUSE_CALCULATION',
          professionalSignOff: false
        } : result;
      }
      if (toolId === 'professional.unit_converter') {
        if (!finite(input.value)) return fail('UNIT_CONVERSION_VALUE_INVALID');
        const from = resolveUnit(input.fromUnit);
        const to = resolveUnit(input.toUnit);
        if (!from || !to) return fail('UNIT_CONVERSION_UNIT_UNSUPPORTED');
        if (from.dimension !== to.dimension) return fail('UNIT_CONVERSION_DIMENSION_MISMATCH');
        const result = input.value * from.factor / to.factor;
        if (!finite(result)) return fail('UNIT_CONVERSION_RESULT_OUT_OF_RANGE');
        return {
          ok: true, toolId, toolVersion: 1, inputValue: input.value,
          fromUnit: from.canonical, toUnit: to.canonical, result,
          dimension: from.dimension,
          provenance: 'DETERMINISTIC_IN_HOUSE_UNIT_CONVERSION',
          professionalSignOff: false
        };
      }
      if (toolId === 'professional.percentage') {
        if (!finite(input.value) || !finite(input.rate) ||
            !['of', 'increase', 'decrease'].includes(input.operation)) {
          return fail('PERCENTAGE_INPUT_INVALID');
        }
        const result = input.operation === 'of'
          ? input.value * input.rate / 100
          : input.operation === 'increase'
            ? input.value * (1 + input.rate / 100)
            : input.value * (1 - input.rate / 100);
        if (!finite(result)) return fail('PERCENTAGE_RESULT_OUT_OF_RANGE');
        return {
          ok: true, toolId, toolVersion: 1, value: input.value,
          rate: input.rate, operation: input.operation, result,
          provenance: 'DETERMINISTIC_IN_HOUSE_PERCENTAGE_CALCULATION',
          professionalSignOff: false
        };
      }
      if (toolId === 'professional.statistics') {
        const values = Array.isArray(input.values) ? input.values : null;
        if (!values || values.length < 1 || values.length > 500 ||
            values.some((value) => !finite(value))) {
          return fail('STATISTICS_VALUES_INVALID');
        }
        const sorted = [...values].sort((a, b) => a - b);
        const sum = values.reduce((total, value) => total + value, 0);
        const mean = sum / values.length;
        const middle = Math.floor(sorted.length / 2);
        const median = sorted.length % 2
          ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
        const variance = values.reduce((total, value) => total + ((value - mean) ** 2), 0) / values.length;
        const standardDeviation = Math.sqrt(variance);
        if (![sum, mean, median, standardDeviation].every(finite)) {
          return fail('STATISTICS_RESULT_OUT_OF_RANGE');
        }
        return {
          ok: true, toolId, toolVersion: 1,
          count: values.length, sum, mean, median,
          minimum: sorted[0], maximum: sorted[sorted.length - 1],
          range: sorted[sorted.length - 1] - sorted[0],
          populationStandardDeviation: standardDeviation,
          provenance: 'DETERMINISTIC_IN_HOUSE_DESCRIPTIVE_STATISTICS',
          professionalSignOff: false
        };
      }
      if (toolId === 'professional.knowledge_synthesis') {
        const title = typeof input.title === 'string' ? input.title.trim() : 'Professional knowledge atlas';
        const focus = typeof input.focus === 'string' ? input.focus.trim() : '';
        const knowledge = input.knowledge;
        const sources = input.sources;
        const evidence = input.evidence;
        if (!title || title.length > 180 || focus.length > 500 ||
            !Array.isArray(knowledge) || knowledge.length > 100 ||
            !Array.isArray(sources) || sources.length > 100 ||
            !Array.isArray(evidence) || evidence.length > 100 ||
            knowledge.length + sources.length + evidence.length < 1 ||
            knowledge.length + sources.length + evidence.length > 200) {
          return fail('PROFESSIONAL_KNOWLEDGE_SYNTHESIS_INPUT_INVALID');
        }
        if (knowledge.some((item) => !item || typeof item !== 'object' || Array.isArray(item) ||
            typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(item.id) ||
            typeof item.title !== 'string' || !item.title.trim() ||
            typeof item.content !== 'string' || !item.content.trim() || item.content.length > 10000 ||
            (item.tags !== undefined && (!Array.isArray(item.tags) || item.tags.length > 30)))) {
          return fail('PROFESSIONAL_KNOWLEDGE_SYNTHESIS_KNOWLEDGE_INVALID');
        }
        if (sources.some((item) => !item || typeof item !== 'object' || Array.isArray(item) ||
            typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(item.id) ||
            typeof item.title !== 'string' || !item.title.trim())) {
          return fail('PROFESSIONAL_KNOWLEDGE_SYNTHESIS_SOURCE_INVALID');
        }
        if (evidence.some((item) => !item || typeof item !== 'object' || Array.isArray(item) ||
            typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(item.id) ||
            typeof item.description !== 'string' || !item.description.trim())) {
          return fail('PROFESSIONAL_KNOWLEDGE_SYNTHESIS_EVIDENCE_INVALID');
        }
        const allIds = [...knowledge, ...sources, ...evidence].map((item) => item.id);
        if (new Set(allIds).size !== allIds.length) return fail('PROFESSIONAL_KNOWLEDGE_SYNTHESIS_DUPLICATE_ID');
        const knownSourceIds = new Set([...sources, ...evidence].map((item) => item.id));
        const unresolvedKnowledgeReferences = knowledge.flatMap((item) =>
          (Array.isArray(item.sourceReferences) ? item.sourceReferences : [])
            .filter((reference) => typeof reference === 'string' && reference.trim() && !knownSourceIds.has(reference.trim()))
            .map((reference) => ({ knowledgeId: item.id, reference: reference.trim() }))
        );
        const tagGroups = new Map();
        for (const item of knowledge) {
          for (const rawTag of item.tags || []) {
            if (typeof rawTag !== 'string' || !rawTag.trim()) continue;
            const tag = rawTag.trim().slice(0, 80);
            const key = tag.toLocaleLowerCase();
            if (!tagGroups.has(key)) tagGroups.set(key, { tag, knowledgeIds: [] });
            tagGroups.get(key).knowledgeIds.push(item.id);
          }
        }
        const sharedTags = [...tagGroups.values()].filter((group) => group.knowledgeIds.length > 1);
        const lines = ['# ' + title, '',
          focus ? '**Focus:** ' + focus : '**Focus:** General professional knowledge', '',
          '## Reusable knowledge'];
        for (const item of knowledge) {
          lines.push('### [' + item.id + '] ' + item.title.trim());
          lines.push(item.content.trim());
          if (Array.isArray(item.tags) && item.tags.length) lines.push('Tags: ' + item.tags.join(', '));
          if (Array.isArray(item.sourceReferences) && item.sourceReferences.length) {
            lines.push('Recorded source references: ' + item.sourceReferences.join(', '));
          }
          lines.push('Provenance: USER_RECORDED_KNOWLEDGE; content not independently validated.', '');
        }
        lines.push('## Shared recorded themes');
        if (sharedTags.length) {
          for (const group of sharedTags) lines.push('- ' + group.tag + ': ' + group.knowledgeIds.map((id) => '[' + id + ']').join(', '));
        } else {
          lines.push('- No repeated explicit tags were found. No themes have been inferred from wording.');
        }
        lines.push('', '## Research source index');
        if (sources.length) {
          for (const item of sources) {
            lines.push('- [' + item.id + '] ' + item.title +
              ' — ' + (item.publisher || 'publisher not recorded') +
              ' — ' + (item.url || 'URL not recorded') +
              ' — ' + (item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED'));
          }
        } else lines.push('- No saved research sources included.');
        lines.push('', '## Evidence index');
        if (evidence.length) {
          for (const item of evidence) lines.push('- [' + item.id + '] ' + item.description +
            (item.reference ? ' — ' + item.reference : '') +
            ' — ' + (item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED'));
        } else lines.push('- No evidence-library items included.');
        const gaps = [];
        if (!knowledge.length) gaps.push('No reusable knowledge entries are saved.');
        if (!sources.length) gaps.push('No research sources are linked in this synthesis.');
        if (!evidence.length) gaps.push('No evidence-library items are linked in this synthesis.');
        if (sources.some((item) => !item.url)) gaps.push('One or more research sources have no recorded URL.');
        if (sources.some((item) => !item.publisher)) gaps.push('One or more research sources have no recorded publisher.');
        if (sources.some((item) => (item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED') !== 'VERIFIED')) gaps.push('Some or all research sources remain unverified.');
        if (evidence.some((item) => (item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED') !== 'VERIFIED')) gaps.push('Some or all evidence items remain unverified.');
        if (unresolvedKnowledgeReferences.length) gaps.push(unresolvedKnowledgeReferences.length + ' knowledge source references do not match an included saved research or evidence ID.');
        lines.push('', '## Knowledge gaps and limits',
          ...(gaps.length ? gaps.map((gap) => '- ' + gap) : ['- No structural gaps detected by this compilation.']),
          ...(unresolvedKnowledgeReferences.length ? unresolvedKnowledgeReferences.map((item) => '- Unresolved source reference in knowledge [' + item.knowledgeId + ']: ' + item.reference) : []),
          '- Shared tags are recorded labels, not proof that entries agree or describe the same underlying fact.',
          '- This atlas preserves knowledge and provenance; it does not independently validate, reconcile or endorse any content.',
          '- Review source originals, resolve contradictions and confirm applicability before professional reliance.',
          '',
          '**Review status:** Draft knowledge aid. Not a verified body of professional knowledge, opinion, certification or sign-off.');
        const content = lines.join('\n');
        if (content.length > 20000) return fail('PROFESSIONAL_KNOWLEDGE_SYNTHESIS_TOO_LONG');
        return {
          ok: true, toolId, toolVersion: 1, title, documentType: 'PROFESSIONAL_KNOWLEDGE_ATLAS',
          content, knowledgeCount: knowledge.length, sourceCount: sources.length,
          evidenceCount: evidence.length, sharedTagCount: sharedTags.length, gapCount: gaps.length + unresolvedKnowledgeReferences.length, unresolvedReferenceCount: unresolvedKnowledgeReferences.length,
          evidence: [
            ...knowledge.map((item) => ({ description: item.title, sourceEvidenceId: item.id,
              provenance: 'USER_RECORDED_KNOWLEDGE', verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED' })),
            ...sources.map((item) => ({ description: item.title, ...(item.url ? { reference: item.url } : {}),
              sourceEvidenceId: item.id, provenance: 'SAVED_RESEARCH_REGISTER',
              verificationStatus: item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED' })),
            ...evidence.map((item) => ({ description: item.description, ...(item.reference ? { reference: item.reference } : {}),
              sourceEvidenceId: item.id, provenance: item.provenance || 'SAVED_EVIDENCE_LIBRARY',
              verificationStatus: item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED' }))
          ],
          provenance: 'DETERMINISTIC_COMPILATION_OF_SAVED_KNOWLEDGE_RESEARCH_AND_EVIDENCE',
          professionalSignOff: false
        };
      }
      if (toolId === 'professional.research_compare') {
        const title = typeof input.title === 'string' ? input.title.trim() : 'Professional research comparison';
        const query = typeof input.query === 'string' ? input.query.trim() : '';
        const sources = input.sources;
        if (!title || title.length > 180 || query.length > 500 ||
            !Array.isArray(sources) || sources.length < 1 || sources.length > 50) {
          return fail('PROFESSIONAL_RESEARCH_COMPARISON_INPUT_INVALID');
        }
        if (sources.some((source) => !source || typeof source !== 'object' || Array.isArray(source) ||
            typeof source.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(source.id) ||
            typeof source.title !== 'string' || !source.title.trim() || source.title.length > 300 ||
            (source.notes != null && (typeof source.notes !== 'string' || source.notes.length > 8000)))) {
          return fail('PROFESSIONAL_RESEARCH_COMPARISON_SOURCE_INVALID');
        }
        if (new Set(sources.map((source) => source.id)).size !== sources.length) {
          return fail('PROFESSIONAL_RESEARCH_COMPARISON_DUPLICATE_ID');
        }
        const seenUrls = new Set();
        const rows = sources.map((source) => {
          const url = typeof source.url === 'string' && source.url.trim() ? source.url.trim() : null;
          const duplicateUrl = url ? seenUrls.has(url.toLowerCase()) : false;
          if (url) seenUrls.add(url.toLowerCase());
          const gaps = [];
          if (!source.publisher) gaps.push('publisher missing');
          if (!source.sourceType || source.sourceType === 'UNSPECIFIED') gaps.push('source type missing');
          if (source.publishedAt == null) gaps.push('publication date missing');
          if (!source.jurisdiction) gaps.push('jurisdiction not recorded');
          if (!url) gaps.push('source URL missing');
          if (!source.notes) gaps.push('no abstract or notes recorded');
          if ((source.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED') !== 'VERIFIED') gaps.push('not independently verified');
          return { ...source, url, duplicateUrl, gaps };
        });
        const lines = ['# ' + title, '',
          query ? '**Research question:** ' + query : '**Research question:** Not specified', '',
          '## Source comparison'];
        for (const source of rows) {
          lines.push('### [' + source.id + '] ' + source.title.trim());
          lines.push('- Publisher: ' + (source.publisher || 'Not recorded'));
          lines.push('- Source type: ' + (source.sourceType || 'Not recorded'));
          const publicationDate = source.publishedAt == null ? null : new Date(source.publishedAt);
          lines.push('- Publication date: ' + (publicationDate && Number.isFinite(publicationDate.getTime()) ? publicationDate.toISOString() : 'Not recorded or invalid'));
          lines.push('- Jurisdiction: ' + (source.jurisdiction || 'Not recorded'));
          lines.push('- Topic: ' + (source.topic || 'Not recorded'));
          lines.push('- Effective period: ' + (source.effectiveFrom || 'Not recorded') + ' to ' + (source.effectiveTo || 'Not recorded'));
          lines.push('- Recorded status: ' + (source.sourceStatus || 'STATUS_UNKNOWN'));
          lines.push('- Verification: ' + (source.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED'));
          lines.push('- URL: ' + (source.url || 'Not recorded'));
          lines.push('- Recorded notes/abstract: ' + (source.notes || 'None recorded'));
          if (source.duplicateUrl) lines.push('- Attention: URL duplicates an earlier source entry.');
          if (source.gaps.length) lines.push('- Gaps: ' + source.gaps.join('; '));
          lines.push('');
        }
        const duplicateCount = rows.filter((source) => source.duplicateUrl).length;
        const gapCount = rows.reduce((total, source) => total + source.gaps.length, 0);
        lines.push('## Comparison limitations',
          '- This comparison reports stored metadata and notes only; it does not validate the source or independently reconcile claims.',
          '- It does not determine which source is authoritative, accurate, applicable or current.',
          '- Apparent differences in metadata are not proof that source contents conflict.',
          '- A competent professional must inspect the original sources and resolve contradictions before relying on them.',
          '',
          '**Review status:** Draft research aid. Not a verified literature review, professional opinion or sign-off.');
        const content = lines.join('\\n');
        if (content.length > 20000) return fail('PROFESSIONAL_RESEARCH_COMPARISON_TOO_LONG');
        return {
          ok: true, toolId, toolVersion: 1, title, documentType: 'RESEARCH_COMPARISON',
          content, sourceCount: rows.length, gapCount, duplicateUrlCount: duplicateCount,
          evidence: rows.map((source) => ({
            description: source.title.trim(), ...(source.url ? { reference: source.url } : {}),
            sourceEvidenceId: source.id, provenance: 'SAVED_RESEARCH_REGISTER',
            verificationStatus: source.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED'
          })),
          provenance: 'DETERMINISTIC_COMPARISON_OF_SAVED_RESEARCH_METADATA_AND_NOTES',
          professionalSignOff: false
        };
      }
      if (toolId === 'professional.evidence_report') {
        const title = typeof input.title === 'string' ? input.title.trim() : '';
        const documentType = typeof input.documentType === 'string' ? input.documentType.trim() : 'PROFESSIONAL_REPORT';
        const sections = input.sections;
        const evidence = input.evidence;
        if (!title || title.length > 180 || !/^[A-Z_]{2,40}$/.test(documentType) ||
            !Array.isArray(sections) || sections.length < 1 || sections.length > 40 ||
            !Array.isArray(evidence) || evidence.length > 100) {
          return fail('PROFESSIONAL_EVIDENCE_REPORT_INPUT_INVALID');
        }
        if (sections.some((section) => !section || typeof section !== 'object' ||
            Array.isArray(section) || typeof section.heading !== 'string' ||
            !section.heading.trim() || section.heading.length > 160 ||
            typeof section.content !== 'string' || !section.content.trim() ||
            section.content.length > 6000 ||
            (section.evidenceRefs !== undefined && (!Array.isArray(section.evidenceRefs) ||
              section.evidenceRefs.some((ref) => typeof ref !== 'string' || !ref.trim() || ref.length > 100))))) {
          return fail('PROFESSIONAL_EVIDENCE_REPORT_SECTION_INVALID');
        }
        if (evidence.some((item) => !item || typeof item !== 'object' || Array.isArray(item) ||
            typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(item.id) ||
            typeof item.description !== 'string' || !item.description.trim() || item.description.length > 1000 ||
            (item.reference !== undefined && (typeof item.reference !== 'string' || item.reference.length > 500)))) {
          return fail('PROFESSIONAL_EVIDENCE_REPORT_EVIDENCE_INVALID');
        }
        if (new Set(evidence.map((item) => item.id)).size !== evidence.length) {
          return fail('PROFESSIONAL_EVIDENCE_ID_DUPLICATE');
        }
        const evidenceIds = new Set(evidence.map((item) => item.id));
        const referenced = new Set(sections.flatMap((section) => section.evidenceRefs || []));
        const unresolved = [...referenced].filter((id) => !evidenceIds.has(id));
        const unreferenced = evidence.filter((item) => !referenced.has(item.id)).map((item) => item.id);
        const body = sections.map((section) =>
          '## ' + section.heading.trim() + '\\n\\n' + section.content.trim() +
          ((section.evidenceRefs || []).length
            ? '\\n\\nEvidence references: ' + section.evidenceRefs.join(', ')
            : '\\n\\nEvidence references: None supplied')
        ).join('\\n\\n');
        const sourceRegister = evidence.length
          ? evidence.map((item) => '- **' + item.id + '** — ' + item.description.trim() +
            (item.reference ? ' (' + item.reference + ')' : '') +
            ' — verification: NOT_INDEPENDENTLY_VERIFIED').join('\\n')
          : 'No evidence items supplied.';
        const gapRegister = [
          ...(unresolved.length ? ['Evidence references not found: ' + unresolved.join(', ')] : []),
          ...(unreferenced.length ? ['Evidence not linked to a report section: ' + unreferenced.join(', ')] : []),
          ...(!evidence.length ? ['No evidence was supplied.'] : [])
        ];
        const content = '# ' + title + '\\n\\n' + body +
          '\\n\\n## Evidence register\\n\\n' + sourceRegister +
          '\\n\\n## Evidence gaps and limitations\\n\\n' +
          (gapRegister.length ? gapRegister.map((gap) => '- ' + gap).join('\\n') :
            '- No missing or unlinked evidence references were detected by this structural check.') +
          '\\n\\n**Review status:** Draft. Evidence has not been independently verified. This report is not a professional opinion, certification, approval or sign-off.';
        if (content.length > 20000) return fail('PROFESSIONAL_EVIDENCE_REPORT_TOO_LONG');
        return {
          ok: true, toolId, toolVersion: 1, title, documentType, content,
          sectionCount: sections.length, evidenceCount: evidence.length,
          evidence: evidence.map((item) => ({
            description: item.description.trim(),
            ...(item.reference ? { reference: item.reference } : {}),
            sourceEvidenceId: item.id,
            provenance: 'USER_SUPPLIED_SOURCE',
            verificationStatus: 'NOT_INDEPENDENTLY_VERIFIED'
          })),
          unresolvedEvidenceReferences: unresolved, unreferencedEvidenceIds: unreferenced,
          gapCount: gapRegister.length, characterCount: content.length,
          provenance: 'DETERMINISTIC_COMPILATION_OF_USER_SUPPLIED_SECTIONS_AND_EVIDENCE',
          professionalSignOff: false
        };
      }
      if (toolId === 'professional.document_assemble') {
        const title = typeof input.title === 'string' ? input.title.trim() : '';
        const documentType = typeof input.documentType === 'string' ? input.documentType.trim() : 'PROFESSIONAL_DOCUMENT';
        const sections = input.sections;
        if (!title || title.length > 180 ||
            !/^[A-Z_]{2,40}$/.test(documentType) ||
            !Array.isArray(sections) || sections.length < 1 || sections.length > 40) {
          return fail('PROFESSIONAL_DOCUMENT_INPUT_INVALID');
        }
        if (sections.some((section) => !section || typeof section !== 'object' ||
            Array.isArray(section) || typeof section.heading !== 'string' ||
            !section.heading.trim() || section.heading.length > 160 ||
            typeof section.content !== 'string' || !section.content.trim() ||
            section.content.length > 6000)) {
          return fail('PROFESSIONAL_DOCUMENT_SECTION_INVALID');
        }
        const body = sections.map((section) =>
          '## ' + section.heading.trim() + '\\n\\n' + section.content.trim()
        ).join('\\n\\n');
        const content = '# ' + title + '\\n\\n' + body;
        if (content.length > 20000) return fail('PROFESSIONAL_DOCUMENT_TOO_LONG');
        return {
          ok: true, toolId, toolVersion: 1, title, documentType, content,
          sectionCount: sections.length, characterCount: content.length,
          provenance: 'DETERMINISTIC_ASSEMBLY_OF_USER_SUPPLIED_CONTENT',
          professionalSignOff: false
        };
      }
      if (toolId === 'professional.dataset_profile') {
        const columns = input.columns;
        const rows = input.rows;
        if (!Array.isArray(columns) || columns.length < 1 || columns.length > 40 ||
            columns.some((name) => typeof name !== 'string' || !name.trim() || name.length > 120) ||
            new Set(columns.map((name) => name.trim().toLowerCase())).size !== columns.length ||
            !Array.isArray(rows) || rows.length < 1 || rows.length > 200) {
          return fail('DATASET_PROFILE_INPUT_INVALID');
        }
        if (rows.some((row) => !Array.isArray(row) || row.length !== columns.length ||
            row.some((value) => value !== null && value !== '' &&
              typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean'))) {
          return fail('DATASET_PROFILE_ROWS_INVALID');
        }
        const rowKeys = rows.map((row) => JSON.stringify(row));
        const duplicateRows = rowKeys.length - new Set(rowKeys).size;
        const columnProfiles = columns.map((name, index) => {
          const values = rows.map((row) => row[index]);
          const present = values.filter((value) => value !== null && value !== '');
          const numeric = present.filter((value) => typeof value === 'number' && finite(value));
          const uniqueValues = new Set(present.map((value) => JSON.stringify(value))).size;
          let numericSummary = null;
          if (numeric.length) {
            const sorted = [...numeric].sort((a, b) => a - b);
            const sum = numeric.reduce((total, value) => total + value, 0);
            numericSummary = {
              numericCount: numeric.length,
              sum,
              mean: sum / numeric.length,
              minimum: sorted[0],
              maximum: sorted[sorted.length - 1]
            };
          }
          return {
            column: name,
            missingCount: values.length - present.length,
            distinctCount: uniqueValues,
            numericSummary
          };
        });
        return {
          ok: true, toolId, toolVersion: 1,
          rowCount: rows.length, columnCount: columns.length,
          duplicateRowCount: duplicateRows, columns: columnProfiles,
          provenance: 'DETERMINISTIC_IN_HOUSE_DATASET_PROFILE',
          interpretation: 'DESCRIPTIVE_ONLY_NO_CAUSAL_OR_DOMAIN_INFERENCE',
          professionalSignOff: false
        };
      }
      return fail('PROFESSIONAL_TOOL_NOT_FOUND');
    }
  });
}
