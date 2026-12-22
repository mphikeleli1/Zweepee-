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
,
  {
    id:'registered-nurse', domainId:'health-wellness', aliases:['nurse','registered nurse','nursing'],
    knowledge:['patient assessment and observations','care planning and nursing interventions','medication administration within authorised scope','infection prevention and control','clinical documentation and handover','patient education and escalation'],
    workflows:['confirm patient identity, consent and care setting','review current care plan, allergies and relevant history','record observations using approved equipment and methods','identify deterioration and escalate through clinical protocol','deliver only interventions within competence and authorisation','document care, response and outstanding risks','handover using structured clinical communication'],
    deliverables:['nursing assessment','care plan','observation chart','medication administration record','wound or procedure record','handover note','incident and escalation record'],
    evidence:['patient record and current orders','measured observations with date and time','allergy and medication reconciliation','approved clinical protocols','consent and escalation documentation'],
    risks:['missed clinical deterioration','medication error','infection transmission','patient identification failure','practice outside authorised scope']
  },
  {
    id:'medical-practitioner', domainId:'health-wellness', aliases:['doctor','medical doctor','physician','medical practitioner'],
    knowledge:['history taking and clinical examination','differential diagnosis and diagnostic reasoning','investigation selection and interpretation','treatment planning and shared decisions','referral and continuity of care','clinical risk, consent and record keeping'],
    workflows:['establish presenting concern, urgency and patient context','obtain relevant history and examination findings','identify red flags and arrange urgent care where indicated','form and document differential considerations','select investigations based on clinical judgement','discuss options, uncertainty and consent with patient','document plan and follow-up or referral','review response and update plan'],
    deliverables:['clinical consultation note','differential and assessment record','investigation request','treatment plan','referral letter','follow-up and safety-net instructions'],
    evidence:['patient-reported history','verified examination and investigation results','medication and allergy history','current clinical guidance and local protocols','patient preferences and consent'],
    risks:['missed emergency','diagnostic anchoring','unsafe prescribing','inadequate consent','confidentiality breach']
  },
  {
    id:'pharmacist', domainId:'health-wellness', aliases:['pharmacist','pharmacy'],
    knowledge:['prescription and legality checks','medication reconciliation','dose, formulation and interaction review','dispensing and supply controls','patient counselling','pharmacovigilance and stock governance'],
    workflows:['confirm patient and prescription details','check legal validity and prescriber authority','review allergies, interactions, dose and duplication','resolve discrepancies with prescriber before supply','dispense and label under applicable requirements','counsel patient and confirm understanding','record supply, intervention and adverse-event concerns'],
    deliverables:['dispensing record','medication review','prescription intervention note','patient counselling record','stock and controlled-item reconciliation'],
    evidence:['valid prescription and prescriber details','patient medication and allergy record','authoritative product information','current local medicines rules','dispensing and batch records'],
    risks:['wrong medicine or dose','interaction or contraindication','controlled medicine diversion','cold-chain failure','inadequate patient counselling']
  },
  {
    id:'chartered-accountant', domainId:'finance-accounting-insurance', aliases:['chartered accountant','accountant','professional accountant'],
    knowledge:['financial reporting framework','general ledger and reconciliations','revenue, expense, asset and liability recognition','consolidation and disclosures','internal controls and audit evidence','tax and statutory reporting interfaces'],
    workflows:['confirm entity, reporting period and engagement scope','obtain trial balance and supporting schedules','reconcile material balances to source evidence','assess accounting treatment against applicable framework','prepare journals and adjustments for review','draft financial statements and disclosures','complete review, sign-off and filing steps under authority','retain workpapers and resolve post-close queries'],
    deliverables:['financial statements','lead schedules and reconciliations','journal adjustment pack','accounting position paper','management accounts','close checklist and audit file'],
    evidence:['general ledger and trial balance','bank and third-party confirmations','contracts and invoices','asset and inventory registers','accounting policies and framework','review notes and approval trail'],
    risks:['material misstatement','unsupported journal','management override','inadequate audit trail','incorrect framework or period']
  },
  {
    id:'external-auditor', domainId:'finance-accounting-insurance', aliases:['auditor','external auditor','internal auditor'],
    knowledge:['audit planning and materiality','risk assessment and assertions','control design and operating effectiveness','sampling and substantive procedures','sufficiency and appropriateness of evidence','findings, reporting and independence'],
    workflows:['confirm engagement, independence and reporting framework','understand entity and assess material risks','set materiality and audit response','design tests linked to assertions and risks','obtain and evaluate evidence with provenance','investigate exceptions and contradictory evidence','review completion and subsequent events','prepare findings and report through authorised sign-off'],
    deliverables:['audit strategy and plan','risk and control matrix','test workpapers','sampling schedules','findings and management letter','completion memorandum','audit report draft'],
    evidence:['source documents and confirmations','system-generated reports and reliability checks','control walkthroughs and test results','sampling rationale','management representations','review and independence records'],
    risks:['insufficient evidence','management bias or override','independence conflict','undetected fraud or error','unsupported audit opinion']
  },
  {
    id:'tax-practitioner', domainId:'finance-accounting-insurance', aliases:['tax practitioner','tax accountant','tax consultant'],
    knowledge:['taxpayer and transaction classification','taxable income and deduction rules','VAT or sales tax treatment','withholding and payroll taxes','returns, assessments and objections','record retention and tax authority processes'],
    workflows:['confirm taxpayer, tax type, period and mandate','collect source records and reconcile to accounts','identify transactions and applicable tax treatment','verify current rules and official guidance for jurisdiction','prepare calculations and return draft','surface assumptions, elections and uncertain positions','obtain taxpayer review and explicit filing approval','file only through authorised route and track acknowledgement'],
    deliverables:['tax computation','return draft','supporting schedules','reconciliation','objection or response pack','tax calendar and evidence register'],
    evidence:['source invoices and statements','payroll and asset records','tax registrations and prior assessments','current official tax law and guidance','taxpayer declarations and approval'],
    risks:['wrong jurisdiction or tax period','unsupported deduction or declaration','missed filing/payment deadline','unauthorised filing','penalties and interest']
  },
  {
    id:'attorney', domainId:'legal-compliance', aliases:['attorney','lawyer','legal practitioner'],
    knowledge:['client intake and mandate','jurisdiction, causes of action and remedies','procedural rules and limitation periods','evidence and litigation strategy','contracts and legal drafting','professional conduct and confidentiality'],
    workflows:['identify client, parties, jurisdiction and matter type','confirm mandate, authority and conflict checks','build chronology from source evidence','identify procedural dates from verified current rules','research primary law and relevant authorities','prepare advice or document draft for responsible practitioner','obtain client instructions and review','file, serve or communicate only with explicit authority','track court or matter milestones and obligations'],
    deliverables:['matter opening record','legal chronology','research memorandum','pleadings or contract draft','client advice record','court deadline tracker','matter closure and cost record'],
    evidence:['client instructions and mandate','original documents and metadata','verified court rules and legislation','case law and source citations','filing receipts and correspondence'],
    risks:['missed limitation or court deadline','conflict of interest','privilege or confidentiality breach','unauthorised legal service','incorrect or outdated legal source']
  },
  {
    id:'compliance-officer', domainId:'legal-compliance', aliases:['compliance officer','compliance manager','regulatory compliance'],
    knowledge:['obligation identification and applicability','control design and mapping','regulatory horizon scanning','testing and monitoring','breach assessment and remediation','governance reporting and evidence retention'],
    workflows:['identify entity, activities, products and jurisdictions','maintain authoritative obligation register','map obligations to accountable owners and controls','assess control design and evidence of operation','monitor changes, incidents and overdue actions','triage potential breaches and preserve evidence','coordinate remediation and escalation','report status and retain approval trail'],
    deliverables:['compliance universe','obligation and control matrix','monitoring plan','breach assessment','remediation tracker','regulatory report','board compliance dashboard'],
    evidence:['current legislation and regulator notices','entity activity and licence scope','policies and procedures','control test evidence','incident and remediation records','accountable owner attestations'],
    risks:['missed regulatory change','false assurance','late breach escalation','incomplete evidence','conflict between jurisdictions']
  },
  {
    id:'software-engineer', domainId:'technology-digital', aliases:['software engineer','software developer','programmer'],
    knowledge:['requirements and domain modelling','application architecture and APIs','data persistence and migration','secure coding and threat modelling','automated testing and code review','deployment, observability and incident response'],
    workflows:['clarify user outcome and acceptance criteria','inspect repository, runtime and existing conventions','map affected components, data and integrations','propose minimal design and identify risks','implement isolated changes with reviewable commits','add tests for behaviour, failure and regression','review security, privacy and migration impact','deploy only through approved release process','monitor, document and support rollback'],
    deliverables:['requirements and technical design','architecture decision record','source changes','unit and integration tests','migration and rollback plan','release notes','runbook and incident record'],
    evidence:['repository revision and file paths','reproduction steps and logs','API contracts and data schemas','test results and coverage','dependency and security reports','deployment approval and rollback evidence'],
    risks:['data loss','security vulnerability','breaking change','unreviewed dependency','unsafe production deployment']
  },
  {
    id:'cybersecurity-specialist', domainId:'technology-digital', aliases:['cybersecurity specialist','security engineer','information security analyst'],
    knowledge:['asset and threat modelling','identity and access management','vulnerability assessment','security architecture and hardening','detection and incident response','privacy and evidence handling','security assurance and remediation'],
    workflows:['confirm written scope and authorised assets','inventory systems, identities and trust boundaries','identify threats and assess risk','perform only authorised checks within agreed limits','validate findings and preserve evidence safely','prioritise remediation by impact and exploitability','coordinate change approval and retesting','document residual risk and incident lessons'],
    deliverables:['asset and threat register','security assessment','vulnerability report','remediation plan','incident timeline','access review','security control evidence pack'],
    evidence:['written authorisation and scope','asset inventory and configuration','logs and timestamps','validated vulnerability evidence','control and remediation records','chain of custody where required'],
    risks:['testing beyond authorisation','service disruption','credential or personal-data exposure','false positive or unsupported severity','evidence tampering']
  },
  {
    id:'teacher', domainId:'employment-careers-education', aliases:['teacher','school teacher','educator'],
    knowledge:['curriculum interpretation and learning outcomes','lesson sequencing and pedagogy','inclusive and differentiated learning','assessment design and feedback','learner progress and intervention','safeguarding and classroom management'],
    workflows:['confirm grade, subject, curriculum and learner needs','identify prior knowledge and learning outcomes','design lesson sequence and accessible materials','prepare formative and summative assessment','teach and capture learner evidence','analyse progress and misconceptions','adapt instruction with documented rationale','communicate with guardians through authorised channels'],
    deliverables:['annual and term plan','lesson plan','learning materials','assessment rubric','marking and feedback record','learner progress report','intervention and support plan'],
    evidence:['curriculum and school policy','learner work and assessment results','accommodation needs shared lawfully','attendance and progress records','guardian and support-team communications'],
    risks:['child safeguarding failure','unfair assessment','learner-data disclosure','inaccessible instruction','unsupported claims about learner ability']
  },
  {
    id:'school-admissions-administrator', domainId:'employment-careers-education', aliases:['school admissions administrator','school administrator','admissions officer'],
    knowledge:['admissions criteria and application windows','catchment and placement rules','document and identity verification','capacity and waiting-list management','guardian consent and learner privacy','appeals and placement communication'],
    workflows:['identify learner, guardian and target school year','confirm guardian authority and application jurisdiction','retrieve current official admissions criteria and dates','capture application information and required evidence','check completeness and flag missing items','prepare application for guardian review','submit only after explicit guardian approval via authorised portal','record reference, status, requests and deadlines','support correction, appeal or placement follow-up'],
    deliverables:['admissions checklist','application draft','supporting-document register','submission reference log','placement and waiting-list tracker','appeal pack'],
    evidence:['guardian identity and authority','learner details and prior school record','official criteria and application dates','proof of residence where required','portal receipt and correspondence'],
    risks:['missed admissions window','incorrect learner information','unauthorised guardian action','exposure of child records','invented or outdated placement criteria']
  },
  {
    id:'geologist', domainId:'science-earth-research', aliases:['geologist','geology'],
    knowledge:['field mapping and structural geology','stratigraphy and lithology','sampling and analytical methods','geological modelling and resource estimation interfaces','geohazards and hydrogeology interfaces','uncertainty and data provenance'],
    workflows:['define geological question, scale and intended decision','compile maps, historical records and remote data','plan safe fieldwork and representative sampling','record location, orientation, lithology and observations','validate laboratory results and quality controls','interpret structure, sequence and geological model','document uncertainty and alternative interpretations','peer review and archive datasets and samples'],
    deliverables:['field mapping record','geological log','sampling plan and register','geological sections and maps','3D geological model','technical interpretation report','data and sample archive'],
    evidence:['coordinate reference and survey accuracy','field notes and photographs','sample identifiers and chain of custody','laboratory certificates and QA/QC','model version and assumptions','prior boreholes and mapping sources'],
    risks:['unsafe field conditions','sample contamination or mislabelling','overconfident interpretation','spatial data errors','unreported model uncertainty']
  },
  {
    id:'data-scientist', domainId:'science-earth-research', aliases:['data scientist','data science'],
    knowledge:['problem framing and target definition','data sourcing and lineage','statistical inference and experimental design','feature engineering and model evaluation','bias, fairness and uncertainty','deployment monitoring and reproducibility'],
    workflows:['define decision, users and measurable success','identify lawful data sources and permitted use','profile data quality, coverage and leakage','establish baseline and evaluation design','build reproducible analysis or model','evaluate performance, bias and uncertainty','present limitations and human review needs','deploy only through authorised governance','monitor drift and document model changes'],
    deliverables:['data inventory and dictionary','analysis plan','reproducible notebook or pipeline','model card and evaluation report','dashboard or decision support','monitoring and drift report'],
    evidence:['data lineage and consent or lawful basis','sampling and missingness analysis','versioned code and datasets','evaluation split and metrics','bias and uncertainty analysis','deployment and monitoring logs'],
    risks:['privacy breach','data leakage','biased or misleading model','unsupported causal claims','unmonitored drift']
  },
  {
    id:'electrician', domainId:'construction-trades-artisans', aliases:['electrician','electrical contractor','electrical artisan'],
    knowledge:['installation methods and wiring systems','circuit design and protection','earthing and bonding','testing and inspection','isolation and safe work practices','certification and defect rectification'],
    workflows:['confirm customer authority, site and installation scope','inspect supply, existing installation and hazards','identify applicable rules and required competent person','prepare quote and method for approval','isolate and prove dead using approved procedure','install or repair to verified design and product instructions','test continuity, insulation, polarity and protective measures as applicable','record results and arrange authorised certification','handover instructions and outstanding defects'],
    deliverables:['site assessment','quotation and scope','circuit schedule','test results','defect report','completion and certification records where authorised'],
    evidence:['supply characteristics','installation condition and circuit details','test instrument calibration','product ratings and instructions','applicable local electrical requirements','competent person and approval records'],
    risks:['electric shock and arc flash','fire from poor connections','unsafe isolation','unqualified certification','concealed installation defects']
  },
  {
    id:'plumber', domainId:'construction-trades-artisans', aliases:['plumber','plumbing contractor','plumbing artisan'],
    knowledge:['water distribution and pressure','sanitary drainage and venting','hot water systems','pipe materials and joining','leak detection and testing','backflow and water hygiene','installation and maintenance standards'],
    workflows:['confirm site, customer request and water system','inspect supply, drainage and access conditions','identify contamination, pressure and structural risks','prepare scope, materials and quote for approval','isolate relevant services safely','repair or install using compatible materials and methods','pressure or leak test and inspect drainage function','record work, defects and compliance evidence','handover maintenance and shut-off information'],
    deliverables:['plumbing inspection','materials and fixture schedule','quote and work order','test and commissioning record','leak or defect report','maintenance and handover record'],
    evidence:['pipe material, size and system layout','pressure and flow measurements','fixture and appliance specifications','photographs and inspection notes','test results and applicable local requirements'],
    risks:['water contamination','flooding and property damage','hot-water scalding','cross-connection and backflow','concealed leaks']
  },
  {
    id:'logistics-manager', domainId:'transport-travel-logistics', aliases:['logistics manager','supply chain manager','logistics planner'],
    knowledge:['demand and inventory planning','transport mode and route selection','warehouse and fulfilment operations','carrier procurement and service levels','customs and trade documentation','cost-to-serve and performance analysis'],
    workflows:['confirm shipment demand, service level and constraints','validate origin, destination, cargo and dates','compare capacity, mode, route, cost and risk','check carrier capability and required documentation','prepare booking and dispatch plan for approval','track milestones and exceptions','reconcile proof of delivery, costs and claims','analyse service performance and corrective actions'],
    deliverables:['shipment plan','transport booking','load and route plan','carrier scorecard','customs document checklist','proof-of-delivery register','cost and service report'],
    evidence:['shipment dimensions and commodity details','carrier rates and capacity source','route and border restrictions','customs and permit requirements','tracking events and delivery proof'],
    risks:['cargo loss or damage','unlicensed carrier','border delay or non-compliance','unsafe loading','uncontrolled freight cost']
  },
  {
    id:'farmer', domainId:'agriculture-food-environment', aliases:['farmer','farm manager','agricultural producer'],
    knowledge:['farm enterprise and seasonal planning','soil fertility and crop or livestock production','water and irrigation management','input procurement and safe use','biosecurity and animal welfare','harvest, storage and traceability','farm economics and market access'],
    workflows:['identify farm, enterprise, location and production goal','review seasonal conditions, soil, water and historical results','plan crop or livestock activities and resource needs','check input suitability, label directions and professional advice','schedule labour, equipment and critical operations','monitor production, pests, disease and welfare','record treatments, inputs, harvest and traceability','review yield, quality, costs and next-season changes'],
    deliverables:['farm production plan','field or herd register','input and treatment log','irrigation schedule','biosecurity plan','harvest and traceability record','enterprise budget and yield report'],
    evidence:['field boundaries and soil tests','weather and water availability','seed, breed and input specifications','treatment and withdrawal records where relevant','production and market records','current agricultural authority guidance'],
    risks:['unsafe pesticide or veterinary use','animal welfare breach','biosecurity event','water stress and soil degradation','food safety and traceability failure']
  }
