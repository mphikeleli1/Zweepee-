/**
 * Industrial Psychology professional work system.
 *
 * This is a specialist practice model for real industrial-psychology work,
 * not a generic HR or practice-administration assistant. It shapes discovery,
 * workflows, evidence and deliverables. It does not diagnose, administer or
 * interpret restricted assessments, issue professional opinions, or sign off
 * work on behalf of a registered professional.
 */
const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === 'object') return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, freeze(item)])
  ));
  return value;
};

const PRACTICE_AREAS = [
  {
    id: 'psychometric-assessment',
    name: 'Psychometric assessment and testing',
    knowledge: ['construct and competency definition','assessment purpose and suitability','test selection and technical quality','standardised administration conditions','scoring, norms, validity and reliability','multi-method interpretation and limitations','feedback and responsible use of results'],
    workflow: ['clarify the referral question and decision to be supported','confirm population, language, accessibility and context','verify practitioner competence, assessment rights and test-use permissions','select suitable validated methods and document rationale','obtain informed consent and explain confidentiality and result use','plan standardised administration and accommodations','record administration conditions and deviations','score and interpret only through authorised competent practice','integrate evidence across methods and consider alternative explanations','prepare findings, limitations and recommendations for professional review','provide appropriate feedback and securely retain or dispose of records'],
    deliverables: ['referral and assessment brief','assessment plan and method rationale','consent and information-use record','administration record','scoring and evidence worksheet','integrated assessment report','feedback summary','secure records and retention schedule'],
    evidence: ['referral question and decision context','role or developmental requirements','participant context and consent','test technical manuals and current norms','administration conditions and deviations','scoring outputs and corroborating evidence'],
    risks: ['use outside competence or permitted test-user level','invalid comparison or outdated norms','language, disability or cultural bias','unconsented disclosure or secondary use','overclaiming what a test score means']
  },
  {
    id: 'personnel-selection',
    name: 'Personnel selection and placement',
    knowledge: ['job analysis and role requirements','competency and criterion modelling','structured interviews','work samples and simulations','assessment-centre design','fairness, adverse impact and accessibility','evidence integration and decision documentation'],
    workflow: ['confirm vacancy, role purpose and decision authority','analyse job tasks and essential requirements','agree competency model and evidence criteria','design a proportionate multi-method selection process','check methods for relevance, fairness and accessibility','prepare structured interview and scoring guides','coordinate candidate communications and consent','evaluate evidence consistently against agreed criteria','document strengths, gaps, uncertainty and panel input','prepare selection recommendation for accountable human decision','record outcome and review process quality'],
    deliverables: ['job analysis','competency framework','selection strategy','interview guide','work-sample brief','assessment matrix','candidate evaluation report','selection recommendation','process fairness review'],
    evidence: ['approved job description and actual job data','essential and trainable requirements','validated assessment evidence','structured interview notes','work-sample outputs','decision criteria and panel records'],
    risks: ['discriminatory criteria','automated or unvalidated exclusion','irrelevant personal data','inconsistent candidate treatment','presenting a recommendation as the employer decision']
  },
  {
    id: 'organisational-development',
    name: 'Organisational development and effectiveness',
    knowledge: ['organisational diagnosis','systems and stakeholder analysis','culture and climate','organisation design and operating models','change readiness and adoption','intervention design and evaluation','workforce and organisational metrics'],
    workflow: ['clarify sponsor, organisational question and intended outcomes','map stakeholders, affected groups and governance','agree diagnostic scope, confidentiality and data access','select suitable qualitative and quantitative methods','collect and triangulate organisational evidence','analyse patterns, system causes and competing explanations','validate findings with appropriate stakeholders','co-design intervention options and assess impacts','prepare implementation roadmap, ownership and measures','support authorised change and monitor outcomes'],
    deliverables: ['diagnostic proposal','stakeholder map','culture or climate findings','organisation-design options','change impact assessment','intervention plan','implementation roadmap','outcome evaluation'],
    evidence: ['strategy and operating model','structure and role information','aggregated workforce data','interviews, focus groups and surveys','process and performance indicators','change history and stakeholder feedback'],
    risks: ['confidentiality breaches in small groups','misrepresenting employee voice','attributing systemic issues to individuals','unmanaged change impacts','unsupported causal claims']
  },
  {
    id: 'career-development',
    name: 'Career development and vocational guidance',
    knowledge: ['career development theories and frameworks','interest, ability and values evidence','career decision-making','skills and competency mapping','career transition and employability','development planning and referral boundaries'],
    workflow: ['clarify the person’s career question and desired outcome','agree scope, consent and confidentiality','understand education, work history and context','select appropriate reflective and assessment methods','explore interests, strengths, values and constraints','integrate evidence without treating any score as destiny','identify realistic pathways and information gaps','co-create options and a development plan','agree actions, referrals and follow-up'],
    deliverables: ['career intake summary','career exploration report','skills and experience map','career options comparison','development action plan','referral and follow-up record'],
    evidence: ['person-provided education and work history','interests, values and stated preferences','verified qualification and labour-market information','assessment evidence where appropriately used','accessibility, financial and geographic constraints'],
    risks: ['deterministic career labelling','unverified labour-market claims','unnecessary sensitive data collection','confusing guidance with guaranteed outcomes']
  },
  {
    id: 'learning-development',
    name: 'Learning, training and development',
    knowledge: ['training needs analysis','competency and skills frameworks','adult learning principles','instructional and intervention design','transfer of learning','evaluation and return-on-expectation'],
    workflow: ['clarify performance or capability problem','distinguish skill gaps from process, resource or management causes','map required competencies and current evidence','identify learner groups and accessibility needs','design learning objectives and intervention options','develop programme, materials and assessment approach','plan delivery resources and stakeholder responsibilities','evaluate learning, transfer and operational outcomes','recommend improvements and maintain records'],
    deliverables: ['training needs analysis','competency gap matrix','learning objectives','programme design','facilitator and learner materials','assessment rubric','evaluation report','development roadmap'],
    evidence: ['role and competency requirements','performance and quality data','learner and manager input','existing training records','assessment results and post-training measures'],
    risks: ['training used to mask systemic problems','inaccessible design','unreliable evaluation','unjustified claims of impact']
  },
  {
    id: 'employee-wellbeing',
    name: 'Employee wellbeing and work-related support',
    knowledge: ['workplace wellbeing models','psychosocial risk factors','work design and demands','support and referral pathways','programme design and evaluation','privacy and boundaries between organisational and individual data'],
    workflow: ['clarify whether the request concerns an individual, team or system','identify urgency and route immediate risk to appropriate services','confirm role, consent, confidentiality and limits','understand work context and relevant psychosocial factors','select proportionate assessment or consultation methods','identify organisational and individual-level options','refer clinical or specialised needs to appropriately qualified services','prepare a support or prevention plan','evaluate outcomes using privacy-protective measures'],
    deliverables: ['wellbeing needs assessment','psychosocial risk summary','programme proposal','referral plan','aggregated evaluation report','workplace prevention recommendations'],
    evidence: ['consented information','work design and workload indicators','aggregated absence and turnover trends','employee feedback','existing support and referral pathways'],
    risks: ['treating clinical conditions outside scope','exposing identifiable employee health information','retaliation or coercion','confusing organisational reporting with therapy records']
  },
  {
    id: 'performance-and-talent',
    name: 'Performance, talent and succession',
    knowledge: ['performance architecture','role and competency expectations','goal setting and feedback','potential and talent review','succession risk and development','calibration and fairness'],
    workflow: ['clarify organisational purpose and decision rights','review role expectations and performance criteria','check measures are relevant and communicated','collect evidence from agreed sources','separate observed performance from potential judgements','facilitate structured review and calibration','identify development and support actions','prepare decision records for accountable managers','monitor fairness, progress and outcomes'],
    deliverables: ['performance framework','competency rubric','talent review pack','development plan','succession risk map','calibration record','evaluation dashboard specification'],
    evidence: ['role expectations and goals','work outputs and relevant measures','structured feedback','development history','documented calibration decisions'],
    risks: ['bias and inconsistent standards','opaque high-stakes decisions','confusing potential with performance','unjustified adverse employment action']
  },
  {
    id: 'employee-relations-and-conflict',
    name: 'Workplace relations, conflict and investigation support',
    knowledge: ['workplace conflict dynamics','facilitation and mediation principles','procedural fairness','investigation planning and evidence handling','role boundaries and referral','restorative and preventive interventions'],
    workflow: ['clarify the request and whether a formal process already exists','identify immediate safety, retaliation or statutory concerns for referral','confirm mandate, neutrality and conflicts','agree process, confidentiality limits and participant rights','define issues and evidence to be considered','plan impartial interviews and document handling','distinguish allegation, observation and corroborated fact','facilitate or prepare findings within authorised scope','refer formal legal or disciplinary decisions to accountable professionals','record outcome, actions and follow-up'],
    deliverables: ['conflict intake summary','process and mandate note','investigation plan','evidence chronology','facilitation record','findings report for review','workplace intervention plan'],
    evidence: ['terms of reference','participant accounts','contemporaneous records','relevant workplace policies','corroboration and conflicting evidence','procedural and referral requirements'],
    risks: ['lack of neutrality','retaliation or coercion','breach of confidentiality','prejudging disputed facts','substituting for legal or disciplinary authority']
  },
  {
    id: 'research-and-workforce-analytics',
    name: 'Research, measurement and workforce analytics',
    knowledge: ['research questions and design','sampling and measurement','survey and instrument quality','quantitative and qualitative analysis','data governance and privacy','interpretation, limitations and reproducibility'],
    workflow: ['define research question and intended use','establish ethics, consent and data-governance requirements','specify population, sampling and measures','review instrument quality and data provenance','prepare data dictionary and analysis plan','collect or import authorised data','check quality, missingness and bias','analyse and test alternative explanations','interpret results with uncertainty and limitations','prepare reproducible report and controlled dataset handover'],
    deliverables: ['research protocol','ethics and consent pack','survey or interview instrument','data dictionary','analysis plan','reproducible analysis output','research report','workforce dashboard specification'],
    evidence: ['research question and population','sampling frame and response profile','instrument documentation','data provenance and permissions','analysis code and assumptions','limitations and quality checks'],
    risks: ['re-identification','invalid inference','unrepresentative samples','p-hacking or selective reporting','secondary use beyond consent']
  },
  {
    id: 'practice-management-and-governance',
    name: 'Independent practice and professional governance',
    knowledge: ['engagement and referral management','scope and fee administration','informed consent and confidentiality','professional records and retention','supervision and competence','quality assurance and complaints','referral networks and practice operations'],
    workflow: ['capture enquiry and identify service requested','check competence, conflicts and capacity before accepting','define engagement scope, roles, deliverables and fees','provide service information and obtain informed consent','open a secure matter record with minimum necessary data','schedule appointments and manage authorised correspondence','track work, deadlines, invoices and outstanding actions','arrange supervision or competent review where required','close engagement, provide agreed outputs and retain records securely','manage complaints, referrals, continuity and retention obligations'],
    deliverables: ['enquiry and referral record','engagement proposal','scope and fee schedule','consent record','case or client file index','appointment and task register','invoice draft and payment status','supervision and QA log','closure and retention record'],
    evidence: ['practitioner registration and competence status as verified by the user or authoritative source','client identity and authority','engagement terms and consent','current professional rules and retention requirements','secure system and access permissions'],
    risks: ['accepting work outside competence','conflict of interest','confidentiality and data breach','unapproved fee or scope change','misrepresenting registration or professional standing']
  }
];

