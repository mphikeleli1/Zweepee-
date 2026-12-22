/**
 * Universal professional work engine.
 *
 * Converts a profession/specialist workspace into an actionable, traceable
 * work system: method, ordered work packages, evidence, deliverables, risks,
 * acceptance checks and human decision points. Natural-language interpretation
 * remains the AI layer's responsibility; this engine structures the work.
 * It never grants professional authority or performs external actions.
 */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (value) => Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item.trim()) : [];
const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (isRecord(value)) return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  return value;
};

const PROFESSIONAL_OPERATING_PROMISE = Object.freeze({
  purpose: 'Act as the professional’s work partner and operating memory, not merely a question-answering chatbot.',
  capabilities: Object.freeze([
    'Keep an organised picture of active projects, cases, clients, tasks, decisions and deliverables.',
    'Turn conversations, notes and source material into traceable work products and reusable records.',
    'Prepare reports, plans, analyses, correspondence, registers, proposals and other profession-appropriate drafts.',
    'Track open actions, dependencies, blockers, decisions, evidence gaps and quality checks.',
    'Remember why decisions were made and preserve the history of changes.',
    'Prepare concise briefings, handovers, meeting preparation and progress summaries.',
    'Check work against stated requirements and surface contradictions, omissions and unsupported claims.',
    'Coordinate approved steps across connected tools without exceeding permissions.',
    'Learn the professional’s confirmed working methods and improve proposed workflows without silently changing them.'
  ]),
  safeguards: Object.freeze([
    'A draft is not an approved professional opinion, signed report or submitted deliverable.',
    'A remembered preference is not permission to act.',
    'A suggested tool is not a connected integration.',
    'A generated checklist is not proof that a legal, technical or professional requirement is current.',
    'The professional remains accountable for judgement, regulated decisions and sign-off.'
  ])
});

const UNIVERSAL_WORK_CONTROLS = Object.freeze([
  'Confirm the real-world outcome and who is affected.',
  'Confirm mandate, authority, consent, scope and decision owners.',
  'Use current, jurisdiction-appropriate methods and requirements; verify sources and versions.',
  'Keep evidence, assumptions, estimates, interpretations and professional conclusions distinct.',
  'Maintain traceable records, versions, decisions, dependencies and outstanding actions.',
  'Check quality and risks before review or release.',
  'Require competent human review and accountable approval wherever required.',
  'Never claim a tool, integration, qualification, registration or authority that has not been verified.',
  'Never perform external actions without verified capability, permission and required explicit approval.',
  'Propose material changes; do not silently alter approved scope, records or responsibilities.'
]);

function chooseSource(context = {}) {
  const specialist = context.professionalSpecialistProfile;
  const discipline = context.disciplineBlueprint;
  const workspace = context.professionalWorkspacePack;
  const industrial = context.industrialPsychologyWorkSystem;
  const industrialArea = context.industrialPsychologyPracticeArea;
  const industrialPlan = context.industrialPsychologyWorkPlan;
  const industrialSource = industrial && industrialArea ? {
    id: industrial.id + ':' + industrialArea.id,
    profession: industrial.profession,
    knowledge: industrialArea.knowledge,
    workflow: industrialPlan?.workflow?.map((step) => step.instruction) || industrialArea.workflow,
    deliverables: industrialArea.deliverables,
    evidence: industrialArea.evidence,
    risks: industrialArea.risks,
    tools: industrial.toolCategories,
    standardsToVerify: industrial.southAfricaRequirementsToVerify
  } : null;
  // User-defined professional profiles are the universal fallback. A new,
  // hybrid or uncatalogued profession must not be excluded by our registry.
  const userDefinedSource = {
    id: 'user-defined-professional-work-profile',
    profession: context.profession?.title || null,
    knowledge: list(context.responsibilities),
    workflow: list(context.workflows),
    deliverables: list(context.deliverables),
    evidence: list(context.evidenceRequirements),
    risks: list(context.knownRisks),
    tools: list(context.availableTools),
    standardsToVerify: list(context.requiredStandards)
  };
  const source = industrialSource || specialist || discipline || workspace ||
    (userDefinedSource.workflow.length || userDefinedSource.knowledge.length
      ? userDefinedSource
      : null);
  if (!source) return null;
  const merge = (...values) => [...new Set(values.flatMap(list))];
  return {
    profession: industrial?.profession || context.profession?.title || null,
    specialisation: context.requestedSpecialisation || null,
    knowledge: merge(source.knowledge || source.methods || source.capabilities, userDefinedSource.knowledge),
    workflow: merge(source.workflow || source.workflows || source.processes, userDefinedSource.workflow),
    deliverables: merge(source.deliverables || source.outputs, userDefinedSource.deliverables),
    evidence: merge(source.evidence || source.requiredEvidence, userDefinedSource.evidence),
    risks: merge(source.risks || source.riskFactors, userDefinedSource.risks),
    tools: merge(source.tools || source.toolCategories, userDefinedSource.tools),
    standardsToVerify: merge(source.standardsToVerify || source.standards || source.requirementsToVerify, userDefinedSource.standardsToVerify),
    sourceId: source.id || null
  };
}

