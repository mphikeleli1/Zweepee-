/**
 * Profession-specific depth packs for the adaptive professional workspace.
 *
 * These are starting work maps, not authoritative engineering instructions.
 * They guide AI discovery and task shaping; project standards, site conditions,
 * approved calculations and qualified professional judgement remain controlling.
 */
const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === 'object') {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  }
  return value;
};

const SHARED_ENGINEERING_FOUNDATION = {
  lifecycle: ['problem definition', 'investigation and data gathering', 'options and feasibility', 'design and review', 'procurement and implementation', 'verification and commissioning', 'operation and maintenance', 'change control and decommissioning'],
  professionalResponsibilities: ['technical problem solving', 'design basis and assumptions', 'risk and impact assessment', 'quality assurance', 'technical communication', 'multidisciplinary coordination', 'records and traceability', 'ethical judgement and limits of competence'],
  projectControls: ['scope and requirements', 'interfaces and dependencies', 'cost and schedule', 'design reviews and approvals', 'document control', 'management of change', 'handover and lessons learned'],
  safeguards: ['confirm applicable jurisdiction and current standards', 'identify hazards before recommending work', 'show assumptions, units, inputs and uncertainty', 'flag missing or contradictory data', 'distinguish concept work from approved-for-construction work', 'require competent human review and sign-off where applicable']
};

const DISCIPLINES = {
  electrical: {
    key: 'electrical-engineering',
    title: 'Electrical engineering',
    purpose: 'Design, analyse, integrate, operate and maintain electrical power, electronic, control and related systems.',
    specialisationDiscovery: ['power systems and networks', 'generation, transmission and distribution', 'industrial electrical systems', 'protection and control', 'power electronics and drives', 'renewable energy and storage', 'building services and electrical installations', 'electronics and embedded systems', 'instrumentation, automation and control', 'telecommunications', 'functional safety and safety systems'],
    knowledgeAreas: ['electrical circuit theory and network analysis', 'AC and DC systems', 'power system studies and load flow', 'fault level and short-circuit analysis', 'protection coordination and relay settings', 'earthing, bonding and lightning protection', 'cables, switchgear, transformers, motors and generators', 'power quality, harmonics and electromagnetic compatibility', 'control systems, PLCs, SCADA and instrumentation', 'power electronics, converters and drives', 'energy efficiency, renewables, batteries and grid connection', 'electrical safety, isolation and safe work systems'],
    typicalWorkflows: ['capture load, demand, duty and reliability requirements', 'establish design criteria, supply characteristics and constraints', 'develop single-line diagrams and system architecture', 'size cables, transformers, switchgear and protective devices', 'perform relevant load-flow, fault, coordination and power-quality studies', 'review earthing, arc-flash and other electrical hazards', 'prepare specifications, drawings, schedules and bills of materials', 'coordinate civil, mechanical, process, instrumentation and utility interfaces', 'support installation inspections, testing and commissioning', 'plan maintenance, condition monitoring, fault investigation and upgrades'],
    deliverables: ['design basis and calculation reports', 'single-line and schematic diagrams', 'protection philosophy and coordination study', 'cable and equipment schedules', 'equipment specifications and data sheets', 'earthing and lightning protection design', 'control and instrumentation interface documents', 'inspection and test plans', 'commissioning procedures and test records', 'maintenance strategies and fault reports'],
    toolsAndModels: ['electrical CAD and schematic tools', 'power-system modelling and short-circuit software', 'protection coordination tools', 'PLC and SCADA engineering environments', 'instrument test equipment and power analysers', 'asset and maintenance management systems', 'calculation workbooks with controlled assumptions'],
    hazardsAndControls: ['electric shock and electrocution', 'arc flash and arc blast', 'unexpected energisation and stored energy', 'fire, overheating and insulation failure', 'induced voltage and backfeed', 'hazardous-area equipment suitability', 'safe isolation, lockout and test-before-touch practices', 'competent-person controls and permit systems'],
    evidenceToRequest: ['supply voltage, frequency, earthing arrangement and utility data', 'load list, demand profile, starting currents and critical loads', 'site conditions, environmental ratings and hazardous-area classification', 'available fault level and protection information', 'cable routes, lengths, installation methods and derating conditions', 'applicable standards, utility rules and client specifications', 'required reliability, redundancy, maintainability and future capacity'],
    standardsCaveat: 'Identify the standards and legal requirements applicable to the project location and asset type; never assume a single code set applies to every installation.'
  },
  chemical: {
    key: 'chemical-engineering',
    title: 'Chemical engineering',
    purpose: 'Design, analyse, scale, operate and improve processes that transform materials and energy safely and efficiently.',
    specialisationDiscovery: ['process design and simulation', 'process safety and risk engineering', 'oil, gas and petrochemicals', 'minerals processing and hydrometallurgy', 'water and wastewater treatment', 'pharmaceutical and biotechnology processes', 'food and beverage processing', 'energy, hydrogen and carbon management', 'materials and polymers', 'plant operations and optimisation', 'environmental and emissions engineering'],
    knowledgeAreas: ['material and energy balances', 'thermodynamics and phase behaviour', 'fluid mechanics and pressure drop', 'heat and mass transfer', 'reaction engineering and kinetics', 'separation processes and unit operations', 'process control, instrumentation and automation', 'process simulation and equipment design', 'corrosion, materials selection and integrity', 'process safety, relief systems and hazard studies', 'utilities, energy efficiency and emissions', 'waste minimisation, water management and environmental performance'],
    typicalWorkflows: ['define product, feedstock, throughput and quality requirements', 'establish process basis, boundaries and design cases', 'develop block flow diagrams and process flow diagrams', 'prepare heat and material balances', 'select and size reactors, columns, exchangers, pumps and other equipment', 'develop piping and instrumentation diagrams and control narratives', 'evaluate relief, containment, safeguards and process hazards', 'review operability, maintainability, utilities and environmental impacts', 'support commissioning, operating procedures and performance testing', 'investigate deviations, optimise yield, energy use and plant reliability'],
    deliverables: ['process design basis and process description', 'block flow and process flow diagrams', 'heat and material balance reports', 'equipment sizing and datasheets', 'piping and instrumentation diagrams', 'control philosophy and cause-and-effect documentation', 'relief and flare system calculations', 'HAZID, HAZOP and risk-study actions', 'operating procedures and commissioning plans', 'process performance, debottlenecking and optimisation reports'],
    toolsAndModels: ['process simulators and thermodynamic packages', 'heat and material balance models', 'hydraulic and relief-system calculation tools', 'equipment sizing and rating tools', 'P&ID and process drafting systems', 'plant historians, laboratory information and operations data', 'statistical analysis and process optimisation tools'],
    hazardsAndControls: ['flammable, explosive, toxic, corrosive or reactive materials', 'high pressure, vacuum and high temperature', 'runaway reactions and incompatible substances', 'loss of containment, leaks and harmful exposure', 'overpressure, fire, explosion and escalation', 'confined spaces and hazardous atmospheres', 'wastewater, emissions and environmental releases', 'management of change, operating limits and process safety barriers'],
    evidenceToRequest: ['feedstock composition, variability and material properties', 'product specification, capacity and operating envelope', 'process conditions, operating cases and turndown requirements', 'reaction kinetics, thermodynamic model and data quality', 'equipment constraints, piping data and utility availability', 'materials compatibility, corrosion and contamination risks', 'site hazards, inventories, safeguards and emergency systems', 'environmental permits, discharge limits and applicable regulations'],
    standardsCaveat: 'Identify process-safety, pressure-equipment, environmental and industry requirements for the actual facility and jurisdiction; confirm current editions with the responsible engineer.'
  }
};

