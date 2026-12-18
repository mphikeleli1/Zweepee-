/**
 * Transparent six-layer professional coverage assessment.
 *
 * This is a read-only quality/coverage instrument. It distinguishes registered
 * profiles and planning metadata from working integrations, authority controls
 * and production-ready workflows. It never executes professional work.
 */
import { PROFESSIONAL_OPERATING_PROFILES, getProfessionalOperatingProfile } from './professionalOperatingProfiles.js';
import {
  PROFESSIONAL_DEPTH_PACKS,
  PROFESSIONAL_EXPERIENCE_LEVELS,
  PROJECT_COMPLEXITY_LEVELS,
  PROFESSIONAL_TEAM_MODELS,
  buildAdaptiveProfessionalBlueprint
} from './professionalAdaptiveDepth.js';

const LAYERS = Object.freeze([
  'profession_coverage',
  'specialisation_depth',
  'professional_workspace',
  'working_tools',
  'team_and_organisation',
  'continuous_adaptation'
]);

function assessProfile(profile) {
  const packs = PROFESSIONAL_DEPTH_PACKS.filter((pack) => pack.profileId === profile.id);
  const workspaceReady = profile.setupAreas.length > 0 &&
    profile.workstreams.length > 0 &&
    profile.workstreams.every((item) => item.records.length > 0 && item.actions.length > 0) &&
    profile.dataClasses.length > 0;
  const recommendedTools = [...new Set(packs.flatMap((pack) => pack.tools || []))];
  const integrations = profile.integrations.map((item) => item.id);
  const practiceModels = [...profile.practiceModels];
  const specialistProbe = packs.length
    ? buildAdaptiveProfessionalBlueprint({
        profileId: profile.id,
        specialisationId: packs[0].id,
        experienceLevel: 'PRACTITIONER',
        complexity: 'MODERATE',
        context: {
          objectives: ['Coverage assessment probe'],
          phase: 'PLANNING',
          teamModel: 'SMALL_TEAM'
        }
      })
    : null;
  const adaptationReady = Boolean(
    specialistProbe?.ok &&
    specialistProbe.status === 'SPECIALIST_DEPTH_CONFIGURED' &&
    specialistProbe.externalActionsPerformed === false
  );

  const layers = {
    profession_coverage: {
      status: 'REGISTERED',
      evidence: { profileId: profile.id, profession: profile.profession, domain: profile.domain }
    },
    specialisation_depth: {
      status: packs.length ? 'SPECIALIST_DEPTH_CONFIGURED' : 'GAP_NO_SPECIALIST_PACK',
      evidence: { packCount: packs.length, specialisationIds: packs.map((pack) => pack.id) }
    },
    professional_workspace: {
      status: workspaceReady ? 'WORKSPACE_BLUEPRINT_CONFIGURED' : 'GAP_INCOMPLETE_WORKSPACE_BLUEPRINT',
      evidence: {
        setupAreaCount: profile.setupAreas.length,
        workstreamCount: profile.workstreams.length,
        dataClassCount: profile.dataClasses.length
      }
    },
    working_tools: {
      status: recommendedTools.length || integrations.length
        ? 'RECOMMENDATIONS_ONLY_NOT_CONNECTED'
        : 'GAP_NO_TOOL_METADATA',
      evidence: {
        recommendedToolIds: recommendedTools,
        optionalIntegrationIds: integrations,
        connectionVerified: false,
        executionAdapterVerified: false
      }
    },
    team_and_organisation: {
      status: practiceModels.length && PROFESSIONAL_TEAM_MODELS.length
        ? 'PROFILE_MODELS_DEFINED_AUTHORITY_INTEGRATION_UNVERIFIED'
        : 'GAP_TEAM_MODEL_METADATA',
      evidence: {
        practiceModels,
        supportedTeamModels: [...PROFESSIONAL_TEAM_MODELS],
        organisationMembershipAndResourcePermissionsVerified: false
      }
    },
    continuous_adaptation: {
      status: adaptationReady ? 'PLANNING_ADAPTATION_AVAILABLE' : 'GAP_ADAPTATION_PROBE_FAILED',
      evidence: {
        experienceLevels: [...PROFESSIONAL_EXPERIENCE_LEVELS],
        complexityLevels: [...PROJECT_COMPLEXITY_LEVELS],
        projectContextProbePassed: adaptationReady,
        probePerformedExternalActions: false
      }
    }
  };

  const gaps = Object.entries(layers)
    .filter(([, value]) => value.status.startsWith('GAP_'))
    .map(([layer, value]) => ({ layer, status: value.status }));
  const nonProductionLayers = Object.entries(layers)
    .filter(([, value]) => [
      'RECOMMENDATIONS_ONLY_NOT_CONNECTED',
      'PROFILE_MODELS_DEFINED_AUTHORITY_INTEGRATION_UNVERIFIED',
      'PLANNING_ADAPTATION_AVAILABLE'
    ].includes(value.status))
    .map(([layer, value]) => ({ layer, status: value.status }));

  return {
    profileId: profile.id,
    profession: profile.profession,
    layers,
    gaps,
    nonProductionLayers,
    specialistPackCount: packs.length,
    specialistPackIds: packs.map((pack) => pack.id),
    assessmentOnly: true,
    externalActionsPerformed: false,
    productionReadinessClaimed: false
  };
}

/** Assess one canonical professional profile; unknown IDs fail closed. */
export function assessProfessionalCoverage(profileId) {
  const profile = getProfessionalOperatingProfile(profileId);
  if (!profile) return { ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE' };
  return { ok: true, ...assessProfile(profile) };
}

/** Return a six-layer portfolio view, optionally limited to one profile. */
export function buildProfessionalCoverageReport({ profileId = null } = {}) {
  if (profileId !== null) {
    const result = assessProfessionalCoverage(profileId);
    if (!result.ok) return result;
    return {
      ok: true,
      scope: 'SINGLE_PROFILE',
      layers: [...LAYERS],
      profileCount: 1,
      specialistPackCount: result.specialistPackCount,
      profiles: [result],
      assessmentOnly: true,
      productionReadinessClaimed: false
    };
  }

  const profiles = PROFESSIONAL_OPERATING_PROFILES.map(assessProfile);
  const layerSummary = Object.fromEntries(LAYERS.map((layer) => {
    const counts = {};
    for (const profile of profiles) {
      const status = profile.layers[layer].status;
      counts[status] = (counts[status] || 0) + 1;
    }
    return [layer, counts];
  }));
  return {
    ok: true,
    scope: 'ALL_REGISTERED_PROFILES',
    layers: [...LAYERS],
    profileCount: profiles.length,
    specialistPackCount: PROFESSIONAL_DEPTH_PACKS.length,
    profilesWithSpecialistDepth: profiles.filter((profile) => profile.specialistPackCount > 0).length,
    profilesWithWorkspaceBlueprints: profiles.filter((profile) =>
      profile.layers.professional_workspace.status === 'WORKSPACE_BLUEPRINT_CONFIGURED'
    ).length,
    profilesWithAdaptationProbe: profiles.filter((profile) =>
      profile.layers.continuous_adaptation.status === 'PLANNING_ADAPTATION_AVAILABLE'
    ).length,
    layerSummary,
    profiles,
    assessmentOnly: true,
    productionReadinessClaimed: false
  };
}
