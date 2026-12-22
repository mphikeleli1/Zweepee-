/**
 * Specialist overlays for the universal professional workspace.
 *
 * Overlays add discipline-level practice detail to domain workspaces. They are
 * discovery and task-shaping aids only; they do not certify calculations,
 * replace authoritative standards, or grant professional authority.
 */
const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === 'object') return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, freeze(item)])
  ));
  return value;
};
const norm = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const ENGINEERING = [
  {
    id:'electrical-engineering', aliases:['electrical engineer','electrical engineering'],
    knowledge:['power generation, transmission and distribution','load flow, fault levels and system stability','protection coordination and relay applications','earthing, bonding and lightning protection','cables, transformers, switchgear, motors and generators','power quality, harmonics and EMC','industrial control, PLC, SCADA and instrumentation','renewables, storage, grid connection and power electronics'],
    workflows:['confirm supply characteristics, load profile, reliability and design boundary','collect utility data, single-line diagrams, equipment and site information','establish design criteria, fault assumptions and applicable rules','develop network or installation architecture and equipment selection','perform load, fault, protection, cable and earthing studies as relevant','coordinate controls, civil, mechanical, process and utility interfaces','prepare drawings, schedules, specifications and calculation records','review electrical hazards, isolation and commissioning requirements','verify installation, test results, protection settings and handover'],
    deliverables:['electrical design basis','load list and demand assessment','single-line diagrams','load-flow and fault-level studies','protection coordination and relay settings report','cable and equipment schedules','earthing and lightning protection design','control and instrumentation interface documents','inspection, test and commissioning records'],
    evidence:['utility supply and fault-level data','load list, demand and starting profiles','earthing arrangement and site conditions','cable routes, lengths and installation methods','equipment ratings and manufacturer data','hazardous-area classification','applicable authority and client requirements'],
    risks:['electric shock and arc flash','unexpected energisation and stored energy','fire, overheating and insulation failure','backfeed and induced voltage','incorrect protection coordination','unsafe commissioning or isolation']
  },
  {
    id:'chemical-engineering', aliases:['chemical engineer','chemical engineering','process engineer','process engineering'],
    knowledge:['material and energy balances','thermodynamics, phase behaviour and physical properties','fluid flow, hydraulics and pressure drop','heat and mass transfer','reaction engineering and kinetics','separation processes and unit operations','process simulation and equipment design','process control and instrumentation','relief systems, containment and process safety','water, emissions, waste and energy efficiency'],
    workflows:['confirm feed, product, capacity, quality and operating envelope','establish process basis, design cases and property data sources','develop block flow and process flow diagrams','prepare heat and material balances and reconcile data','select and size reactors, columns, exchangers, pumps and piping','develop P&IDs, control narratives and equipment specifications','assess relief, containment, operability and process hazards','coordinate mechanical, electrical, civil and control interfaces','support commissioning, operating procedures and performance testing','manage deviations, optimisation and controlled process changes'],
    deliverables:['process design basis and description','block flow and process flow diagrams','heat and material balance','equipment sizing and datasheets','P&IDs and line/equipment lists','control philosophy and cause-and-effect','relief and flare calculations','HAZID/HAZOP action register','operating and commissioning procedures','process performance and optimisation report'],
    evidence:['feed composition and variability','product specification and throughput','operating pressure, temperature and cases','validated kinetics and thermodynamic model','equipment, piping and utility data','materials compatibility and corrosion data','inventories, safeguards and emergency systems','environmental permits and discharge limits'],
    risks:['flammable, toxic, corrosive or reactive materials','runaway reaction and incompatible substances','high pressure, vacuum and temperature','loss of containment and harmful exposure','overpressure, fire and explosion','environmental release and process safety barrier failure']
  },
  {
    id:'civil-engineering', aliases:['civil engineer','civil engineering'],
    knowledge:['site investigation and ground conditions','surveying, levels and setting out','roads, drainage and transport infrastructure','water supply, wastewater and stormwater systems','concrete, steel, earthworks and pavement design','hydrology, hydraulics and flood assessment','construction methods, temporary works interfaces and constructability'],
    workflows:['confirm project brief, design life, site and authority requirements','review survey, geotechnical, hydrological and utility information','establish design criteria, loads, materials and environmental conditions','develop options and assess whole-life cost and resilience','complete discipline calculations and coordinate interfaces','prepare plans, profiles, sections, details and specifications','review constructability, temporary works interfaces and construction risks','support inspections, materials testing, commissioning and handover'],
    deliverables:['design criteria report','site and investigation review','earthworks and pavement design','road and drainage drawings','water and sewer network calculations','stormwater and flood assessment','technical specifications and quantities','inspection and test records'],
    evidence:['topographical and cadastral survey','geotechnical report and groundwater data','catchment and rainfall inputs','traffic or demand forecasts','existing services and wayleaves','materials test results','authority and environmental conditions'],
    risks:['ground instability and settlement','flooding and erosion','buried service strikes','temporary works and construction interfaces','public safety and environmental impacts']
  },
  {
    id:'mechanical-engineering', aliases:['mechanical engineer','mechanical engineering'],
    knowledge:['machine design, mechanics and stress analysis','thermodynamics and heat transfer','fluid systems, pumps, fans and compressors','HVAC and refrigeration','rotating equipment, bearings and vibration','materials, fatigue, wear and failure analysis','manufacturing, tolerances and maintainability'],
    workflows:['capture duty, operating envelope and performance requirements','establish loads, boundary conditions and design life','select materials, components and design concept','perform mechanical, thermal, fluid or vibration analysis as relevant','check failure modes, guarding, maintainability and interfaces','prepare models, drawings, calculations and specifications','support fabrication inspection, installation and acceptance testing','plan condition monitoring, maintenance and lifecycle changes'],
    deliverables:['mechanical design basis','equipment sizing and selection','stress and thermal calculations','GA and manufacturing drawings','HVAC or piping schedules','equipment datasheets','FAT/SAT and commissioning records','maintenance and failure analysis reports'],
    evidence:['duty points and operating profile','loads, speeds, pressures and temperatures','fluid properties and utility conditions','material and corrosion environment','equipment vendor data','maintenance history and failure records'],
    risks:['rotating machinery and stored energy','pressure and temperature hazards','fatigue and mechanical failure','lifting and installation hazards','refrigerant and ventilation hazards']
  },
  {
    id:'structural-engineering', aliases:['structural engineer','structural engineering'],
    knowledge:['structural mechanics and stability','load paths and combinations','concrete, steel, timber and masonry design','foundations and soil-structure interaction','wind, seismic and dynamic effects','durability, fire and robustness','structural assessment and rehabilitation'],
    workflows:['identify structure, use, design life and consequence category','collect geometry, materials, geotechnical and condition data','establish actions, combinations and design criteria','develop load paths and structural scheme','analyse strength, stability, serviceability and robustness','detail connections, reinforcement and construction sequence interfaces','independently check critical assumptions and calculations','review site changes, inspection findings and as-built records'],
    deliverables:['structural design basis','analysis model and calculation report','foundation and framing drawings','reinforcement and connection details','condition assessment','design check certificate where authorised','inspection and remedial work records'],
    evidence:['measured geometry and condition survey','material strengths and test records','geotechnical parameters','occupancy and imposed loads','wind, seismic and environmental actions','construction deviations and previous alterations'],
    risks:['collapse and progressive failure','unverified existing structure capacity','construction-stage instability','fire and durability degradation','unsafe alterations or penetrations']
  },
  {
    id:'mining-engineering', aliases:['mining engineer','mining engineering'],
    knowledge:['mine planning and production systems','geology, geotechnical and ground control interfaces','drill, blast, load and haul operations','ventilation and mine services','mineral processing and material handling interfaces','occupational health, safety and emergency systems','closure, rehabilitation and environmental management'],
    workflows:['confirm commodity, mining method, asset and operating phase','review geological model, surveys and geotechnical domains','develop mine design, sequence and production assumptions','coordinate ground support, ventilation, services and access','assess equipment, people, materials and production constraints','review hazards, emergency readiness and statutory controls','monitor actual performance against plan','manage changes, incidents, rehabilitation and closure records'],
    deliverables:['mine design and production schedule','drill and blast plan','ground control input pack','ventilation and services plan','equipment and fleet plan','production reconciliation','risk and statutory inspection register','rehabilitation and closure plan'],
    evidence:['resource and reserve model with provenance','survey and geotechnical data','ventilation measurements','equipment availability and productivity','ground support and inspection records','water, dust and environmental monitoring'],
    risks:['ground fall and seismic events','explosives and blasting hazards','ventilation failure and exposure','mobile equipment interaction','water ingress and emergency egress']
  },
  {
    id:'industrial-engineering', aliases:['industrial engineer','industrial engineering'],
    knowledge:['operations research and optimisation','process mapping and systems design','capacity, throughput and bottleneck analysis','facility layout and material flow','work measurement and ergonomics','quality engineering and statistical process control','reliability, maintenance and lean systems'],
    workflows:['define service or production system and performance objective','map current-state process and collect representative data','validate demand, cycle time, capacity and constraints','identify bottlenecks, waste and operational risks','model improvement options and sensitivity','design future-state workflow, layout and controls','pilot changes with baseline and acceptance measures','monitor benefits and sustain standard work'],
    deliverables:['process maps and value-stream analysis','capacity and bottleneck model','facility layout','work measurement study','optimisation model','quality control plan','implementation and benefits report'],
    evidence:['time study and production/service records','demand profile and mix','equipment uptime and downtime','staffing and skill constraints','quality and rework data','layout and material-flow observations'],
    risks:['optimisation that shifts risk elsewhere','unsafe work intensification','poor data representativeness','uncontrolled process changes','benefits claimed without baseline']
  },
  {
    id:'geotechnical-engineering', aliases:['geotechnical engineer','geotechnical engineering'],
    knowledge:['soil and rock mechanics','site investigation and sampling','slope and excavation stability','foundations and settlement','retaining structures and ground improvement','groundwater and seepage','geohazards and geotechnical instrumentation'],
    workflows:['define geotechnical question and consequence of failure','plan investigation based on ground model uncertainty','review boreholes, samples, laboratory and in-situ tests','develop interpreted ground model and design parameters','analyse relevant limit states and construction stages','assess groundwater, movement and monitoring needs','specify verification, observational method and trigger levels','update model against construction and monitoring evidence'],
    deliverables:['geotechnical interpretive report','ground model and parameter schedule','foundation recommendations','slope and retaining analyses','excavation support design inputs','instrumentation and monitoring plan','construction verification records'],
    evidence:['borehole logs and coordinates','sample provenance and lab test methods','groundwater observations and seasonality','in-situ test results','nearby structures and services','construction sequence and monitoring data'],
    risks:['slope or excavation failure','differential settlement','liquefaction or ground movement','groundwater and piping','uncertain ground conditions']
  },
  {
    id:'environmental-engineering', aliases:['environmental engineer','environmental engineering'],
    knowledge:['environmental impact and risk assessment','air emissions and dispersion','water quality and treatment','waste and contaminated land','resource efficiency and pollution prevention','environmental monitoring and reporting','permits, conditions and environmental management systems'],
    workflows:['define facility, activity, receptors and regulatory setting','establish baseline conditions and data quality','identify sources, pathways, receptors and impacts','evaluate control and treatment options','prepare mitigation, monitoring and response measures','map permit conditions to owners and evidence','review monitoring results and exceedances','manage corrective action, reporting and closure'],
    deliverables:['environmental basis and aspect register','impact and risk assessment','emissions or water calculations','waste management plan','monitoring programme','permit compliance register','incident and corrective action report'],
    evidence:['baseline sampling and laboratory certificates','emission and discharge inventories','process and waste flow data','receptor and site sensitivity mapping','permit conditions and current regulator guidance','monitoring calibration and QA records'],
    risks:['pollution and human exposure','permit breach','invalid sampling or chain of custody','uncontrolled waste','failure to notify or respond to exceedance']
  },
  {
    id:'architect', aliases:['architect','architecture'],
    knowledge:['brief development and spatial programming','site, context and planning constraints','building design and code coordination','accessibility, fire and life safety interfaces','materials, envelope and building performance','BIM, consultant coordination and specifications','construction administration and design intent'],
    workflows:['translate client needs into a documented brief','review site, planning, survey and existing building constraints','develop concept options and obtain client direction','coordinate structure, services, fire and specialist inputs','develop spatial, envelope and technical design','check accessibility, compliance and buildability','issue controlled drawings and specifications','manage design queries, changes, inspections and handover'],
    deliverables:['architectural brief and area schedule','concept and developed design','plans, sections, elevations and details','finishes and door schedules','BIM model and coordination issue log','specifications and tender information','site inspection and handover records'],
    evidence:['client brief and approved changes','site survey and planning information','occupancy and accessibility requirements','consultant design inputs','product performance certificates','authority comments and approvals'],
    risks:['life-safety and accessibility omissions','design coordination clashes','unapproved substitutions','planning or building approval gaps','design intent lost during construction']
  },
  {
    id:'quantity-surveyor', aliases:['quantity surveyor','quantity surveying'],
    knowledge:['measurement rules and quantification','cost planning and estimating','procurement and tender analysis','contract administration and valuations','variations, claims and final accounts','life-cycle costing and value management','cost reporting and forecasting'],
    workflows:['confirm project scope, procurement route and cost basis','review drawings, specifications and measurement rules','prepare quantities and cost estimate with assumptions','benchmark rates and assess market evidence','prepare tender documentation and evaluate returns','value work and assess variations against contract','forecast final cost, cash flow and risk exposure','reconcile final account and archive substantiation'],
    deliverables:['cost plan and estimate','bill of quantities','tender comparison','interim valuation','variation assessment','cash-flow forecast','cost report','final account and audit trail'],
    evidence:['current drawing and specification revisions','measurement standard and basis','supplier quotations and rate sources','contract terms and change instructions','site measurement and progress evidence','risk allowances and exclusions']
  },
  {
    id:'building-services-engineering', aliases:['building services engineer','building services'],
    knowledge:['HVAC and thermal comfort','electrical distribution and lighting','public health and plumbing systems','fire detection and suppression interfaces','vertical transportation','building controls and energy performance','commissioning and facilities handover'],
    workflows:['capture occupancy, use, comfort and resilience requirements','review architecture, site, utility and authority constraints','calculate loads and establish system design criteria','select system concepts and coordinate plant and routes','develop coordinated layouts, schematics and schedules','review access, maintainability, fire and energy interfaces','prepare specifications and commissioning requirements','verify performance and complete asset handover'],
    deliverables:['services design basis','load calculations','plant and equipment schedules','coordinated services drawings','controls and sequence descriptions','specifications','commissioning scripts and results','asset information and O&M handover'],
    evidence:['occupancy and operating schedules','weather and design conditions','utility capacity and tariffs','architectural and structural models','equipment performance data','commissioning and seasonal test results'],
    risks:['inadequate ventilation or thermal comfort','fire and smoke-control interface failure','water hygiene and leakage','electrical and mechanical hazards','poor access for maintenance']
  }
];