const GENERIC_BLUEPRINT = {
  key: 'profession-discovery',
  title: 'Profession-specific workspace',
  purpose: 'Build a work model from the person’s actual profession, specialisation and practice context.',
  specialisationDiscovery: [],
  knowledgeAreas: [],
  typicalWorkflows: SHARED_ENGINEERING_FOUNDATION.lifecycle,
  deliverables: [],
  toolsAndModels: [],
  hazardsAndControls: [],
  evidenceToRequest: ['What work do you personally do?', 'Which specialisation or practice area applies?', 'What project, asset, client or service is involved?', 'Which standards, laws or professional rules govern this work?', 'What output do you need and who must review or approve it?'],
  standardsCaveat: 'Do not invent specialist knowledge, standards or authority. Discover the practice area and validate sources before shaping consequential work.'
};

function normalize(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Resolve a discipline blueprint without relying on a fixed profession catalogue.
 * Unknown professions receive a structured discovery workspace, never a fake
 * specialist profile. Specialisation is retained for deeper tailoring.
 */
export function resolveProfessionalDisciplineBlueprint({ profession, specialisation = null } = {}) {
  const name = normalize(profession);
  if (!name) return { ok: false, code: 'PROFESSION_REQUIRED' };
  const isElectrical = /electrical|power engineer|electronics engineer/.test(name);
  const isChemical = /chemical|process engineer/.test(name);
  const base = isElectrical ? DISCIPLINES.electrical : isChemical ? DISCIPLINES.chemical : GENERIC_BLUEPRINT;
  const requested = specialisation && String(specialisation).trim() ? String(specialisation).trim() : null;
  const matches = !requested || base.specialisationDiscovery.some((item) => normalize(item) === normalize(requested));
  return {
    ok: true,
    blueprint: freeze({
      ...SHARED_ENGINEERING_FOUNDATION,
      ...base,
      requestedSpecialisation: requested,
      specialisationConfirmed: !requested || matches,
      specialisationOptions: base.specialisationDiscovery,
      tailoringStatus: isElectrical || isChemical ? 'DISCIPLINE_STARTER_PROFILE' : 'DISCOVERY_REQUIRED',
      contextOnly: true,
      executionAuthority: 'NONE',
      scopeChangePolicy: 'PROPOSE_AND_CONFIRM',
      professionalReview: 'REQUIRED_WHERE_LAW_OR_PROFESSIONAL_RULES_REQUIRE'
    }),
    clarificationRequired: Boolean(requested && !matches) || base === GENERIC_BLUEPRINT
  };
}
