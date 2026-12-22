import { resolveProfessionalDisciplineBlueprint } from './disciplineBlueprints.js';
import { discoverProfessionalDomain, PROFESSIONAL_WORKSPACE_DEPTH_CONTRACT } from './professionalDomainCatalogue.js';
import { resolveProfessionalWorkspacePack } from './professionalWorkspacePacks.js';
import { resolveProfessionalSpecialistProfile } from './professionalSpecialistProfiles.js';
import { buildProfessionalWorkLifecycle } from './professionalWorkLifecycle.js';
import { resolveIndustrialPsychologyWorkSystem, buildIndustrialPsychologyWorkPlan } from './industrialPsychologyWorkSystem.js';
import { buildUniversalProfessionalWorkSystem } from './universalProfessionalWorkSystem.js';

/**
 * Adaptive professional context for the universal professional operating system.
 *
 * This is a versioned, profession-neutral contract: professions and specialties
 * are user-defined data, not a hard-coded catalogue of job titles. It captures
 * the context needed to adapt work without granting authority or executing work.
 */

export const PROFESSIONAL_CONTEXT_VERSION = 1;
export const PROFESSIONAL_CONTEXT_STATUSES = Object.freeze([
  'ACTIVE', 'PAUSED', 'ARCHIVED'
]);
export const PROFESSIONAL_CONTEXT_SECTIONS = Object.freeze([
  'profession', 'specialisations', 'work', 'standards', 'tools',
  'experience', 'team', 'jurisdiction', 'preferences'
]);

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max = 240) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
const clean = (value, max = 240) => value.trim().replace(/\s+/g, ' ').slice(0, max);
const list = (value, maxItems, maxLength = 160) =>
  Array.isArray(value) && value.length <= maxItems &&
  value.every((item) => text(item, maxLength));

function invalid(code, details = undefined) {
  return { ok: false, code, ...(details === undefined ? {} : { details }) };
}

function normalizeList(values, maxItems, maxLength = 160) {
  const seen = new Set();
  const result = [];
  for (const raw of values) {
    const value = clean(raw, maxLength);
    const key = value.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(value);
    }
    if (result.length === maxItems) break;
  }
  return result;
}

function taskText(task, key, max = 500) {
  return isRecord(task) && text(task[key], max) ? clean(task[key], max) : null;
}

function taskList(task, key, maxItems = 20, maxLength = 240) {
  const value = isRecord(task) ? task[key] : null;
  return Array.isArray(value) && list(value, maxItems, maxLength)
    ? Object.freeze(normalizeList(value, maxItems, maxLength))
    : Object.freeze([]);
}

function experienceGuidance(level) {
  const guidance = {
    LEARNER: 'Explain the purpose and steps in plain language; define unfamiliar terms; use examples and checkpoints; keep all safety and approval controls.',
    JUNIOR: 'Provide a clear sequence, explain important decisions, identify common errors and show when to ask a senior reviewer.',
    INTERMEDIATE: 'Focus on method selection, dependencies, trade-offs, quality checks and escalation points; explain non-obvious assumptions.',
    SENIOR: 'Use concise specialist-level reasoning, surface material risks, alternatives, interfaces and review evidence.',
    LEAD: 'Emphasise governance, delegation, cross-team dependencies, assurance, resource constraints and accountable decisions.',
    EXPERT: 'Support advanced analysis, edge cases, uncertainty, independent challenge and traceable technical decisions; do not assume authority.',
    UNSPECIFIED: 'First establish the person’s familiarity with this work; adapt explanation depth without removing necessary safeguards.'
  };
  return guidance[level] || guidance.UNSPECIFIED;
}

/**
 * Validate and normalize a professional profile supplied by an authenticated
 * user. No profession name is privileged and no inferred field is accepted.
 */