,
  {
    id:'project-manager', domainId:'project-operations', aliases:['project manager','project management'],
    knowledge:['scope and requirements management','schedule and dependency planning','cost, resources and procurement','risk, issue and change control','quality and acceptance','governance, reporting and benefits'],
    workflows:['confirm sponsor, outcome, authority and constraints','establish scope, exclusions and acceptance criteria','decompose work, estimate effort and map dependencies','baseline schedule, budget, resources and risks','coordinate delivery and resolve blockers','assess change requests and obtain approval before baseline changes','verify deliverables and acceptance evidence','transition outputs and close lessons and benefits'],
    deliverables:['project charter','scope and requirements register','schedule and budget baseline','RAID register','change log','status report','acceptance and handover pack','lessons learned'],
    evidence:['approved scope and baseline','owner and decision rights','work estimates and dependencies','resource commitments','risk and issue evidence','acceptance and benefits measures'],
    risks:['scope creep','unmanaged dependencies','unapproved changes','misleading status','unowned delivery risks']
  },
  {
    id:'human-resources-practitioner', domainId:'administration-back-office', aliases:['hr practitioner','human resources practitioner','hr manager','human resources manager'],
    knowledge:['workforce planning and role design','recruitment and selection','employee lifecycle and records','performance and development','employee relations and case management','payroll and benefits interfaces','employment law and confidentiality'],
    workflows:['identify workforce need and decision authority','confirm role, policy and jurisdiction','collect only necessary employee or candidate information','prepare recruitment, performance or case documentation','check fairness, consistency and supporting evidence','route sensitive decisions to authorised HR or legal reviewer','communicate through approved channels','record outcome, deadlines and retention requirements'],
    deliverables:['role profile','recruitment pack','interview scorecard','employee lifecycle checklist','performance plan','case chronology','workforce report','policy and training record'],
    evidence:['approved organisational policy','role and performance criteria','employee or candidate records','meeting notes and source documents','current employment requirements','review and decision trail'],
    risks:['discrimination','unlawful employment action','confidential employee-data exposure','retaliation or unfair process','unauthorised payroll or contract change']
  },
  {
    id:'journalist', domainId:'media-creative', aliases:['journalist','reporter','news journalist'],
    knowledge:['news judgement and public interest','source verification and corroboration','interviewing and right of reply','fact checking and editorial standards','defamation, privacy and source protection','publication and correction processes'],
    workflows:['define story question and public-interest basis','identify claims, affected parties and source risks','gather primary records and corroborate independently','seek comment and record response attempts fairly','separate verified facts, allegations and analysis','submit copy and evidence for editorial review','verify headline, images, captions and legal risks','publish only through authorised editorial process','correct transparently and preserve source records'],
    deliverables:['story pitch','interview plan','source and evidence log','fact-check sheet','article or script draft','right-of-reply record','correction note'],
    evidence:['primary documents and original media','source identity and reliability assessment','timestamps and provenance','responses and attempts to obtain comment','editorial and legal review notes'],
    risks:['defamation','misinformation','source exposure','privacy harm','manipulated or miscaptioned media']
  },
  {
    id:'graphic-designer', domainId:'media-creative', aliases:['graphic designer','visual designer','brand designer'],
    knowledge:['visual communication and hierarchy','brand systems and design tokens','layout, typography and colour','accessibility and inclusive design','print and digital production specifications','asset licensing and version control'],
    workflows:['clarify audience, message, channel and deliverable sizes','collect approved brand assets and references','develop concepts and layout directions','check readability, accessibility and platform constraints','prepare production files and verify technical specifications','present proofs and record client feedback','apply approved revisions and preserve version history','handover source files, exports and licence records'],
    deliverables:['creative brief','moodboard and concepts','brand or campaign assets','layout and production artwork','design system components','export package and usage guide'],
    evidence:['approved brand guidelines','asset ownership and licences','content and copy approval','target dimensions and output specs','accessibility checks and client sign-off'],
    risks:['unlicensed assets','inaccessible design','incorrect production specifications','brand misuse','unapproved publication']
  },
  {
    id:'retail-manager', domainId:'retail-commerce', aliases:['retail manager','store manager','retail operations manager'],
    knowledge:['store operations and service levels','sales, margin and stock performance','staffing and shift planning','shrinkage and loss prevention','customer complaints and returns','health, safety and merchandising'],
    workflows:['review store goals, trading hours and operating constraints','check sales, stock, labour and service indicators','identify availability, staffing and customer issues','assign actions and accountable owners','coordinate replenishment, promotions and service recovery','monitor execution and exceptions','reconcile results and report performance'],
    deliverables:['daily store plan','shift and staffing schedule','stock exception report','merchandising checklist','customer issue log','sales and margin report','store compliance checklist'],
    evidence:['POS and inventory reports','staff availability and role authorisations','supplier and promotion terms','customer complaint records','store inspection and safety evidence'],
    risks:['unsafe staffing levels','stock and cash loss','misleading pricing','unfair customer treatment','unapproved discounts or commitments']
  },
  {
    id:'travel-consultant', domainId:'transport-travel-logistics', aliases:['travel consultant','travel agent','travel advisor'],
    knowledge:['traveller requirements and itinerary design','air, rail, bus and accommodation inventory','fare and booking conditions','visa and entry requirement source checking','insurance and disruption handling','supplier and booking reconciliation'],
    workflows:['capture traveller names as on identity documents and trip needs','confirm dates, origin, destination, budget and constraints','check current availability, fare rules and supplier conditions','verify entry and transit requirements against official sources','present options, exclusions and total costs transparently','obtain traveller approval before booking or payment','issue itinerary and supplier references through authorised provider','monitor changes, disruptions and traveller support'],
    deliverables:['travel brief','itinerary options','cost comparison','booking confirmation pack','entry-requirement checklist','disruption and rebooking record'],
    evidence:['traveller instructions and identity details needed for booking','live supplier availability and fare conditions','official immigration and transit sources','insurance terms','booking references and payment approvals'],
    risks:['incorrect visa or transit information','name or date mismatch','hidden fare restrictions','unapproved purchase','missed disruption notification']
  },
  {
    id:'aviation-pilot', domainId:'transport-travel-logistics', aliases:['pilot','commercial pilot','aviation pilot'],
    knowledge:['flight planning and operational control','aircraft performance and limitations','weather and aeronautical information','airspace, route and airport procedures','crew resource management','maintenance status and operational risk'],
    workflows:['confirm operation, aircraft, crew and operational authority','review aircraft status, documents and limitations','obtain current weather, NOTAM and route information','complete performance, fuel and weight-and-balance planning','assess threats, alternates and decision points','conduct required briefings and checks','operate only under licensed pilot command and approved procedures','record flight, defects, deviations and post-flight actions'],
    deliverables:['flight plan','weight and balance calculation','weather and NOTAM briefing','operational risk assessment','flight and defect records','post-flight report'],
    evidence:['aircraft documents and maintenance release','current weather and aeronautical information','crew licences and currency','route and performance data','operational approvals and flight records'],
    risks:['weather and terrain exposure','aircraft performance limits','airspace infringement','fatigue and human factors','operation without required authority']
  },
  {
    id:'drone-operator', domainId:'transport-travel-logistics', aliases:['drone operator','uav pilot','remotely piloted aircraft operator'],
    knowledge:['mission planning and airspace assessment','aircraft capability and payload limits','weather and site risk','visual line of sight and operational boundaries','data capture and privacy','maintenance, battery and flight records'],
    workflows:['define mission purpose, site and deliverable','confirm operator competence, aircraft and permissions','check airspace, landowner consent and local rules','assess weather, people, obstacles and emergency landing options','plan battery, payload, route and operating limits','brief crew and establish abort criteria','conduct operation within approved limits','securely process imagery and protect third-party privacy','record flight, defects and deliver outputs'],
    deliverables:['mission plan','site and airspace assessment','risk assessment','flight log','inspection or survey imagery','data processing report','maintenance and incident record'],
    evidence:['operator credentials and approvals','aircraft registration and maintenance records','airspace and weather source','landowner and subject consent where required','flight logs and original media metadata'],
    risks:['collision or flyaway','airspace violation','injury to people or property','privacy infringement','battery or payload failure']
  },
  {
    id:'executive-assistant', domainId:'administration-back-office', aliases:['executive assistant','personal assistant','administrative assistant'],
    knowledge:['executive priorities and delegation','calendar and travel coordination','meeting preparation and minutes','correspondence and document control','confidential information handling','action and decision tracking'],
    workflows:['confirm executive priorities and delegated authority','triage requests by urgency, importance and confidentiality','coordinate calendar, travel and meeting logistics','prepare agenda and source materials','capture decisions and actions accurately','draft correspondence for review','follow up with owners and track deadlines','archive records according to policy'],
    deliverables:['daily briefing','calendar and travel plan','meeting agenda and minutes','decision and action log','correspondence drafts','document register'],
    evidence:['executive instructions and delegation','verified attendee and meeting details','current source documents','decision owner and due dates','confidentiality and retention rules'],
    risks:['unauthorised commitments','confidentiality breach','calendar or travel error','misstated decision','missed follow-up']
  },
  {
    id:'veterinarian', domainId:'agriculture-food-environment', aliases:['veterinarian','veterinary surgeon','vet'],
    knowledge:['animal history and clinical examination','diagnostics and differential assessment','preventive care and vaccination','medicine use and withdrawal requirements','animal welfare and biosecurity','herd health and population medicine'],
    workflows:['identify animal, owner and clinical setting','obtain history, husbandry and prior treatment records','assess urgency and arrange emergency care when needed','examine and select appropriate diagnostics','develop treatment or preventive plan within professional judgement','explain options, consent, costs and follow-up','record medicines, batch and withdrawal instructions where applicable','monitor response and report notifiable concerns through proper channels'],
    deliverables:['clinical record','diagnostic and treatment plan','prescription or medicine record','vaccination and herd-health schedule','biosecurity plan','referral and follow-up note'],
    evidence:['animal identification and owner authority','history and examination findings','laboratory and diagnostic results','medicine label and current veterinary guidance','withdrawal and notifiable-disease requirements'],
    risks:['animal suffering','zoonotic exposure','medicine residue in food chain','biosecurity breach','treatment beyond competence']
  },
  {
    id:'food-technologist', domainId:'agriculture-food-environment', aliases:['food technologist','food scientist','food technology'],
    knowledge:['food formulation and processing','microbiological and chemical hazards','HACCP and preventive controls','shelf-life and packaging','sensory and quality testing','traceability, labelling and recall'],
    workflows:['define product, process, target consumer and shelf life','map ingredients, suppliers and process steps','identify biological, chemical and physical hazards','establish critical controls and validated limits','conduct trials and verify product quality','check label, allergen and packaging information','approve controlled production specification','monitor deviations, traceability and corrective actions'],
    deliverables:['product specification','process flow diagram','HACCP study','batch and quality records','shelf-life report','label and allergen review','recall and traceability procedure'],
    evidence:['ingredient and supplier specifications','process parameters and validation','laboratory and environmental results','packaging performance data','batch traceability and deviation records','current food safety and labelling rules'],
    risks:['foodborne illness','undeclared allergen','contamination','invalid shelf-life claim','traceability or recall failure']
  }
