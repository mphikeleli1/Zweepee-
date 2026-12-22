/**
 * Universal professional workspace pack registry.
 *
 * A pack is a profession-aware work map, not a claim to replace current law,
 * standards, licensed judgement or verified source material. The registry is
 * extensible: unknown and hybrid professions enter structured discovery.
 * All packs are context-only and carry no execution authority.
 */
const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === 'object') return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, freeze(item)])
  ));
  return value;
};

const COMMON = {
  lifecycle: [
    'understand the request, intended outcome and who is affected',
    'confirm scope, constraints, responsibilities and success criteria',
    'gather and validate source information and existing records',
    'identify options, dependencies, risks and resource needs',
    'prepare the work product or service plan',
    'check quality, completeness and applicable requirements',
    'obtain required review, consent and approval',
    'deliver or hand over through an authorised route',
    'record outcomes, evidence, decisions and outstanding actions',
    'monitor, maintain and manage changes'
  ],
  controls: [
    'separate facts, assumptions, estimates and recommendations',
    'identify missing, stale, conflicting or unverified information',
    'show source and version for material requirements',
    'protect personal, client, employee and commercially sensitive information',
    'record decisions, owner, date, status and next action',
    'do not claim a tool, integration, qualification or authority that is not verified',
    'do not submit, publish, spend, sign, delete or change external records without the required explicit approval',
    'escalate work outside competence or requiring a licensed or accountable professional'
  ]
};

