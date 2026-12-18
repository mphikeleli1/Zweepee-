/**
 * Provider-neutral professional tool catalogue and fail-closed connector policy.
 *
 * Catalogue entries are recommendations, not connected integrations. A provider
 * becomes usable only after a separately implemented adapter, verified account
 * connection, exact user-selected scopes and action-specific authorization exist.
 */
import { getProfessionalOperatingProfile, PROFESSIONAL_OPERATING_PROFILES } from '../planning/professionalOperatingProfiles.js';

const freeze = (value) => Object.freeze(value);
const COMMON_PROFILES = PROFESSIONAL_OPERATING_PROFILES.map((profile) => profile.id);

const definitions = [
  {
    id: 'google_workspace', name: 'Google Workspace', category: 'productivity',
    profiles: COMMON_PROFILES, methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [
      ['files.read', 'READ', 'drive.file.read'],
      ['files.create', 'WRITE', 'drive.file.create'],
      ['calendar.read', 'READ', 'calendar.events.read'],
      ['calendar.create', 'WRITE', 'calendar.events.create'],
      ['email.read', 'READ', 'gmail.read'],
      ['email.send', 'WRITE', 'gmail.send']
    ]
  },
  {
    id: 'microsoft_365', name: 'Microsoft 365', category: 'productivity',
    profiles: COMMON_PROFILES, methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [
      ['files.read', 'READ', 'files.read.selected'],
      ['files.create', 'WRITE', 'files.create'],
      ['calendar.read', 'READ', 'calendar.read'],
      ['calendar.create', 'WRITE', 'calendar.events.create'],
      ['email.read', 'READ', 'mail.read'],
      ['email.send', 'WRITE', 'mail.send']
    ]
  },
  {
    id: 'autodesk_construction_cloud', name: 'Autodesk Construction Cloud', category: 'construction_bim',
    profiles: ['construction_project_practice','architecture_practice','civil_engineering_practice','quantity_surveying_practice','electrical_engineering_practice','mechanical_engineering_practice','mining_engineering_operations'],
    methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [['projects.read','READ','projects.read'],['documents.read','READ','documents.read'],['issues.read','READ','issues.read'],['issues.create','WRITE','issues.create']]
  },
  {
    id: 'autodesk_revit', name: 'Autodesk Revit', category: 'design_bim',
    profiles: ['architecture_practice','construction_project_practice','civil_engineering_practice','mechanical_engineering_practice','electrical_engineering_practice'],
    methods: ['OAUTH','APPROVED_FILE_EXCHANGE'], status: 'DISCOVERY_REQUIRED',
    actions: [['models.read','READ','models.read'],['model_exports.create','WRITE','model.exports.create']]
  },
  {
    id: 'autocad', name: 'AutoCAD', category: 'design_cad',
    profiles: ['architecture_practice','construction_project_practice','civil_engineering_practice','electrical_engineering_practice','mechanical_engineering_practice','land_surveying_practice','quantity_surveying_practice'],
    methods: ['OAUTH','APPROVED_FILE_EXCHANGE'], status: 'DISCOVERY_REQUIRED',
    actions: [['drawings.read','READ','drawings.read'],['drawing_exports.create','WRITE','drawings.export']]
  },
  {
    id: 'sage_accounting', name: 'Sage Accounting', category: 'accounting',
    profiles: ['chartered_accountancy_practice','accounting_practice','audit_assurance_practice','industrial_psychology_practice','rental_property_operations','trades_service_business','estate_agency_operations','beauty_wellness_business','automotive_service_operations','cleaning_facility_operations','funeral_services_operations'],
    methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [['accounts.read','READ','accounting.read'],['invoices.prepare','WRITE','invoices.prepare'],['invoices.issue','WRITE','invoices.issue']]
  },
  {
    id: 'xero', name: 'Xero', category: 'accounting',
    profiles: ['chartered_accountancy_practice','accounting_practice','audit_assurance_practice','industrial_psychology_practice','rental_property_operations','trades_service_business','estate_agency_operations'],
    methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [['accounts.read','READ','accounting.read'],['invoices.prepare','WRITE','invoices.prepare'],['invoices.issue','WRITE','invoices.issue']]
  },
  {
    id: 'quickbooks', name: 'QuickBooks', category: 'accounting',
    profiles: ['chartered_accountancy_practice','accounting_practice','audit_assurance_practice','trades_service_business','rental_property_operations'],
    methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [['accounts.read','READ','accounting.read'],['invoices.prepare','WRITE','invoices.prepare'],['invoices.issue','WRITE','invoices.issue']]
  },
  {
    id: 'arcgis', name: 'ArcGIS', category: 'gis_geospatial',
    profiles: ['geology_geoscience_practice','land_surveying_practice','environmental_science_practice','town_planning_practice','agronomy_practice','mining_engineering_operations'],
    methods: ['OAUTH','APPROVED_FILE_EXCHANGE'], status: 'DISCOVERY_REQUIRED',
    actions: [['maps.read','READ','maps.read'],['layers.read','READ','layers.read'],['layers.publish','WRITE','layers.publish']]
  },
  {
    id: 'qgis', name: 'QGIS', category: 'gis_geospatial',
    profiles: ['geology_geoscience_practice','land_surveying_practice','environmental_science_practice','town_planning_practice','agronomy_practice','mining_engineering_operations'],
    methods: ['APPROVED_FILE_EXCHANGE'], status: 'DISCOVERY_REQUIRED',
    actions: [['project_files.read','READ','gis.files.read'],['exports.create','WRITE','gis.exports.create']]
  },
  {
    id: 'matlab', name: 'MATLAB', category: 'engineering_simulation',
    profiles: ['civil_engineering_practice','electrical_engineering_practice','mechanical_engineering_practice','mining_engineering_operations','metallurgy_process_practice','academic_research_practice'],
    methods: ['OAUTH','APPROVED_FILE_EXCHANGE'], status: 'DISCOVERY_REQUIRED',
    actions: [['project.read','READ','matlab.project.read'],['jobs.submit','WRITE','matlab.jobs.submit']]
  },
  {
    id: 'solidworks', name: 'SOLIDWORKS', category: 'engineering_design',
    profiles: ['mechanical_engineering_practice','electrical_engineering_practice','mining_engineering_operations','metallurgy_process_practice','construction_project_practice'],
    methods: ['OAUTH','APPROVED_FILE_EXCHANGE'], status: 'DISCOVERY_REQUIRED',
    actions: [['designs.read','READ','designs.read'],['revisions.create','WRITE','designs.revisions.create']]
  },
  {
    id: 'salesforce', name: 'Salesforce', category: 'crm',
    profiles: ['marketing_agency_operations','recruitment_agency_operations','estate_agency_operations','it_services_operations','brokerage_practice','hospitality_tourism_operations'],
    methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [['records.read','READ','crm.records.read'],['records.create','WRITE','crm.records.create'],['messages.send','WRITE','crm.messages.send']]
  },
  {
    id: 'slack', name: 'Slack', category: 'team_collaboration',
    profiles: COMMON_PROFILES, methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [['channels.read','READ','channels.read'],['messages.read','READ','messages.read'],['messages.send','WRITE','messages.send']]
  },
  {
    id: 'microsoft_teams', name: 'Microsoft Teams', category: 'team_collaboration',
    profiles: COMMON_PROFILES, methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [['teams.read','READ','teams.read'],['messages.read','READ','messages.read'],['messages.send','WRITE','messages.send'],['meetings.create','WRITE','meetings.create']]
  },
  {
    id: 'jira', name: 'Jira', category: 'work_tracking',
    profiles: ['it_services_operations','academic_research_practice','engineering_design','marketing_agency_operations','construction_project_practice','civil_engineering_practice'],
    methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [['work.read','READ','work.read'],['work.create','WRITE','work.create'],['work.transition','WRITE','work.transition']]
  },
  {
    id: 'monday', name: 'monday.com', category: 'work_tracking',
    profiles: COMMON_PROFILES, methods: ['OAUTH'], status: 'DISCOVERY_REQUIRED',
    actions: [['boards.read','READ','boards.read'],['items.create','WRITE','items.create'],['items.update','WRITE','items.update']]
  }
];