,
  {
    id:'psychologist', domainId:'health-wellness', aliases:['psychologist','clinical psychologist','counselling psychologist'],
    knowledge:['psychological assessment and formulation','therapeutic approaches and treatment planning','risk assessment and safeguarding','informed consent and confidentiality','progress monitoring and outcome measures','referral and multidisciplinary care'],
    workflows:['confirm client identity, consent, presenting concern and service scope','assess immediate safety and urgent referral needs','gather relevant history and context with sensitivity','develop formulation using appropriate evidence and professional judgement','agree goals and treatment approach with client','document sessions and risk management appropriately','review progress and adapt plan with consent','refer or escalate when needs exceed competence or setting'],
    deliverables:['intake and consent record','assessment summary','case formulation','treatment plan','progress note','risk and safety plan','referral summary'],
    evidence:['client-reported history and goals','validated assessment results where appropriate','session and outcome records','current professional guidance','consent and referral documentation'],
    risks:['suicide or self-harm risk not escalated','breach of confidentiality','inappropriate assessment or diagnosis','boundary or dual-relationship concerns','practice outside competence']
  },
  {
    id:'dentist', domainId:'health-wellness', aliases:['dentist','dental surgeon','dental practitioner'],
    knowledge:['oral health assessment','dental imaging and diagnostic interpretation','restorative and preventive care','periodontal and endodontic care','infection prevention and instrument control','treatment consent and clinical records'],
    workflows:['confirm patient identity, medical history and consent','assess presenting concern and urgent symptoms','perform examination and indicated diagnostics','explain findings, options, risks and costs','agree treatment plan and obtain informed consent','deliver care within competence and facility controls','document materials, procedures and post-care instructions','arrange review, referral or emergency escalation'],
    deliverables:['dental examination record','diagnostic and imaging report','treatment plan and estimate','procedure note','consent record','post-treatment instructions','referral and recall schedule'],
    evidence:['medical and dental history','examination findings and images','material and device records','infection-control checks','patient consent and follow-up'],
    risks:['missed oral or systemic red flags','infection transmission','wrong-site or wrong-procedure event','inadequate anaesthetic or medical risk review','consent failure']
  },
  {
    id:'financial-planner', domainId:'finance-accounting-insurance', aliases:['financial planner','financial adviser','financial advisor'],
    knowledge:['client goals and financial circumstances','risk tolerance and capacity for loss','cash flow, debt and savings analysis','investment and insurance product features','fees, conflicts and disclosure','suitability, review and record keeping'],
    workflows:['confirm client identity, mandate and regulated scope','collect financial circumstances and stated goals','assess risk profile, time horizon and constraints','identify missing information and explain assumptions','compare suitable options, costs and material risks','provide regulated advice only when appropriately authorised','document rationale, disclosures and client decision','review changes and maintain records'],
    deliverables:['fact-find','goals and needs analysis','risk profile','scenario and cash-flow analysis','recommendation record where authorised','disclosure and review pack'],
    evidence:['client-provided financial information','verified product disclosures and fee schedules','current regulatory requirements','risk assessment and suitability rationale','client consent and decision record'],
    risks:['unsuitable recommendation','conflict of interest','misleading return assumptions','unauthorised regulated advice','client data exposure']
  },
  {
    id:'insurance-claims-handler', domainId:'finance-accounting-insurance', aliases:['claims handler','insurance claims professional','claims assessor'],
    knowledge:['policy wording and coverage triggers','notification and claim validation','loss assessment and evidence','exclusions, limits and excesses','fraud indicators and fair treatment','settlement and dispute processes'],
    workflows:['confirm policyholder, policy and claim reference','check notification requirements and coverage period','capture incident facts and preserve original evidence','map facts to policy wording without prejudging outcome','request proportionate missing evidence','refer technical, legal or fraud concerns to authorised specialists','prepare assessment and decision rationale for approval','communicate outcome, dispute route and records'],
    deliverables:['claim intake','coverage checklist','evidence register','loss assessment','reserve or settlement recommendation','decision letter draft','complaint and recovery tracker'],
    evidence:['policy schedule and wording version','incident timeline and statements','photos, invoices and expert reports','premium and coverage status','assessment rationale and approval record'],
    risks:['wrongful denial or acceptance','evidence tampering','privacy breach','conflict or unfair claims handling','unsupported fraud allegation']
  },
  {
    id:'mediator', domainId:'legal-compliance', aliases:['mediator','mediation practitioner','conflict resolution practitioner'],
    knowledge:['mediation process and impartiality','party consent and suitability screening','issue identification and interests','confidentiality and caucus boundaries','option generation and reality testing','agreement drafting and enforceability review'],
    workflows:['confirm parties, referral and voluntary participation','screen safety, power imbalance and suitability','explain process, confidentiality limits and mediator role','identify issues and each party’s perspective','facilitate options without imposing a decision','record only agreed terms and authorised notes','allow independent advice before signing where needed','close or refer unresolved matters appropriately'],
    deliverables:['mediation intake','participation agreement','issues summary','option record','settlement term sheet','closure or referral record'],
    evidence:['party identities and authority','consent and process agreement','relevant documents voluntarily shared','agreed terms and independent review record'],
    risks:['coercion or unsafe joint process','perceived bias','confidentiality breach','mediator exceeding neutral role','unclear or unenforceable terms']
  },
  {
    id:'hydrologist', domainId:'science-earth-research', aliases:['hydrologist','hydrology specialist'],
    knowledge:['catchment hydrology and rainfall-runoff','surface water and groundwater systems','flood frequency and drought analysis','water balance and resource assessment','hydrological modelling and calibration','monitoring network design and uncertainty'],
    workflows:['define catchment, question, scale and decision context','compile rainfall, flow, terrain, land-use and abstraction data','check station quality, gaps and temporal consistency','select model and document assumptions','calibrate and validate against independent observations','test scenarios and uncertainty','interpret impacts and operational implications','archive model, inputs and reproducible results'],
    deliverables:['hydrological assessment','water balance','flood or drought study','model files and calibration report','monitoring plan','technical report and uncertainty statement'],
    evidence:['gauged flow and rainfall records','catchment boundaries and terrain data','land-use and abstraction records','model version and calibration data','field measurements and metadata'],
    risks:['mischaracterised flood hazard','poor data quality','model overfitting','unreported uncertainty','unsafe field monitoring']
  },
  {
    id:'network-engineer', domainId:'technology-digital', aliases:['network engineer','network administrator'],
    knowledge:['network topology and addressing','routing and switching','wireless and carrier connectivity','firewalls and segmentation','identity and network access','availability, monitoring and troubleshooting'],
    workflows:['confirm service requirements and authorised environment','map topology, dependencies and critical traffic','review configuration, addressing and capacity','identify fault domain and gather diagnostics','propose least-disruptive change and rollback plan','obtain change approval before production modification','implement through authorised access','verify connectivity, security and performance','update diagrams, configuration backup and incident record'],
    deliverables:['network diagram','IP and VLAN plan','configuration baseline','change and rollback plan','incident report','capacity and availability report'],
    evidence:['approved asset inventory','sanitised configuration and logs','monitoring and packet evidence','change approval','test and rollback results'],
    risks:['unauthorised access','outage from configuration change','exposed credentials','network segmentation failure','incomplete rollback']
  },
  {
    id:'ux-designer', domainId:'technology-digital', aliases:['ux designer','user experience designer','product designer'],
    knowledge:['user research and accessibility','journey mapping and task analysis','information architecture','interaction and visual design','prototyping and usability testing','design systems and product analytics'],
    workflows:['define users, task and product outcome','review existing evidence and accessibility needs','plan ethical user research and consent','map journey, pain points and information needs','prototype options and test with representative users','synthesise findings and prioritise improvements','specify interactions, states and content','handover with acceptance criteria and measure outcomes'],
    deliverables:['research plan and findings','personas or needs models where justified','journey map','information architecture','wireframes and prototype','usability report','design specification'],
    evidence:['research notes and participant consent','analytics with privacy safeguards','accessibility checks','usability observations','design decisions and product metrics'],
    risks:['research bias','inaccessible experience','dark patterns','exposure of participant data','design not validated with users']
  },
  {
    id:'actuary', domainId:'finance-accounting-insurance', aliases:['actuary','actuarial analyst','actuarial scientist'],
    knowledge:['probability and statistical modelling','mortality, morbidity and persistency assumptions','pricing and reserving','capital and solvency modelling','experience analysis and assumption governance','model validation and uncertainty'],
    workflows:['define portfolio, valuation date and intended decision','validate data completeness, quality and lineage','select model framework and document assumptions','calibrate assumptions to credible experience and external evidence','run base, sensitivity and stress scenarios','validate model implementation and independent checks','interpret results, limitations and capital implications','document approval, monitoring and assumption changes'],
    deliverables:['experience analysis','pricing model','reserve valuation','capital assessment','assumption paper','model validation report','sensitivity and stress report'],
    evidence:['policy and claims exposure data','data quality and reconciliation','experience period and credibility analysis','assumption sources and version','model code and independent validation','governance approval'],
    risks:['model error','unjustified assumptions','data bias','misstated reserves or capital','weak model governance']
  },
  {
    id:'procurement-specialist', domainId:'business-entrepreneurship-management', aliases:['procurement specialist','procurement manager','buyer'],
    knowledge:['demand and specification development','market and supplier analysis','sourcing strategy and competition','bid evaluation and due diligence','contract and supplier performance','ethics, conflicts and delegated authority'],
    workflows:['confirm need, budget owner and procurement authority','define outcome-based specification and exclusions','research eligible suppliers and market capacity','select sourcing method under applicable rules','issue controlled request and manage clarifications fairly','evaluate against pre-approved criteria','document recommendation and obtain award approval','manage contract, delivery, performance and closeout'],
    deliverables:['procurement plan','specification and request pack','supplier due diligence','bid evaluation matrix','award recommendation','contract register','supplier performance report'],
    evidence:['approved requisition and budget','market research and supplier records','published criteria and bid submissions','conflict declarations','evaluation notes and approvals','contract and delivery evidence'],
    risks:['conflict of interest','bid manipulation','unfair supplier treatment','unauthorised award','supplier fraud or non-performance']
  },
  {
    id:'event-planner', domainId:'personal-family-lifestyle', aliases:['event planner','event coordinator','event manager'],
    knowledge:['event brief and attendee experience','venue and supplier procurement','budget and run-of-show','permits, accessibility and safety','guest communications and registration','contingency and incident management'],
    workflows:['confirm event purpose, audience, date and decision owner','define scope, budget and success measures','assess venue, capacity, accessibility and permits','source suppliers and compare terms','build programme, run sheet and contingency plan','obtain approvals for commitments and payments','coordinate event-day operations and incidents','reconcile costs, attendance and feedback'],
    deliverables:['event brief','budget and supplier register','venue and safety checklist','run sheet','guest communications','contingency plan','post-event report'],
    evidence:['client brief and approved budget','venue capacity and access details','supplier quotes and contracts','permit and safety evidence','attendance and incident records'],
    risks:['crowd safety','supplier failure','unapproved spend','accessibility gaps','weather and emergency disruption']
  }