export function validateProfessionalProfile(input, expected = {}) {
  if (!isRecord(input)) return invalid('PROFESSIONAL_PROFILE_NOT_OBJECT');
  if (input.version !== PROFESSIONAL_CONTEXT_VERSION) return invalid('PROFESSIONAL_PROFILE_VERSION_UNSUPPORTED');
  if (!text(input.profileId, 96) || !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,95}$/.test(input.profileId)) {
    return invalid('PROFESSIONAL_PROFILE_ID_INVALID');
  }
  if (!text(input.ownerId, 128)) return invalid('PROFESSIONAL_PROFILE_OWNER_REQUIRED');
  if (expected.ownerId && input.ownerId !== expected.ownerId) return invalid('PROFESSIONAL_PROFILE_OWNER_MISMATCH');
  if (!text(input.displayName, 120)) return invalid('PROFESSIONAL_PROFILE_DISPLAY_NAME_REQUIRED');
  if (!isRecord(input.profession) || !text(input.profession.title, 120)) {
    return invalid('PROFESSION_TITLE_REQUIRED');
  }
  if (input.profession.family != null && !text(input.profession.family, 120)) {
    return invalid('PROFESSION_FAMILY_INVALID');
  }
  if (!Array.isArray(input.specialisations) || input.specialisations.length > 30) {
    return invalid('SPECIALISATIONS_INVALID');
  }
  const specialisations = [];
  for (const item of input.specialisations) {
    if (!isRecord(item) || !text(item.name, 120)) return invalid('SPECIALISATION_NAME_REQUIRED');
    if (item.parent != null && !text(item.parent, 120)) return invalid('SPECIALISATION_PARENT_INVALID');
    if (item.level != null && !['PRIMARY', 'SECONDARY', 'EMERGING'].includes(item.level)) {
      return invalid('SPECIALISATION_LEVEL_INVALID');
    }
    specialisations.push(Object.freeze({
      name: clean(item.name, 120),
      ...(item.parent ? { parent: clean(item.parent, 120) } : {}),
      level: item.level || 'PRIMARY'
    }));
  }
  if (!isRecord(input.work) || !list(input.work.responsibilities || [], 40, 240) ||
      !list(input.work.deliverables || [], 40, 240) ||
      !list(input.work.workflows || [], 40, 160)) return invalid('PROFESSIONAL_WORK_CONTEXT_INVALID');
  if (!isRecord(input.standards) || !list(input.standards.required || [], 40, 200) ||
      !list(input.standards.internal || [], 40, 200)) return invalid('PROFESSIONAL_STANDARDS_INVALID');
  if (!isRecord(input.tools) || !list(input.tools.inUse || [], 40, 120) ||
      !list(input.tools.requested || [], 40, 120)) return invalid('PROFESSIONAL_TOOLS_INVALID');
  if (!isRecord(input.experience) ||
      (input.experience.level != null && !['LEARNER', 'JUNIOR', 'INTERMEDIATE', 'SENIOR', 'LEAD', 'EXPERT', 'UNSPECIFIED'].includes(input.experience.level)) ||
      (input.experience.years != null && (!Number.isInteger(input.experience.years) || input.experience.years < 0 || input.experience.years > 80)) ||
      (input.experience.notes != null && !text(input.experience.notes, 500))) return invalid('PROFESSIONAL_EXPERIENCE_INVALID');
  if (!isRecord(input.team) || !list(input.team.roles || [], 30, 120) ||
      (input.team.structure != null && !text(input.team.structure, 240))) return invalid('PROFESSIONAL_TEAM_CONTEXT_INVALID');
  if (!isRecord(input.jurisdiction) ||
      (input.jurisdiction.country != null && !text(input.jurisdiction.country, 100)) ||
      (input.jurisdiction.region != null && !text(input.jurisdiction.region, 120)) ||
      !list(input.jurisdiction.regulators || [], 30, 160)) return invalid('PROFESSIONAL_JURISDICTION_INVALID');
  if (!isRecord(input.preferences) ||
      (input.preferences.communicationStyle != null && !['PLAIN_LANGUAGE', 'TECHNICAL', 'MIXED'].includes(input.preferences.communicationStyle)) ||
      (input.preferences.detailLevel != null && !['GUIDED', 'STANDARD', 'DEEP'].includes(input.preferences.detailLevel))) {
    return invalid('PROFESSIONAL_PREFERENCES_INVALID');
  }
  if (!PROFESSIONAL_CONTEXT_STATUSES.includes(input.status || 'ACTIVE')) return invalid('PROFESSIONAL_PROFILE_STATUS_INVALID');

  return {
    ok: true,
    profile: Object.freeze({
      version: PROFESSIONAL_CONTEXT_VERSION,
      profileId: clean(input.profileId, 96),
      ownerId: input.ownerId,
      displayName: clean(input.displayName, 120),
      profession: Object.freeze({
        title: clean(input.profession.title, 120),
        ...(input.profession.family ? { family: clean(input.profession.family, 120) } : {})
      }),
      specialisations: Object.freeze(specialisations),
      work: Object.freeze({
        responsibilities: Object.freeze(normalizeList(input.work.responsibilities || [], 40, 240)),
        deliverables: Object.freeze(normalizeList(input.work.deliverables || [], 40, 240)),
        workflows: Object.freeze(normalizeList(input.work.workflows || [], 40, 160))
      }),
      standards: Object.freeze({
        required: Object.freeze(normalizeList(input.standards.required || [], 40, 200)),
        internal: Object.freeze(normalizeList(input.standards.internal || [], 40, 200))
      }),
      tools: Object.freeze({
        inUse: Object.freeze(normalizeList(input.tools.inUse || [], 40, 120)),
        requested: Object.freeze(normalizeList(input.tools.requested || [], 40, 120))
      }),
      experience: Object.freeze({
        level: input.experience.level || 'UNSPECIFIED',
        ...(Number.isInteger(input.experience.years) ? { years: input.experience.years } : {}),
        ...(input.experience.notes ? { notes: clean(input.experience.notes, 500) } : {})
      }),
      team: Object.freeze({
        roles: Object.freeze(normalizeList(input.team.roles || [], 30, 120)),
        ...(input.team.structure ? { structure: clean(input.team.structure, 240) } : {})
      }),
      jurisdiction: Object.freeze({
        ...(input.jurisdiction.country ? { country: clean(input.jurisdiction.country, 100) } : {}),
        ...(input.jurisdiction.region ? { region: clean(input.jurisdiction.region, 120) } : {}),
        regulators: Object.freeze(normalizeList(input.jurisdiction.regulators || [], 30, 160))
      }),
      preferences: Object.freeze({
        communicationStyle: input.preferences.communicationStyle || 'PLAIN_LANGUAGE',
        detailLevel: input.preferences.detailLevel || 'STANDARD'
      }),
      status: input.status || 'ACTIVE'
    })
  };
}