const PRACTICE_SPECIALISATIONS = [
  'assessment and psychometrics','personnel selection','organisational development','organisational psychology','career psychology','learning and development','employee wellbeing','performance and talent management','employee relations','workplace mediation','research and workforce analytics','independent practice'
];

const SOUTH_AFRICA_REQUIREMENTS_TO_VERIFY = [
  'current Health Professions Council of South Africa registration category, scope and practice requirements',
  'current HPCSA ethical rules, professional guidelines and record-keeping requirements',
  'current rules governing psychological assessment instruments, test-user competence and test security',
  'current POPIA requirements and applicable employment and labour legislation',
  'current requirements for research ethics, consent and institutional approval where relevant',
  'current tax, business, invoicing and professional-indemnity obligations applicable to the practice'
];

export const INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM = freeze({
  id: 'industrial-psychology',
  version: 1,
  profession: 'Industrial Psychology',
  aliases: ['industrial psychologist','industrial psychology','industrial-organisational psychologist','i-o psychologist','organisational psychologist'],
  purpose: 'Support the real end-to-end professional work of industrial psychology across individuals, teams and organisations.',
  practiceSpecialisations: PRACTICE_SPECIALISATIONS,
  practiceAreas: PRACTICE_AREAS,
  sharedCaseRecord: [
    'caseId','clientOrOrganisation','referralQuestion','affectedPeople','mandateAndScope',
    'consentAndConfidentiality','jurisdiction','specialisation','methodsAndRationale',
    'evidenceRegister','analysisAndLimitations','recommendations','reviewerAndApprover',
    'versionHistory','decisionsAndActions','retentionAndAccessControls'
  ],
  professionalControls: [
    'Verify current registration, competence, scope and authority before restricted professional work.',
    'Never invent assessment results, norms, qualifications, registrations or client evidence.',
    'Do not administer, score, interpret or disclose protected assessment material unless the responsible practitioner is authorised and the method is permitted.',
    'Keep assessment data, clinical or sensitive personal information and organisational reporting appropriately separated.',
    'Use informed consent and explain purpose, recipients, limits of confidentiality and intended use.',
    'Separate observed facts, participant statements, test findings, hypotheses and professional conclusions.',
    'Require competent human review and professional sign-off wherever required.',
    'Do not make employment, selection, disciplinary or fitness decisions on behalf of the accountable employer or practitioner.',
    'Apply privacy, security, retention and access controls to every case record.',
    'Treat South African legal, HPCSA and test-use requirements as current-source checks, not static assumptions.'
  ],
  southAfricaRequirementsToVerify: SOUTH_AFRICA_REQUIREMENTS_TO_VERIFY,
  toolCategories: [
    'secure practice and case management','appointment and calendar systems','psychometric assessment platforms with verified permissions',
    'survey and research tools','statistical analysis software','secure document generation and storage',
    'video consultation','billing and accounting','learning and development platforms'
  ],
  executionAuthority: 'NONE',
  requiresCurrentStandardsCheck: true,
  requiresCompetentProfessionalReview: true,
  contextOnly: true
});