const PACKS = [
  {
    id:'government-public-services', practice:'Public administration and citizen services',
    specialisations:['citizen applications and casework','benefits and social support','tax administration','education funding and admissions','municipal services','identity and civil registration','company registration and licensing','public procurement','policy and programme administration'],
    knowledge:['eligibility and evidence assessment','application and case lifecycle','service standards and statutory deadlines','identity, consent and representation','public-sector records and audit trails','appeals, complaints and escalation','procurement and delegated authority'],
    workflows:['capture citizen request and identify the responsible institution','confirm applicant identity, authority and consent','map eligibility criteria and required evidence','check documents for completeness without altering originals','prepare application or case response','present declarations and material facts for applicant review','submit only through an authorised connected channel after explicit approval','track reference, deadline, status and follow-up','manage query, correction, appeal or escalation'],
    deliverables:['eligibility and evidence checklist','application draft','case chronology','supporting-document register','submission receipt and reference log','deadline and follow-up tracker','complaint or appeal pack'],
    tools:['official service portals','case-management and records systems','document capture and verification','deadline and correspondence tracking'],
    risks:['wrong-person disclosure','missed statutory deadline','false declaration','unauthorised representation','benefit or funding misinformation','unverified portal or intermediary'],
    evidence:['country, institution and service','applicant role and authority','official eligibility and deadline source','identity and supporting evidence','prior application references and correspondence']
  },
  {
    id:'health-wellness', practice:'Health and wellness practice',
    specialisations:['primary care','nursing and clinical care','pharmacy','dentistry','mental health','allied health','nutrition and dietetics','emergency and paramedic care','rehabilitation','wellness services'],
    knowledge:['patient or client intake and consent','clinical or service history','assessment and care planning','medication and treatment records','referral and continuity of care','infection prevention and patient safety','professional scope and clinical governance'],
    workflows:['capture the concern and urgency without diagnosing beyond role','confirm identity, consent and relevant history','collect observations and source records','route urgent warning signs to emergency or qualified care','prepare structured notes and questions for clinician review','coordinate referral, appointment and follow-up','record care plan only under authorised professional control','monitor outcomes and escalate deterioration'],
    deliverables:['intake summary','structured clinical note draft','medication reconciliation questions','care-plan draft','referral summary','appointment preparation','follow-up and outcome log'],
    tools:['practice management systems','electronic health records','clinical reference systems','appointment and referral systems','approved monitoring devices'],
    risks:['missed emergency','privacy breach','unsafe treatment instruction','medication error','unqualified diagnosis','inadequate consent'],
    evidence:['age and relevant context where necessary','symptoms and onset as reported','current medicines and allergies as reported','existing clinician instructions','jurisdiction and professional role','verified clinical records and source dates']
  },
  {
    id:'property-real-estate', practice:'Property and built-asset services',
    specialisations:['residential sales and leasing','commercial property','property management','valuation','facilities management','quantity surveying','development','accommodation operations'],
    knowledge:['property and asset records','mandates and client instructions','listing and occupancy lifecycle','leases and tenant obligations','condition and maintenance','valuation assumptions','cost and contractor control','handover and compliance evidence'],
    workflows:['identify property, asset, client and mandate','confirm authority to market, manage or instruct','gather title, lease, condition and service records','capture requirements, inspections and defects','prepare listing, report, lease or work order draft','coordinate viewings, contractors or service providers','track costs, approvals, milestones and obligations','complete handover and retain evidence'],
    deliverables:['property profile','listing pack','inspection and defect report','lease or mandate checklist','maintenance schedule','valuation input pack','contractor work order','handover record'],
    tools:['property and listing platforms','lease and tenant systems','GIS and mapping','inspection tools','maintenance and contractor systems','cost and valuation software'],
    risks:['misrepresentation','unauthorised commitment','trust-money handling','safety defect','privacy breach','unverified ownership or mandate'],
    evidence:['property identifier and location','owner or mandate evidence','lease and occupancy details','inspection date and source','condition photographs and reports','applicable local rules and approvals']
  },
  {
    id:'employment-careers-education', practice:'Employment, careers and education',
    specialisations:['recruitment and selection','career development','school teaching','higher education','school administration and admissions','tutoring','vocational training','education research'],
    knowledge:['learner, candidate and employer requirements','curriculum and learning outcomes','assessment and evidence','admissions and eligibility','recruitment lifecycle','safeguarding and accessibility','records and progress reporting'],
    workflows:['understand the person, role or learner objective','confirm institution, programme, role and eligibility','collect accurate history and supporting records','map requirements to evidence and identify gaps','prepare CV, application, lesson or learning plan','review for accuracy, fairness and accessibility','obtain applicant or responsible educator approval','submit or share only through an authorised channel','track feedback, progress and next steps'],
    deliverables:['CV and application draft','candidate profile','role-to-evidence matrix','lesson and learning plan','assessment rubric','admissions evidence checklist','learner progress report'],
    tools:['applicant tracking systems','learning management systems','school administration systems','assessment tools','document and portfolio systems'],
    risks:['fabricated qualifications or experience','unfair or discriminatory screening','child safeguarding failure','learner-data exposure','missed application deadline'],
    evidence:['target role, course or institution','official entry or role criteria','actual qualifications and experience','learner age and safeguarding context where relevant','application deadlines and source links']
  },
  {
    id:'business-entrepreneurship-management', practice:'Business leadership and management',
    specialisations:['business ownership','strategy and growth','operations management','business analysis','customer success','corporate management','small business administration','business development'],
    knowledge:['business model and value proposition','customer and market evidence','operating model and processes','financial and commercial performance','governance and decision rights','people and supplier management','strategy execution and measurement'],
    workflows:['clarify business objective and decision owner','map current position, customers and constraints','gather financial, operational and market evidence','identify options, assumptions and trade-offs','build plan, forecast and measurable outcomes','assign owners, resources and milestones','review performance and exceptions','record decisions and controlled changes'],
    deliverables:['business plan','strategy and operating plan','market and customer analysis','management report','KPI dashboard specification','decision paper','process map','risk and action register'],
    tools:['accounting and ERP systems','CRM','project and workflow tools','BI and reporting','forecasting and planning software'],
    risks:['unsupported financial assumptions','conflicts of interest','privacy and employment exposure','unapproved commitments','misleading performance reporting'],
    evidence:['business type and jurisdiction','customer and revenue model','current performance baseline','costs, capacity and constraints','decision authority and risk appetite']
  },
  {
    id:'project-operations', practice:'Project, programme and operational delivery',
    specialisations:['project management','programme management','portfolio management','product management','PMO','quality management','risk management','service operations'],
    knowledge:['scope and requirements','schedule and critical dependencies','cost, resources and capacity','risk, issue and change control','quality and acceptance criteria','governance and stage gates','benefits and operational transition'],
    workflows:['define outcome, sponsor and governance','capture scope, exclusions and acceptance criteria','decompose work and dependencies','estimate time, cost and resources','establish baseline and risk controls','coordinate delivery and manage blockers','assess change impact before approval','verify acceptance and transition to operations','report status, decisions and lessons'],
    deliverables:['project charter','scope and requirements register','work breakdown and schedule','budget and resource plan','RAID register','change request','status and steering report','acceptance and handover pack'],
    tools:['project scheduling','portfolio and work management','risk and issue registers','document control','BI and time tracking'],
    risks:['scope drift','unowned dependencies','unsafe compression of schedule','unapproved baseline changes','false status reporting'],
    evidence:['sponsor and decision rights','approved scope and baseline','milestones and dependencies','resource availability','acceptance criteria and reporting cadence']
  },
  {
    id:'finance-accounting-insurance', practice:'Finance, accounting and insurance',
    specialisations:['financial accounting','management accounting','audit','tax','financial analysis','financial planning','actuarial work','brokerage','underwriting','claims','bookkeeping'],
    knowledge:['source transaction evidence','accounting policies and controls','reconciliation and close','tax and regulatory obligations','financial modelling and assumptions','risk assessment and coverage','audit trail and professional independence'],
    workflows:['identify entity, period, product and engagement role','collect source records and verify completeness','reconcile data and flag exceptions','apply confirmed policy and jurisdiction requirements','prepare calculation, analysis or draft report','document assumptions and supporting evidence','independent review and approval','file or communicate only with explicit authority','track queries, deadlines and corrections'],
    deliverables:['reconciliation','management accounts','financial model','audit evidence schedule','tax workpaper draft','insurance submission or claim pack','risk and exception report'],
    tools:['accounting and ERP software','spreadsheets and modelling','audit platforms','tax systems','policy and claims systems'],
    risks:['misstatement','fraud and conflicts','unauthorised financial advice','confidentiality breach','incorrect filing','unsupported assumptions'],
    evidence:['entity and reporting period','source statements and transaction records','accounting basis and policy','jurisdiction and current official requirements','engagement scope and reviewer']
  },
  {
    id:'legal-compliance', practice:'Legal, governance and compliance',
    specialisations:['legal practice','litigation support','conveyancing','labour relations','mediation','company secretarial','regulatory compliance','privacy and governance','paralegal services'],
    knowledge:['matter intake and conflict checks','jurisdiction and applicable law','facts, evidence and chronology','rights, duties and procedural steps','contracts and legal instruments','governance obligations','privilege, confidentiality and record retention'],
    workflows:['identify matter, parties and jurisdiction','confirm client identity, authority and conflicts process','capture facts separately from allegations and opinion','organise evidence and chronology','identify procedural dates from verified sources','prepare research brief or document draft for qualified review','obtain client instructions and professional approval','file or serve only with explicit authority and permitted channel','track deadlines, outcomes and obligations'],
    deliverables:['matter summary','chronology','evidence index','research memorandum','contract or letter draft','compliance register','board or governance pack','deadline tracker'],
    tools:['matter management','legal research','document automation','e-discovery and evidence management','compliance registers'],
    risks:['incorrect jurisdiction or deadline','unauthorised legal practice','privilege waiver','confidentiality breach','unverified legal authority','missed filing'],
    evidence:['jurisdiction and forum','parties and their roles','relevant dates and source documents','instructions and authority','current primary legal sources','qualified reviewer']
  },
  {
    id:'engineering-built-environment', practice:'Engineering and built-environment practice',
    specialisations:['civil engineering','electrical engineering','mechanical engineering','chemical engineering','structural engineering','mining engineering','industrial engineering','geotechnical engineering','environmental engineering','architecture','quantity surveying','building services'],
    knowledge:['design basis and requirements','analysis, modelling and calculations','materials, equipment and specifications','interfaces and constructability','health, safety and environmental risk','verification, commissioning and asset lifecycle','professional review and design control'],
    workflows:['define design problem, asset and design life','confirm site data, loads, constraints and criteria','develop options and design basis','perform discipline-specific analysis and calculations','coordinate interfaces and independent checks','prepare drawings, specifications and schedules','review hazards, constructability and compliance','support procurement, construction and commissioning','manage technical queries, changes and as-built records'],
    deliverables:['design basis','calculations and technical reports','drawings and models','specifications and schedules','risk and design review registers','inspection and test plans','commissioning and handover records'],
    tools:['discipline CAD and BIM','engineering analysis and simulation','calculation tools','asset and document management','survey and inspection equipment'],
    risks:['structural or process failure','electrical and mechanical hazards','unsafe assumptions or incomplete site data','uncontrolled design changes','work outside competence'],
    evidence:['discipline and exact specialisation','site and asset conditions','design criteria and loads','client and authority requirements','current standards and jurisdiction','independent checker and sign-off route']
  },
  {
    id:'science-earth-research', practice:'Scientific, laboratory and research practice',
    specialisations:['geology and geophysics','hydrology and meteorology','environmental science','chemistry and physics','biology and life sciences','laboratory science','clinical or field research','data science and research methods'],
    knowledge:['research question and hypothesis','study design and sampling','measurement and calibration','data quality and uncertainty','analysis and reproducibility','ethics and approvals','publication and research data management'],
    workflows:['define question, scope and intended use','review prior evidence and research protocol','confirm approvals, sampling and safety requirements','collect data with provenance and quality controls','clean and analyse reproducibly','evaluate uncertainty, bias and limitations','peer review and validate interpretation','prepare report or publication draft','archive data, methods and reproducibility records'],
    deliverables:['research protocol','sampling plan','laboratory record','data dictionary','analysis notebook or model','technical report','methods and limitations statement','publication draft'],
    tools:['laboratory information systems','scientific instruments','GIS and remote sensing','statistical and scientific computing','research repositories'],
    risks:['contamination or unsafe handling','invalid sampling','data fabrication or selective reporting','privacy and research ethics breach','unreproducible analysis'],
    evidence:['research question and protocol','sample origin and chain of custody','instrument calibration and method','data provenance and version','ethics and safety approvals','uncertainty and limitations']
  },
  {
    id:'technology-digital', practice:'Technology and digital systems',
    specialisations:['software engineering','systems architecture','IT operations','cybersecurity','data engineering','AI and machine learning','network engineering','UX and product design','technical writing'],
    knowledge:['user and system requirements','architecture and interfaces','software lifecycle and testing','data models and governance','security and privacy threat models','deployment and observability','incident response and service reliability'],
    workflows:['understand user need and system boundary','capture requirements and acceptance tests','inspect existing architecture and dependencies','design solution and threat controls','implement in reviewed increments','test functionality, security and failure modes','obtain code and release approval','deploy through authorised pipeline','monitor, respond and document changes'],
    deliverables:['requirements and design record','architecture decision record','source code and review','test plan and results','threat model','runbook','release notes','incident report'],
    tools:['source control and code review','CI/CD','issue and project tracking','cloud and infrastructure tooling','security scanners','monitoring and analytics'],
    risks:['data exposure','credential compromise','unsafe deployment','unreviewed AI output','supply-chain vulnerability','loss of service or records'],
    evidence:['system and environment','repo and version','dependencies and access boundaries','data classification','threat model and acceptance criteria','deployment and rollback authority']
  },
  {
    id:'media-creative', practice:'Media, communications and creative production',
    specialisations:['journalism','writing and editing','graphic and product design','photography','video and film','animation','music and audio production','marketing and communications'],
    knowledge:['brief and audience','research and fact checking','concept and creative direction','production planning and asset management','rights, licences and releases','editorial review and accessibility','publishing and performance measurement'],
    workflows:['clarify brief, audience, message and channel','research claims and verify source material','develop concept and production plan','confirm rights, releases and asset permissions','create draft and manage versions','review accuracy, quality and accessibility','obtain client/editor approval','publish through authorised account','archive masters, licences and performance'],
    deliverables:['creative brief','research and source sheet','script or storyboard','design and media assets','edit and approval log','release and licence register','publishing plan','campaign report'],
    tools:['creative suites','content management','digital asset management','editing and production tools','analytics and publishing platforms'],
    risks:['copyright infringement','defamation or misinformation','unlicensed likeness or music','privacy breach','brand or client misrepresentation'],
    evidence:['brief and intended audience','source material and fact checks','ownership and licence terms','release and consent records','brand and editorial rules','publication authority']
  },
  {
    id:'construction-trades-artisans', practice:'Construction trades and artisan services',
    specialisations:['building','electrical installation','plumbing','welding and fabrication','carpentry','painting and finishing','roofing','HVAC and refrigeration','inspection and site supervision'],
    knowledge:['job scope and site assessment','materials and workmanship','measurements and installation methods','permits and inspection points','occupational safety','quality and defect control','handover and maintenance'],
    workflows:['capture job and site location','confirm customer authority and scope','inspect site and record measurements and hazards','identify materials, labour and dependencies','prepare quote or work plan for approval','schedule competent workers and permits','perform work under applicable safe methods','inspect and record tests and defects','obtain customer acceptance and hand over'],
    deliverables:['site assessment','quote and bill of quantities','method statement','job card','inspection and test record','variation request','completion certificate where authorised','maintenance advice and handover'],
    tools:['trade-specific tools and test instruments','job scheduling','quoting and inventory','safety and permit records','inspection photography'],
    risks:['electricity, heights, confined spaces and hazardous substances','unqualified work','hidden defects','unsafe temporary works','unapproved variations'],
    evidence:['site access and customer authority','measurements and photographs','existing services and condition','materials and product specifications','competence and permits','inspection criteria and sign-off']
  },
  {
    id:'automotive-mechanical-services', practice:'Automotive and mechanical maintenance',
    specialisations:['vehicle mechanics','auto electrical','diagnostics','panel beating','fitment and turning','millwrighting','diesel systems','fleet maintenance'],
    knowledge:['vehicle and asset identification','symptom and fault diagnosis','service schedules','parts and compatibility','repair methods and safety','testing and roadworthiness','maintenance history and warranty'],
    workflows:['identify vehicle, machine or fleet asset','capture customer complaint and operating symptoms','inspect and record condition and diagnostic codes','confirm likely causes and tests before repair scope','prepare estimate and obtain approval','source compatible parts and schedule work','perform repair through competent technician','test and verify repair','record parts, labour, results and warranty'],
    deliverables:['inspection report','diagnostic report','repair estimate','job card','parts register','test and roadworthiness checklist','service history','fleet maintenance plan'],
    tools:['diagnostic scanners','workshop management','parts catalogues','service information','test equipment and fleet systems'],
    risks:['unsafe repair or road test','wrong part compatibility','high-energy systems','vehicle data privacy','unapproved work or cost'],
    evidence:['VIN or asset identifier','make, model, year and configuration','symptoms and fault codes','service and repair history','parts and test specifications','customer approval']
  },
  {
    id:'agriculture-food-environment', practice:'Agriculture, food and environmental production',
    specialisations:['crop and livestock farming','agronomy','veterinary practice','animal health','horticulture','forestry','food technology','agricultural economics','irrigation and water management'],
    knowledge:['land, climate and production context','soil, water and biological systems','crop or livestock lifecycle','inputs and supply chain','food safety and traceability','environmental stewardship','yield, cost and market analysis'],
    workflows:['identify farm, production unit and objective','capture season, location and operating conditions','review soil, water, animal or crop records','plan inputs, labour and production activities','check safety, environmental and food requirements','monitor growth, health, quality and resource use','record treatments, interventions and traceability','harvest, process or dispatch with quality checks','review yield, costs and lessons'],
    deliverables:['farm or production plan','field and herd records','input and treatment register','irrigation plan','food safety checklist','traceability record','yield and cost report','environmental monitoring log'],
    tools:['farm management systems','GIS and weather data','soil and water testing','livestock and crop monitoring','traceability and inventory systems'],
    risks:['unsafe chemical or veterinary use','animal welfare','food contamination','water and soil degradation','weather and biosecurity exposure'],
    evidence:['location and production system','crop, cultivar, breed or product','soil and water results','season and weather source','approved input labels and professional advice','market and regulatory requirements']
  },
  {
    id:'retail-commerce', practice:'Retail and commercial operations',
    specialisations:['store management','buying and merchandising','sales','inventory and replenishment','e-commerce','customer service','commercial planning'],
    knowledge:['customer demand and service','catalogue and product data','pricing and promotions','stock and replenishment','supplier and purchasing terms','returns and complaints','sales and margin performance'],
    workflows:['identify customer or trading objective','verify product, branch and current availability','confirm price, terms and stock source','prepare basket, order or replenishment request','obtain required customer or manager approval','coordinate fulfilment, collection or delivery','manage substitutions and exceptions with consent','reconcile fulfilment and customer feedback'],
    deliverables:['product and branch record','basket or purchase order','replenishment plan','promotion brief','returns case','sales and margin report','customer resolution log'],
    tools:['POS and inventory','catalogue and e-commerce','supplier portals','CRM','fulfilment and delivery systems'],
    risks:['incorrect price or availability','unauthorised substitution','consumer-rights breach','stock loss','payment or personal-data exposure'],
    evidence:['merchant and branch','SKU or product specification','live price and availability source','customer preferences and consent','purchase and fulfilment terms']
  },
  {
    id:'transport-travel-logistics', practice:'Transport, travel and logistics',
    specialisations:['supply chain','freight forwarding','warehousing','dispatch','transport planning','commercial aviation','drone operations','driving and fleet','travel consulting'],
    knowledge:['consignment and passenger requirements','route and capacity planning','asset and operator readiness','safety and regulatory controls','customs and documentation','tracking and chain of custody','service exceptions and claims'],
    workflows:['identify passenger, cargo or service request','confirm origin, destination, dates and constraints','validate operator, asset and regulatory requirements','plan route, capacity, timing and cost','prepare booking or dispatch for approval','issue instructions only to authorised provider','track movement and communicate exceptions','reconcile delivery or journey evidence','close claims and performance records'],
    deliverables:['route and load plan','booking or dispatch record','travel itinerary','shipping document checklist','proof of delivery','incident report','fleet or service performance report'],
    tools:['transport management','fleet telematics','booking systems','warehouse systems','route planning','customs and tracking platforms'],
    risks:['unsafe operation','unlicensed operator','cargo loss','border or documentation failure','privacy and passenger safety'],
    evidence:['origin, destination and service date','cargo or passenger details necessary for service','operator and vehicle credentials','route restrictions and permits','booking terms and tracking source']
  },
  {
    id:'administration-back-office', practice:'Administration and business support',
    specialisations:['executive assistance','office management','HR administration','payroll administration','procurement administration','records management','virtual assistance'],
    knowledge:['request and correspondence management','calendar and meeting coordination','records classification and retention','HR and payroll data handling','procurement workflow','delegation and approval limits','service-level tracking'],
    workflows:['capture request, owner and due date','confirm identity, authority and confidentiality','gather source documents and existing records','prepare draft, schedule or transaction pack','route to authorised reviewer','execute only within delegated permission','record outcome and follow-up','retain or dispose records under approved policy'],
    deliverables:['meeting pack and minutes','calendar plan','correspondence draft','HR or payroll checklist','procurement request','records index','action and deadline tracker'],
    tools:['email and calendar','document management','HRIS and payroll','procurement systems','workflow and task tools'],
    risks:['misdirected confidential information','unauthorised commitment','payroll error','records retention failure','missed deadline'],
    evidence:['requester and delegation','source record and version','due date and service level','confidentiality classification','review and approval path']
  },
  {
    id:'personal-family-lifestyle', practice:'Personal, family and lifestyle services',
    specialisations:['care work','childcare','personal training','beauty and personal care','event planning','household services','personal organisation'],
    knowledge:['client goals and preferences','intake and consent','service scope and boundaries','scheduling and resources','safeguarding and hygiene','service quality and feedback','privacy and continuity'],
    workflows:['understand desired outcome and client preferences','confirm service scope, consent and relevant constraints','assess environment and safety requirements','prepare schedule, resources and price for approval','deliver within competence and agreed scope','record attendance, service and incidents','collect feedback and arrange follow-up'],
    deliverables:['client service profile','care or session plan','event plan and run sheet','booking and resource schedule','service record','incident and follow-up log'],
    tools:['booking and scheduling','client management','checklists and planning','approved service equipment'],
    risks:['safeguarding failure','unsafe practice','privacy breach','scope overreach','unapproved costs or substitutions'],
    evidence:['client instructions and consent','service location and date','relevant accessibility or safety needs','provider competence and limits','agreed scope, price and cancellation terms']
  },
  {
    id:'specialist-emerging', practice:'Specialist, hybrid and emerging professional work',
    specialisations:['renewable energy','robotics','space systems','circular economy','blockchain systems','cross-disciplinary consulting','new and hybrid professions'],
    knowledge:['problem and system boundary','discipline interfaces','emerging evidence and maturity','standards and regulatory uncertainty','technology and operational dependencies','assurance and lifecycle impact','responsible innovation'],
    workflows:['describe the work in the practitioner’s own words','identify contributing disciplines and exact specialisation','map system, users, assets and intended outcome','discover authoritative methods, standards and evidence','identify gaps, assumptions and specialist reviewers','build a staged workflow and acceptance criteria','validate interfaces, safety and lifecycle impacts','record decisions, evidence and unresolved uncertainty'],
    deliverables:['practice definition','system and interface map','evidence review','requirements and assurance plan','prototype or project record','risk and dependency register','validation and handover report'],
    tools:['discipline-specific modelling and design tools','research and evidence repositories','project and requirements management','testing and monitoring systems'],
    risks:['immature or unvalidated methods','regulatory ambiguity','cross-discipline interface failure','overstated capability','uncontrolled experimentation'],
    evidence:['practitioner description and role','system boundary and intended use','technology maturity and test evidence','jurisdiction and regulator','independent domain experts and acceptance criteria']
  }
];