/**
 * Select an explicitly requested active profile. Never silently pick one when
 * a person has multiple professions or specialisations.
 */
export function resolveProfessionalContext(profiles, { ownerId, profileId = null } = {}) {
  if (!Array.isArray(profiles) || !text(ownerId, 128)) return invalid('PROFESSIONAL_CONTEXT_LOOKUP_INVALID');
  const owned = profiles.filter((profile) => profile?.ownerId === ownerId && profile?.status === 'ACTIVE');
  if (profileId != null) {
    const matches = owned.filter((profile) => profile.profileId === profileId);
    if (matches.length !== 1) return invalid('PROFESSIONAL_PROFILE_NOT_FOUND');
    const checked = validateProfessionalProfile(matches[0], { ownerId });
    return checked.ok ? { ok: true, profile: checked.profile, selection: 'EXPLICIT' } : checked;
  }
  if (owned.length === 0) return invalid('PROFESSIONAL_PROFILE_NOT_CONFIGURED');
  if (owned.length > 1) return invalid('PROFESSIONAL_PROFILE_SELECTION_REQUIRED', {
    profiles: owned.map(({ profileId: id, displayName, profession }) => ({ profileId: id, displayName, profession: profession.title }))
  });
  const checked = validateProfessionalProfile(owned[0], { ownerId });
  return checked.ok ? { ok: true, profile: checked.profile, selection: 'ONLY_ACTIVE_PROFILE' } : checked;
}