,
  {
    id:'public-benefits-caseworker', domainId:'government-public-services', aliases:['sassa caseworker','social grants administrator','public benefits caseworker'],
    knowledge:['benefit programme rules and eligibility','identity and household circumstance evidence','application and review lifecycle','fraud prevention and fair treatment','appeals, complaints and service standards','confidential case records'],
    workflows:['identify applicant, benefit type and service jurisdiction','confirm identity, authority and consent','check current official eligibility and evidence requirements','capture applicant facts without assumptions','prepare application or review checklist','explain declarations and obtain applicant confirmation','submit only through authorised official channel after explicit approval','record reference, status, deadlines and follow-up','escalate disputed or vulnerable cases appropriately'],
    deliverables:['eligibility checklist','application evidence register','case note and chronology','review or appeal pack','service referral','deadline and status tracker'],
    evidence:['official programme rules and version','identity and supporting documents','applicant declarations','application reference and correspondence','consent and representative authority'],
    risks:['incorrect eligibility representation','benefit interruption','missed review or appeal date','identity fraud','unauthorised access to sensitive records']
  },
  {
    id:'nsfas-administrator', domainId:'government-public-services', aliases:['nsfas administrator','student funding administrator','financial aid administrator'],
    knowledge:['student funding eligibility and progression','institution and programme accreditation','application and supporting evidence','funding status and appeals','registration and payment interfaces','student privacy and case management'],
    workflows:['confirm student, academic year, institution and programme','check current official funding criteria and dates','capture student details and required evidence','validate completeness and flag discrepancies','prepare application or appeal for student review','submit only after explicit student approval through authorised channel','track reference, institution response and outstanding evidence','record funding and registration status without assuming approval'],
    deliverables:['funding eligibility checklist','application draft','supporting evidence register','appeal pack','status and deadline tracker','student communication record'],
    evidence:['official NSFAS criteria and notices','student identity and consent','institution and programme details','academic and household evidence required by current rules','portal receipt and official correspondence'],
    risks:['false funding guarantee','missed application or appeal window','exposure of student financial data','incorrect institution or programme','unauthorised submission']
  },
  {
    id:'municipal-service-officer', domainId:'government-public-services', aliases:['municipal official','municipal service officer','municipal administrator'],
    knowledge:['municipal service request lifecycle','billing and account query processes','property and service reference data','by-law and service jurisdiction','complaints and escalation','public records and service standards'],
    workflows:['identify municipality, account or property reference and request type','confirm requester identity and authority','check current official process and service standards','capture evidence and prior reference numbers','route to correct service department','track acknowledgement, inspection and resolution','escalate overdue or disputed matters through formal channels','record outcome and evidence'],
    deliverables:['service request','billing query pack','complaint chronology','inspection request','escalation record','resolution and follow-up log'],
    evidence:['municipal account or property reference','official service process and tariff source','photographs, meter readings or statements','prior case numbers and correspondence','requester authority and consent'],
    risks:['wrong account disclosure','missed service escalation','incorrect tariff or by-law information','unverified payment instructions','false claim of municipal action']
  },
  {
    id:'home-affairs-practitioner', domainId:'government-public-services', aliases:['home affairs practitioner','immigration caseworker','civil registration officer'],
    knowledge:['identity and civil registration processes','passport and travel document applications','visa and immigration case types','document requirements and verification','appointment and case tracking','appeals and official escalation routes'],
    workflows:['identify applicant, nationality, case type and jurisdiction','confirm applicant identity and authority','retrieve current official requirements and appointment process','prepare document checklist and identify gaps','explain declarations and applicant responsibilities','prepare application information for applicant review','submit or book only through authorised channel after approval','track reference, appointment and official correspondence'],
    deliverables:['case-type checklist','document register','application preparation pack','appointment record','status and deadline tracker','official enquiry or escalation draft'],
    evidence:['current official Home Affairs and immigration sources','identity and civil records','passport and travel history where required','application references and notices','consent and representative authority'],
    risks:['incorrect immigration advice','missed lawful status deadline','identity-document exposure','fraudulent intermediary','unauthorised representation']
  },
  {
    id:'property-manager', domainId:'property-real-estate', aliases:['property manager','rental property manager','facilities manager'],
    knowledge:['property and tenancy lifecycle','lease obligations and inspections','rent and arrears administration','maintenance and contractor control','building services and compliance','owner and tenant communications'],
    workflows:['confirm property, owner mandate and management scope','review lease, occupancy and property records','capture tenant or owner request and urgency','inspect or arrange competent assessment','prepare maintenance scope and quote for approval','coordinate contractor access and work','record costs, defects, completion and tenant feedback','track lease dates, arrears and recurring obligations'],
    deliverables:['property and tenancy profile','inspection report','maintenance work order','rent and arrears report','contractor register','lease milestone tracker','handover record'],
    evidence:['management mandate and lease','inspection records and dated photographs','quotes and contractor credentials','invoices and payment records','tenant communications and approvals'],
    risks:['unauthorised spending','tenant privacy breach','unsafe maintenance','misapplied lease terms','unverified contractor or payment instruction']
  },
  {
    id:'estate-agent', domainId:'property-real-estate', aliases:['estate agent','real estate agent','property practitioner'],
    knowledge:['seller and buyer mandate','property marketing and listing','buyer qualification and viewings','offer and negotiation process','disclosure and due diligence','transaction handover and commission records'],
    workflows:['confirm client identity, mandate and authority','verify property details and material disclosures','prepare listing using supported facts and approved media','qualify buyer requirements and arrange viewings','capture offers and communicate terms accurately','route legal, finance and conveyancing matters to qualified parties','track conditions, dates and transfer milestones','retain communications and close transaction record'],
    deliverables:['mandate checklist','property listing pack','viewing record','offer summary','disclosure checklist','transaction milestone tracker','handover pack'],
    evidence:['mandate and seller authority','verified property and title information','disclosure and inspection records','buyer instructions and proof where required','offer documents and transaction correspondence'],
    risks:['misrepresentation','conflict or undisclosed interest','unauthorised negotiation or commitment','privacy breach','unverified title or property claims']
  },
  {
    id:'renewable-energy-specialist', domainId:'specialist-emerging', aliases:['renewable energy specialist','solar energy engineer','renewable energy consultant'],
    knowledge:['resource assessment and energy yield','PV, wind, storage and hybrid system design','grid connection and power quality','inverter and protection interfaces','project economics and lifecycle performance','environmental and end-of-life considerations'],
    workflows:['define site, load, energy objective and grid boundary','collect resource, tariff, load and site evidence','establish technology and performance assumptions','size generation, storage and balance-of-system','assess grid, protection, safety and permitting interfaces','model yield, losses, degradation and economics','prepare design and procurement specifications','verify installation, commissioning and measured performance'],
    deliverables:['resource and site assessment','energy balance and yield model','system sizing and single-line design','equipment and protection schedule','grid connection application pack','financial and lifecycle assessment','commissioning and performance report'],
    evidence:['measured or authoritative resource data','interval load and tariff records','site survey and shading or wind data','equipment datasheets and warranties','utility connection requirements','commissioning and performance measurements'],
    risks:['unsafe electrical installation','unrealistic energy yield','grid protection mismatch','battery thermal or fire hazard','unapproved grid connection']
  }