export const PROFESSIONAL_WORKSPACE_PACKS = freeze(PACKS.map((pack) => ({
  ...pack,
  lifecycle: COMMON.lifecycle,
  controls: COMMON.controls,
  contextOnly: true,
  executionAuthority: 'NONE',
  scopeChangePolicy: 'PROPOSE_AND_CONFIRM',
  review: 'REQUIRED_WHERE_LAW_OR_PROFESSIONAL_RULES_REQUIRE'
})));

const normalize = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function resolveProfessionalWorkspacePack({ domainId, profession, specialisation = null } = {}) {
  const query = normalize([profession, specialisation].filter(Boolean).join(' '));
  const pack = domainId
    ? PROFESSIONAL_WORKSPACE_PACKS.find((item) => item.id === domainId)
    : PROFESSIONAL_WORKSPACE_PACKS.find((item) =>
        item.specialisations.some((name) => query.includes(normalize(name)) || normalize(name).includes(normalize(profession))) ||
        normalize(item.practice) === normalize(profession)
      );
  if (!pack) {
    return {
      ok: true,
      pack: null,
      status: 'OPEN_SPECIALIST_DISCOVERY_REQUIRED',
      clarificationQuestions: [
        'In your own words, what work do you do and what does a good result look like?',
        'Which specialisation, industry or type of project is involved?',
        'What steps do you normally follow, and what must you produce?',
        'Which tools, equipment, systems or records do you use?',
        'Which country, regulator, standards or professional rules apply?',
        'Who reviews, approves or signs off the work?'
      ],
      executionAuthority: 'NONE'
    };
  }
  const requested = specialisation ? String(specialisation).trim() : null;
  const specialisationKnown = !requested || pack.specialisations.some((item) => normalize(item) === normalize(requested));
  return {
    ok: true,
    pack,
    status: specialisationKnown ? 'DOMAIN_WORKSPACE_PACK_AVAILABLE' : 'SPECIALIST_DEPTH_CONFIRMATION_REQUIRED',
    requestedSpecialisation: requested,
    specialisationKnown,
    clarificationRequired: !specialisationKnown,
    executionAuthority: 'NONE'
  };
}