/**
 * Build an adaptation proposal for a task. It is context for AI interpretation
 * and clarification only: it cannot approve scope, change records, or execute.
 */
export function buildProfessionalTaskContext(profile, task = {}) {
  const checked = validateProfessionalProfile(profile, { ownerId: profile?.ownerId });
  if (!checked.ok) return checked;
  const current = checked.profile;
  const primarySpecialisation = current.specialisations.find((item) => item.level === 'PRIMARY') || current.specialisations[0] || null;
  const requestedSpecialisation = text(task.specialisation, 120)
    ? clean(task.specialisation, 120)
    : primarySpecialisation?.name || null;
  const knownSpecialisations = current.specialisations.map((item) => item.name.toLocaleLowerCase());
  const specialisationKnown = !requestedSpecialisation ||
    knownSpecialisations.includes(requestedSpecialisation.toLocaleLowerCase());
  const domainDiscovery = discoverProfessionalDomain({
    profession: current.profession.title,
    specialisation: requestedSpecialisation
  });
  const discipline = resolveProfessionalDisciplineBlueprint({
    profession: current.profession.title,
    specialisation: requestedSpecialisation
  });
  const specialist = resolveProfessionalSpecialistProfile({
    domainId: domainDiscovery.ok ? domainDiscovery.domain?.id : null,
    profession: current.profession.title,
    specialisation: requestedSpecialisation
  });
  const industrialPsychology = resolveIndustrialPsychologyWorkSystem({
    profession: current.profession.title,
    specialisation: requestedSpecialisation
  });
  const resolvedDomainId = domainDiscovery.ok
    ? domainDiscovery.domain?.id || specialist.profile?.domainId || (industrialPsychology.matched ? 'health-wellness' : null)
    : specialist.profile?.domainId || (industrialPsychology.matched ? 'health-wellness' : null);
  const industrialPsychologyWorkPlan = industrialPsychology.matched
    ? buildIndustrialPsychologyWorkPlan({
        practiceAreaId: industrialPsychology.selectedPracticeArea?.id || null,
        task: {
          purpose: taskText(task, 'purpose'),
          objective: taskText(task, 'objective'),
          client: taskText(task, 'client'),
          organisation: taskText(task, 'organisation'),
          requirements: taskList(task, 'requirements'),
          evidence: taskList(task, 'evidence')
        },
        jurisdiction: current.jurisdiction
      })
    : null;
  const workspace = resolveProfessionalWorkspacePack({
    domainId: resolvedDomainId,
    profession: current.profession.title,
    specialisation: requestedSpecialisation
  });
  const context = Object.freeze({
    profileId: current.profileId,
    industrialPsychologyWorkSystem: industrialPsychology.matched ? industrialPsychology.system : null,
    industrialPsychologyWorkPlan,
    industrialPsychologyPracticeArea: industrialPsychology.selectedPracticeArea || null,
    industrialPsychologySystemStatus: industrialPsychology.matched ? 'SPECIALIST_WORK_SYSTEM_AVAILABLE' : 'NOT_APPLICABLE',
    industrialPsychologySpecialisationRecognised: industrialPsychology.matched ? industrialPsychology.specialisationRecognised : null,
    universalProfessionalWorkSystem: buildUniversalProfessionalWorkSystem({
      professionalSpecialistProfile: specialist.profile,
      disciplineBlueprint: discipline.blueprint,
      professionalWorkspacePack: workspace.pack,
      industrialPsychologyWorkSystem: industrialPsychology.matched ? industrialPsychology.system : null,
      profession: current.profession,
      requestedSpecialisation,
      jurisdiction: current.jurisdiction
    }, task),
    professionalWorkLifecycle: buildProfessionalWorkLifecycle(task, {
      professionalSpecialistProfile: specialist.profile,
      specialistReviewRequirements: {
        competentProfessionalReviewRequired: Boolean(specialist.profile?.requiresCompetentReview || industrialPsychology.system?.requiresCompetentProfessionalReview)
      }
    }),
    professionalDomain: domainDiscovery.ok ? domainDiscovery.domain : null,
    professionalDomainStatus: domainDiscovery.ok ? domainDiscovery.status : 'PROFESSION_DISCOVERY_REQUIRED',
    workspaceDepthContract: PROFESSIONAL_WORKSPACE_DEPTH_CONTRACT,
    professionalWorkspacePack: workspace.ok ? workspace.pack : null,
    professionalWorkspaceStatus: workspace.ok ? workspace.status : 'OPEN_SPECIALIST_DISCOVERY_REQUIRED',
    professionalSpecialistProfile: specialist.ok ? specialist.profile : null,
    professionalSpecialistStatus: specialist.ok ? specialist.status : 'SPECIALIST_PROFILE_NOT_YET_AVAILABLE',
    specialistToolsAndMethods: specialist.profile?.tools || workspace.pack?.tools || [],
    specialistStandardsToVerify: specialist.profile?.standardsToVerify || [],
    specialistReviewRequirements: Object.freeze({
      currentStandardsCheckRequired: Boolean(specialist.profile?.requiresCurrentStandardsCheck),
      competentProfessionalReviewRequired: Boolean(specialist.profile?.requiresCompetentReview),
      executionAuthority: 'NONE'
    }),
    professionalWorkspaceClarificationQuestions: workspace.ok ? workspace.clarificationQuestions || [] : [],
    professionalWorkspaceSpecialisationKnown: workspace.ok ? workspace.specialisationKnown !== false : false,
    disciplineBlueprint: discipline.ok ? discipline.blueprint : null,
    disciplineClarificationRequired: Boolean(discipline.clarificationRequired),
    profession: current.profession,
    specialisations: current.specialisations,
    requestedSpecialisation,
    specialisationKnown,
    responsibilities: current.work.responsibilities,
    deliverables: current.work.deliverables,
    workflows: current.work.workflows,
    requiredStandards: current.standards.required,
    internalStandards: current.standards.internal,
    availableTools: current.tools.inUse,
    requestedTools: current.tools.requested,
    experience: current.experience,
    team: current.team,
    jurisdiction: current.jurisdiction,
    responsePreferences: current.preferences,
    taskPurpose: taskText(task, 'purpose'),
    taskDeliverable: taskText(task, 'deliverable', 240),
    taskContext: Object.freeze({
      project: taskText(task, 'project', 240),
      client: taskText(task, 'client', 240),
      asset: taskText(task, 'asset', 240),
      operatingContext: taskText(task, 'operatingContext', 500),
      requirements: taskList(task, 'requirements'),
      constraints: taskList(task, 'constraints'),
      dependencies: taskList(task, 'dependencies'),
      resources: taskList(task, 'resources'),
      evidence: taskList(task, 'evidence'),
      assumptions: taskList(task, 'assumptions'),
      decisionOwner: taskText(task, 'decisionOwner', 160),
      reviewer: taskText(task, 'reviewer', 160),
      approver: taskText(task, 'approver', 160)
    }),
    taskContextReadiness: Object.freeze({
      purposeProvided: Boolean(taskText(task, 'purpose')),
      deliverableProvided: Boolean(taskText(task, 'deliverable', 240)),
      projectProvided: Boolean(taskText(task, 'project', 240)),
      requirementsProvided: taskList(task, 'requirements').length > 0,
      evidenceProvided: taskList(task, 'evidence').length > 0,
      accountabilityProvided: Boolean(taskText(task, 'decisionOwner', 160) || current.team.roles.length),
      instruction: 'Ask only for missing context that materially affects this task; do not force every field for simple work.'
    }),
    adaptationGuidance: Object.freeze({
      experienceLevel: current.experience.level,
      experienceNotes: current.experience.notes || null,
      guidance: experienceGuidance(current.experience.level),
      teamRoles: current.team.roles,
      teamStructure: current.team.structure || null,
      declaredToolsInUse: current.tools.inUse,
      requestedToolsNotYetVerified: current.tools.requested,
      toolConnectionStatus: 'NOT_VERIFIED_BY_PROFILE'
    }),
    changeControl: Object.freeze({
      requestedChanges: taskList(task, 'requestedChanges'),
      status: taskList(task, 'requestedChanges').length ? 'CHANGE_REVIEW_AND_EXPLICIT_APPROVAL_REQUIRED' : 'NO_CHANGE_REQUESTED',
      rule: 'Do not alter approved scope, requirements, records, responsibilities or permissions without explicit approval.'
    }),
    executionAuthority: 'NONE',
    scopeChangePolicy: 'PROPOSE_AND_CONFIRM',
    professionalSignOff: 'REQUIRED_WHERE_LAW_OR_PROFESSIONAL_RULES_REQUIRE'
  });
  return {
    ok: true,
    context,
    clarificationRequired: !specialisationKnown || (industrialPsychology.matched
      ? !industrialPsychology.specialisationRecognised
      : Boolean(workspace.clarificationRequired) || !workspace.pack),
    code: !specialisationKnown ? 'SPECIALISATION_CONFIRMATION_REQUIRED' : industrialPsychology.matched
      ? industrialPsychology.specialisationRecognised ? 'INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM_READY' : 'INDUSTRIAL_PSYCHOLOGY_SPECIALISATION_CONFIRMATION_REQUIRED'
      : !workspace.pack ? 'PROFESSIONAL_SPECIALIST_DISCOVERY_REQUIRED' : workspace.clarificationRequired ? 'PROFESSIONAL_SPECIALISATION_CONFIRMATION_REQUIRED' : 'PROFESSIONAL_CONTEXT_READY'
  };
}