export const PROFESSIONAL_SPECIALIST_PROFILES = freeze(ENGINEERING.map((item) => ({
  ...item,
  domainId:'engineering-built-environment',
  depthDimensions:['discipline knowledge','specialist workflow','discipline deliverables','tools and methods','evidence inputs','hazards and controls','interfaces and review'],
  contextOnly:true,
  executionAuthority:'NONE',
  requiresCurrentStandardsCheck:true,
  requiresCompetentReview:true
})));

export function resolveProfessionalSpecialistProfile({ domainId, profession, specialisation = null } = {}) {
  const p = norm(profession);
  const s = norm(specialisation);
  const matches = PROFESSIONAL_SPECIALIST_PROFILES.filter((item) =>
    (!domainId || item.domainId === domainId) &&
    (item.aliases.some((alias) => p === norm(alias) || p.includes(norm(alias)) || s === norm(alias) || s.includes(norm(alias))) ||
      item.id.replace(/-/g, ' ') === s)
  );
  if (matches.length !== 1) return {
    ok:true, profile:null,
    status:matches.length > 1 ? 'SPECIALIST_PROFILE_AMBIGUOUS' : 'SPECIALIST_PROFILE_NOT_YET_AVAILABLE',
    candidateProfiles:matches.map((item) => item.id),
    executionAuthority:'NONE'
  };
  return { ok:true, profile:matches[0], status:'SPECIALIST_PROFILE_AVAILABLE', executionAuthority:'NONE' };
}