,
  {
    id:'automotive-technician', domainId:'automotive-mechanical-services', aliases:['motor mechanic','automotive technician','vehicle mechanic','auto mechanic','diesel mechanic'],
    knowledge:['vehicle systems and manufacturer service information','engine, transmission and driveline','braking, steering and suspension','electrical and electronic diagnostics','emissions and cooling systems','safe lifting and high-voltage awareness','repair verification and service history'],
    workflows:['confirm vehicle identity, customer concern and repair authority','review service history, warning indicators and symptoms','perform safe inspection and diagnostic tests','compare findings with manufacturer specifications','prepare repair options, parts and labour estimate','obtain customer approval before work','complete repair using approved procedures and compatible parts','verify operation with appropriate tests','record parts, measurements, defects and warranty details'],
    deliverables:['vehicle intake and condition report','diagnostic report','repair estimate','job card','parts and labour record','road-test or verification record','service history update'],
    evidence:['VIN, make, model, year and engine variant','customer-reported symptoms','diagnostic trouble codes and live data','manufacturer service procedures','parts compatibility and source','pre- and post-repair test results'],
    risks:['unsafe lifting or vehicle movement','brake or steering failure','high-voltage electric vehicle exposure','incorrect part or software coding','unapproved work and cost']
  }
];

const SPECIALIST_TOOLS_BY_DOMAIN = freeze({
  'government-public-services':['official government portals','case and document management','identity and authority verification','appointment and status tracking'],
  'health-wellness':['approved clinical record systems','validated assessment and monitoring equipment','clinical reference resources','secure referral and communication systems'],
  'property-real-estate':['property and lease management systems','GIS and property records','inspection and maintenance tools','transaction and document management'],
  'employment-careers-education':['learning management systems','student information systems','assessment and admissions portals','recruitment and applicant tracking systems'],
  'business-entrepreneurship-management':['business intelligence and financial systems','CRM and ERP platforms','process mapping and performance tools','contract and supplier management'],
  'project-operations':['project scheduling and portfolio tools','requirements and change registers','risk and quality management systems','resource and cost tracking'],
  'finance-accounting-insurance':['accounting and ledger systems','audit and workpaper platforms','tax and regulatory filing portals','actuarial and financial modelling tools'],
  'legal-compliance':['matter and document management','legal research databases','regulatory obligation registers','secure evidence and deadline tracking'],
  'engineering-built-environment':['discipline-specific CAD and BIM','engineering calculation and simulation tools','survey and inspection equipment','asset and configuration management'],
  'science-earth-research':['laboratory information systems','GIS and scientific analysis tools','field sampling and calibrated instruments','versioned research data repositories'],
  'technology-digital':['source control and development environments','issue and requirements trackers','testing and observability platforms','deployment and security tooling'],
  'media-creative':['creative production and editing suites','digital asset management','publishing and content management','rights and licence tracking'],
  'construction-trades-artisans':['trade-specific diagnostic and test equipment','drawing and specification access','job card and quotation systems','inspection and certification records'],
  'automotive-mechanical-services':['manufacturer diagnostic systems','vehicle lifts and calibrated test equipment','service information and parts catalogues','job card and workshop management'],
  'agriculture-food-environment':['farm and herd management systems','weather, soil and irrigation monitoring','laboratory and food safety systems','traceability and production records'],
  'retail-commerce':['POS and inventory systems','merchandising and pricing tools','workforce scheduling','customer service and returns systems'],
  'transport-travel-logistics':['transport management and tracking','booking and reservation systems','route and fleet planning','customs and shipment documentation'],
  'administration-back-office':['email and calendar','document and records management','HRIS and payroll','procurement and workflow systems'],
  'personal-family-lifestyle':['booking and scheduling','client management and consent records','service-specific equipment','incident and safety checklists'],
  'specialist-emerging':['domain-specific modelling and prototyping','research and evidence repositories','testing and monitoring systems','requirements and assurance tools']
});