export function resolveIndustrialPsychologyWorkSystem({ profession, specialisation = null } = {}) {
  const normalise = (value) => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const p = normalise(profession);
  const s = normalise(specialisation);
  const matches = INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM.aliases.some((alias) => {
    const candidate = normalise(alias);
    return p === candidate || p.includes(candidate) || candidate.includes(p) || s === candidate;
  });
  if (!matches) return { ok: true, matched: false, system: null, executionAuthority: 'NONE' };
  const area = s ? INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM.practiceAreas.find((item) =>
    normalise(item.id) === s || normalise(item.name) === s ||
    item.name.toLocaleLowerCase().includes(s) || s.includes(item.name.toLocaleLowerCase())
  ) : null;
  return {
    ok: true,
    matched: true,
    system: INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM,
    selectedPracticeArea: area,
    specialisationRecognised: !s || Boolean(area) ||
      INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM.aliases.some((alias) => normalise(alias) === s) ||
      INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM.practiceSpecialisations.some((item) =>
        normalise(item) === s || normalise(item).includes(s) || s.includes(normalise(item))
      ),
    executionAuthority: 'NONE'
  };
}


/**
 * Turn a specialist practice area into a concrete work plan. The AI layer
 * chooses or clarifies the practice area; this function structures the work
 * without deciding professional conclusions or granting execution authority.
 */