/**
 * Adaptation is proposed, never silently applied. Callers must present the
 * proposal to the user and obtain explicit confirmation before saving it.
 */
export function proposeProfessionalAdaptation(profile, proposal = {}) {
  const checked = validateProfessionalProfile(profile, { ownerId: profile?.ownerId });
  if (!checked.ok) return checked;
  if (!isRecord(proposal) || !PROFESSIONAL_CONTEXT_SECTIONS.includes(proposal.section)) {
    return invalid('PROFESSIONAL_ADAPTATION_SECTION_INVALID');
  }
  const allowedFields = {
    profession: ['title', 'family'],
    specialisations: ['items'],
    work: ['responsibilities', 'deliverables', 'workflows'],
    standards: ['required', 'internal'],
    tools: ['inUse', 'requested'],
    experience: ['level', 'years', 'notes'],
    team: ['roles', 'structure'],
    jurisdiction: ['country', 'region', 'regulators'],
    preferences: ['communicationStyle', 'detailLevel']
  };
  const supplied = Object.keys(proposal.changes || {});
  if (!isRecord(proposal.changes) || supplied.length === 0 ||
      supplied.some((key) => !allowedFields[proposal.section].includes(key))) {
    return invalid('PROFESSIONAL_ADAPTATION_FIELDS_INVALID');
  }
  return {
    ok: true,
    status: 'AWAITING_USER_CONFIRMATION',
    profileId: checked.profile.profileId,
    section: proposal.section,
    changes: Object.freeze({ ...proposal.changes }),
    effects: Object.freeze([
      'No existing profile or work record is changed.',
      'No task is started and no external service is contacted.',
      'The user must confirm before the proposed profile change is saved.'
    ])
  };
}