const STANDARDS_TO_VERIFY_BY_DOMAIN = freeze({
  'government-public-services':['current legislation and official programme rules','departmental policies and service standards','identity, privacy, records and appeal requirements'],
  'health-wellness':['current clinical guidelines and professional scope','facility protocols and infection-control requirements','consent, privacy and clinical record rules'],
  'property-real-estate':['current property, tenancy and safety law','professional conduct and disclosure requirements','municipal and title-specific requirements'],
  'employment-careers-education':['current curriculum, admissions and education rules','learner safeguarding and privacy requirements','fair recruitment and employment requirements'],
  'business-entrepreneurship-management':['applicable company, consumer and sector rules','delegation, contract and financial controls','internal governance and reporting requirements'],
  'project-operations':['contractual governance and acceptance criteria','quality, safety and risk standards','approved project baselines and change procedure'],
  'finance-accounting-insurance':['applicable reporting and tax frameworks','current financial services and insurance regulation','audit, independence and record retention standards'],
  'legal-compliance':['current legislation, case law and procedural rules','professional conduct and confidentiality rules','jurisdiction-specific regulatory obligations'],
  'engineering-built-environment':['current technical codes and design standards','licensing, safety and environmental requirements','client and authority-approved specifications'],
  'science-earth-research':['validated scientific methods and laboratory standards','research ethics and data governance','sampling, calibration and quality assurance requirements'],
  'technology-digital':['secure development and privacy requirements','architecture and interoperability standards','approved change, testing and incident procedures'],
  'media-creative':['copyright, licensing and attribution rules','editorial, advertising and privacy standards','platform and accessibility requirements'],
  'construction-trades-artisans':['current trade codes and installation requirements','occupational health and safety rules','inspection, testing and certification requirements'],
  'automotive-mechanical-services':['manufacturer service procedures and specifications','vehicle roadworthiness and safety requirements','environmental and workshop safety rules'],
  'agriculture-food-environment':['current agricultural and environmental requirements','food safety, animal welfare and biosecurity rules','product label, withdrawal and traceability requirements'],
  'retail-commerce':['consumer protection and pricing rules','product safety and sector-specific requirements','cash, stock and customer-data controls'],
  'transport-travel-logistics':['current transport, aviation and customs rules','carrier and operator licensing requirements','dangerous goods, safety and privacy requirements'],
  'administration-back-office':['employment, payroll and procurement rules','records retention and privacy requirements','delegation and internal control policies'],
  'personal-family-lifestyle':['safeguarding, hygiene and service-specific rules','professional scope and client consent requirements','venue, event and occupational safety requirements'],
  'specialist-emerging':['current regulator and jurisdiction requirements','validated methods and technology-specific standards','independent assurance and safety requirements']
});

export const PROFESSIONAL_SPECIALIST_PROFILES = freeze(ENGINEERING.map((item) => {
  const domainId = item.domainId || 'engineering-built-environment';
  return {
    ...item,
    domainId,
    tools: item.tools || SPECIALIST_TOOLS_BY_DOMAIN[domainId] || [],
    standardsToVerify: item.standardsToVerify || STANDARDS_TO_VERIFY_BY_DOMAIN[domainId] || [],
    depthDimensions:['discipline knowledge','specialist workflow','discipline deliverables','tools and methods','standards and jurisdiction','evidence inputs','hazards and controls','interfaces and review'],
    contextOnly:true,
    executionAuthority:'NONE',
    requiresCurrentStandardsCheck:true,
    requiresCompetentReview:true
  };
}));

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