/**
 * Build a concrete professional work system from the resolved profession
 * context. Every work package is a trackable unit with evidence and output.
 */
export function buildUniversalProfessionalWorkSystem(context = {}, task = {}) {
  if (!isRecord(context) || !isRecord(task)) return { ok: false, code: 'PROFESSIONAL_WORK_CONTEXT_INVALID' };
  const source = chooseSource(context);
  const profession = source?.profession || context.profession?.title || null;
  if (!source || (!source.workflow.length && !source.knowledge.length)) {
    return {
      ok: true,
      status: 'SPECIALIST_WORK_DISCOVERY_REQUIRED',
      profession,
      specialisation: context.requestedSpecialisation || null,
      discovery: {
        questions: [
          'What work are you trying to complete, in your own words?',
          'What result or deliverable must be produced?',
          'Who is responsible for the decision or professional sign-off?',
          'Which methods, tools, rules or standards does this work require?',
          'What information, records or evidence do you already have?'
        ],
        capture: ['work purpose','client or affected people','scope and constraints','method and workflow','evidence','deliverables','risks','tools','review and approval roles']
      },
      naturalLanguageContract: 'Interpret ordinary language, synonyms and corrections; ask only the next material clarification; translate the request into a confirmed work plan before action.',
      executionAuthority: 'NONE'
    };
  }

  const workPackages = source.workflow.map((instruction, index) => freeze({
    id: 'work-' + String(index + 1).padStart(3, '0'),
    sequence: index + 1,
    instruction,
    status: 'NOT_STARTED',
    owner: null,
    inputs: [],
    evidenceRequired: source.evidence.length > 0,
    evidenceRequirements: Object.freeze(source.evidence),
    evidence: [],
    output: source.deliverables[index] || null,
    acceptanceChecks: [
      'The work is supported by traceable evidence or a recorded reason why evidence is unavailable.',
      'Assumptions, limitations and unresolved issues are visible.',
      'The responsible person confirms the result before the next consequential step.'
    ],
    decisionRequired: true,
    externalActionAuthority: 'NONE'
  }));

  const taskSummary = typeof task.purpose === 'string' ? task.purpose.trim() :
    typeof task.objective === 'string' ? task.objective.trim() : null;
  return {
    ok: true,
    status: 'PROFESSIONAL_WORK_SYSTEM_PREPARED',
    version: 1,
    profession,
    specialisation: source.specialisation,
    task: {
      summary: taskSummary,
      client: typeof task.client === 'string' ? task.client : null,
      project: typeof task.project === 'string' ? task.project : null,
      jurisdiction: context.jurisdiction || null
    },
    professionalMethod: Object.freeze(source.knowledge),
    workPackages: Object.freeze(workPackages),
    expectedDeliverables: Object.freeze(source.deliverables),
    evidenceChecklist: Object.freeze(source.evidence),
    riskRegister: Object.freeze(source.risks.map((risk) => ({ risk, status: 'UNASSESSED', controlRequired: true }))),
    toolCategoriesToVerify: Object.freeze(source.tools),
    standardsAndRequirementsToVerify: Object.freeze(source.standardsToVerify),
    professionalOperatingPromise: PROFESSIONAL_OPERATING_PROMISE,
    universalControls: UNIVERSAL_WORK_CONTROLS,
    naturalLanguageContract: 'The person may describe, correct, resume, change or question work in ordinary language. Interpret intent in context; preserve progress; clarify ambiguity; show the next useful step; never require exact command words or jargon.',
    completionRule: 'Complete only when required work packages, evidence, quality checks, competent review, accountable approval, delivery and records are satisfied for this task.',
    changeControl: 'Propose and obtain explicit confirmation for material changes to scope, method, evidence, deliverables, owners or permissions.',
    executionAuthority: 'NONE',
    contextOnly: true
  };
}