export function buildIndustrialPsychologyWorkPlan({ practiceAreaId = null, task = {}, jurisdiction = {} } = {}) {
  const area = INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM.practiceAreas.find((item) => item.id === practiceAreaId);
  if (!area) {
    return Object.freeze({
      ok: true,
      status: 'PRACTICE_AREA_DISCOVERY_REQUIRED',
      availablePracticeAreas: INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM.practiceAreas.map(({ id, name }) => ({ id, name })),
      openingQuestions: [
        'What are you trying to achieve for the person, team or organisation?',
        'Is this assessment, selection, organisational development, employee support, research or another area?',
        'Who is the client or organisation, and who will be affected?',
        'Where will the work take place, and what professional role are you acting in?'
      ],
      executionAuthority: 'NONE'
    });
  }
  const supplied = (key) => typeof task[key] === 'string' && task[key].trim()
    ? task[key].trim()
    : null;
  const evidence = Array.isArray(task.evidence) ? task.evidence : [];
  const requirements = Array.isArray(task.requirements) ? task.requirements : [];
  return Object.freeze({
    ok: true,
    status: 'SPECIALIST_WORK_PLAN_PREPARED',
    profession: INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM.profession,
    practiceArea: Object.freeze({ id: area.id, name: area.name }),
    objective: supplied('purpose') || supplied('objective'),
    clientOrOrganisation: supplied('client') || supplied('organisation'),
    jurisdiction: Object.freeze({
      country: jurisdiction.country || null,
      region: jurisdiction.region || null,
      currentRequirementsMustBeVerified: true,
      requirementsToVerify: INDUSTRIAL_PSYCHOLOGY_WORK_SYSTEM.southAfricaRequirementsToVerify
    }),
    knowledgeAreas: area.knowledge,
    workflow: area.workflow.map((step, index) => Object.freeze({
      step: index + 1,
      instruction: step,
      status: 'NOT_STARTED',
      evidenceRequired: true,
      professionalDecisionRequired: true
    })),
    expectedDeliverables: area.deliverables,
    evidenceChecklist: area.evidence,
    requirementsProvided: Object.freeze(requirements),
    evidenceProvided: Object.freeze(evidence),
    riskRegister: area.risks.map((risk) => Object.freeze({
      risk,
      status: 'UNASSESSED',
      controlRequired: true
    })),
    completionConditions: Object.freeze([
      'Required evidence and method limitations are documented.',
      'Material findings are traceable to their sources.',
      'The responsible competent practitioner has reviewed professional conclusions.',
      'Any required client, employer or institutional approval is recorded.',
      'The agreed deliverable and follow-up responsibilities are recorded.'
    ]),
    authorityBoundary: 'The plan structures professional work only. It does not authorise assessment administration, restricted test use, professional conclusions, employment decisions, external communication or submission.',
    executionAuthority: 'NONE'
  });
}