export const PROFESSIONAL_TOOL_CATALOG = freeze(definitions.map((item) => freeze({
  ...item,
  profiles: freeze([...item.profiles]),
  methods: freeze([...item.methods]),
  actions: freeze(item.actions.map(([actionId, mode, permission]) => freeze({ actionId, mode, permission })))
})));

const BY_ID = new Map(PROFESSIONAL_TOOL_CATALOG.map((item) => [item.id, item]));

export function getProfessionalToolRecommendations(profileId) {
  const profile = getProfessionalOperatingProfile(profileId);
  if (!profile) return { ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE' };
  return {
    ok: true,
    profileId,
    tools: PROFESSIONAL_TOOL_CATALOG.filter((item) => item.profiles.includes(profileId))
      .map((item) => ({ id: item.id, name: item.name, category: item.category,
        connectionMethods: [...item.methods], implementationStatus: item.status,
        actions: item.actions.map((action) => ({ ...action })) })),
    note: 'Recommendations only. No provider is connected and no data is accessed.'
  };
}

export function createProfessionalConnectorRegistry({ adapters = {}, connections = {} } = {}) {
  const adapterIds = Object.keys(adapters);
  for (const id of adapterIds) {
    if (!BY_ID.has(id) || !adapters[id] || typeof adapters[id].execute !== 'function') {
      throw new TypeError('Unknown or invalid professional connector adapter: ' + id);
    }
  }

  function resolveAction({ actorId, connectorId, actionId, resourceId, grantedPermissions = [], approval = null } = {}) {
    if (typeof actorId !== 'string' || !actorId.trim() ||
        typeof resourceId !== 'string' || !resourceId.trim()) return { ok: false, code: 'CONNECTOR_ACTION_CONTEXT_INVALID' };
    const definition = BY_ID.get(connectorId);
    if (!definition) return { ok: false, code: 'CONNECTOR_UNKNOWN' };
    const action = definition.actions.find((item) => item.actionId === actionId);
    if (!action) return { ok: false, code: 'CONNECTOR_ACTION_UNKNOWN' };
    const adapter = adapters[connectorId];
    if (!adapter) return { ok: false, code: 'CONNECTOR_ADAPTER_NOT_IMPLEMENTED' };
    const connection = connections[connectorId];
    if (!connection || connection.status !== 'CONNECTED' || connection.actorId !== actorId) {
      return { ok: false, code: 'CONNECTOR_NOT_CONNECTED_FOR_ACTOR' };
    }
    if (!Array.isArray(grantedPermissions) || !grantedPermissions.includes(action.permission) ||
        !Array.isArray(connection.grantedPermissions) || !connection.grantedPermissions.includes(action.permission)) {
      return { ok: false, code: 'CONNECTOR_PERMISSION_NOT_GRANTED' };
    }
    if (action.mode === 'WRITE') {
      if (!approval || approval.status !== 'APPROVED' || approval.actorId !== actorId ||
          approval.actionId !== actionId || approval.connectorId !== connectorId ||
          approval.resourceId !== resourceId || !Number.isSafeInteger(approval.expiresAt) ||
          approval.expiresAt <= Date.now()) return { ok: false, code: 'CONNECTOR_ACTION_APPROVAL_REQUIRED' };
    }
    return { ok: true, adapter, action, connection };
  }

  return freeze({ resolveAction });
}

export function buildProfessionalToolConnectionProposal({ profileId, selectedToolIds = [] } = {}) {
  const recommendation = getProfessionalToolRecommendations(profileId);
  if (!recommendation.ok) return recommendation;
  if (!Array.isArray(selectedToolIds) || selectedToolIds.length > 20 ||
      new Set(selectedToolIds).size !== selectedToolIds.length) {
    return { ok: false, code: 'INVALID_TOOL_SELECTION' };
  }
  const selected = [];
  for (const id of selectedToolIds) {
    const tool = BY_ID.get(id);
    if (!tool || !tool.profiles.includes(profileId)) return { ok: false, code: 'TOOL_NOT_RECOMMENDED_FOR_PROFILE', toolId: id };
    selected.push({
      connectorId: tool.id,
      provider: tool.name,
      requestedPermissions: tool.actions.map((action) => action.permission),
      connectionMethods: [...tool.methods],
      status: 'NOT_CONNECTED'
    });
  }
  return { ok: true, mode: 'PROPOSAL_ONLY', profileId, selected,
    requiresUserSelection: true, requiresProviderAuthorization: true,
    externalActionsPerformed: false };
}
