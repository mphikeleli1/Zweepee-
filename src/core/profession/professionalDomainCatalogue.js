/**
 * Universal professional domain catalogue.
 *
 * This is a discovery index, not a closed list of permitted professions.
 * Every domain resolves to the same adaptive workspace contract; specialist
 * depth is supplied by domain/specialisation knowledge packs and validated
 * against the user's actual work, jurisdiction and project.
 */
const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === 'object') return Object.freeze(Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, freeze(item)])
  ));
  return value;
};

export const PROFESSIONAL_DOMAIN_CATALOGUE_VERSION = 1;

export const PROFESSIONAL_DOMAINS = freeze([
  { id: 'government-public-services', title: 'Government and public services', examples: ['public administrators', 'municipal officials', 'Home Affairs practitioners', 'SASSA service workers', 'SARS practitioners', 'NSFAS administrators', 'CIPC practitioners', 'policy officers', 'public procurement specialists'] },
  { id: 'health-wellness', title: 'Health and wellness', examples: ['doctors', 'nurses', 'pharmacists', 'dentists', 'psychologists', 'therapists', 'dietitians', 'paramedics', 'allied health professionals', 'wellness practitioners'] },
  { id: 'property-real-estate', title: 'Property, accommodation and real estate', examples: ['estate agents', 'property managers', 'valuers', 'quantity surveyors', 'facilities managers', 'accommodation operators', 'property developers'] },
  { id: 'employment-careers-education', title: 'Employment, careers and education', examples: ['recruiters', 'career advisers', 'teachers', 'lecturers', 'tutors', 'school administrators', 'training facilitators', 'education researchers'] },
  { id: 'business-entrepreneurship-management', title: 'Business, entrepreneurship and management', examples: ['business owners', 'entrepreneurs', 'directors', 'operations managers', 'strategy consultants', 'business analysts', 'customer success professionals'] },
  { id: 'project-operations', title: 'Project management and operations', examples: ['project managers', 'programme managers', 'portfolio managers', 'product managers', 'operations specialists', 'quality managers', 'risk managers'] },
  { id: 'finance-accounting-insurance', title: 'Finance, accounting and insurance', examples: ['chartered accountants', 'accountants', 'auditors', 'bookkeepers', 'financial analysts', 'financial planners', 'actuaries', 'brokers', 'underwriters', 'claims professionals', 'tax practitioners'] },
  { id: 'legal-compliance', title: 'Legal, governance and compliance', examples: ['attorneys', 'advocates', 'legal advisers', 'paralegals', 'conveyancers', 'company secretaries', 'compliance officers', 'mediators', 'labour practitioners'] },
  { id: 'engineering-built-environment', title: 'Engineering and built environment', examples: ['civil engineers', 'electrical engineers', 'mechanical engineers', 'chemical engineers', 'structural engineers', 'mining engineers', 'industrial engineers', 'architects', 'quantity surveyors', 'geotechnical engineers', 'environmental engineers'] },
  { id: 'science-earth-research', title: 'Science, earth sciences and research', examples: ['geologists', 'geophysicists', 'hydrologists', 'meteorologists', 'environmental scientists', 'chemists', 'physicists', 'biologists', 'laboratory scientists', 'researchers', 'data scientists'] },
  { id: 'technology-digital', title: 'Technology and digital professions', examples: ['software developers', 'systems architects', 'IT professionals', 'cybersecurity specialists', 'data engineers', 'AI practitioners', 'network engineers', 'UX designers', 'technical writers'] },
  { id: 'media-creative', title: 'Media and creative work', examples: ['journalists', 'writers', 'editors', 'designers', 'photographers', 'videographers', 'animators', 'musicians', 'producers', 'marketing and communications specialists'] },
  { id: 'construction-trades-artisans', title: 'Construction, trades and artisans', examples: ['builders', 'electricians', 'plumbers', 'welders', 'carpenters', 'painters', 'roofers', 'HVAC technicians', 'refrigeration technicians', 'inspectors', 'site supervisors'] },
  { id: 'automotive-mechanical-services', title: 'Automotive and mechanical services', examples: ['mechanics', 'auto electricians', 'diagnostic technicians', 'panel beaters', 'fitters and turners', 'millwrights', 'diesel technicians', 'fleet maintenance professionals'] },
  { id: 'agriculture-food-environment', title: 'Agriculture, food and environment', examples: ['farmers', 'agronomists', 'veterinarians', 'animal health technicians', 'horticulturists', 'foresters', 'food technologists', 'agricultural economists', 'irrigation specialists'] },
  { id: 'retail-commerce', title: 'Retail and commercial services', examples: ['retail managers', 'merchandisers', 'buyers', 'sales professionals', 'store operators', 'supply planners', 'e-commerce operators', 'customer service professionals'] },
  { id: 'transport-travel-logistics', title: 'Transport, travel and logistics', examples: ['logistics managers', 'supply chain professionals', 'transport planners', 'pilots', 'drone operators', 'drivers', 'travel consultants', 'freight forwarders', 'warehouse managers', 'dispatchers'] },
  { id: 'administration-back-office', title: 'Administration and back-office', examples: ['administrators', 'executive assistants', 'office managers', 'HR professionals', 'payroll administrators', 'procurement administrators', 'records managers', 'virtual assistants'] },
  { id: 'personal-family-lifestyle', title: 'Personal, family and lifestyle services', examples: ['care workers', 'childcare practitioners', 'personal trainers', 'beauty professionals', 'event planners', 'household service providers', 'personal organisers'] },
  { id: 'specialist-emerging', title: 'Specialist and emerging industries', examples: ['renewable energy specialists', 'robotics specialists', 'space industry professionals', 'circular economy practitioners', 'blockchain specialists', 'specialist consultants', 'new and hybrid professional roles'] }
]);

const normalise = (value) => String(value || '').toLocaleLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim()
  .split(' ').filter(Boolean).map((token) => token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token).join(' ');

export function discoverProfessionalDomain({ profession, specialisation = null } = {}) {
  const query = normalise([profession, specialisation].filter(Boolean).join(' '));
  if (!normalise(profession)) return { ok: false, code: 'PROFESSION_REQUIRED' };
  const matches = PROFESSIONAL_DOMAINS.filter((domain) =>
    domain.examples.some((example) => {
      const candidate = normalise(example);
      return query === candidate || query.includes(candidate) || candidate.includes(normalise(profession));
    }) || query.includes(normalise(domain.title))
  );
  return {
    ok: true,
    domain: matches.length === 1 ? matches[0] : null,
    candidateDomains: matches,
    status: matches.length === 1 ? 'DOMAIN_IDENTIFIED_SPECIALIST_DISCOVERY_REQUIRED' : 'OPEN_PROFESSION_DISCOVERY',
    profession: String(profession).trim(),
    specialisation: specialisation == null ? null : String(specialisation).trim(),
    closedCatalogue: false
  };
}

export const PROFESSIONAL_WORKSPACE_DEPTH_CONTRACT = freeze({
  requiredDimensions: [
    'profession-and-specialisation-identity',
    'knowledge-and-practice-model',
    'end-to-end-workflows-and-decision-points',
    'professional-deliverables-and-records',
    'tools-equipment-software-and-integrations',
    'standards-regulation-and-jurisdiction',
    'risk-safety-ethics-and-quality-controls',
    'project-client-asset-and-operating-context',
    'experience-and-guidance-depth',
    'team-roles-handoffs-and-accountability',
    'dependencies-scheduling-and-resource-planning',
    'evidence-assumptions-and-source-traceability',
    'review-approval-and-sign-off',
    'change-control-and-continuous-learning'
  ],
  adaptiveContextDimensions: [
    'project phase, objectives, scope, exclusions and acceptance criteria',
    'client, end users, stakeholders and affected parties',
    'asset, system, site, product, case or subject being worked on',
    'operating environment, location, conditions and constraints',
    'task complexity, criticality, urgency and consequence of error',
    'team composition, role boundaries, delegated authority and handoffs',
    'tools, equipment, software, data sources and verified integrations',
    'dependencies, resource availability, schedule and budget',
    'evidence quality, provenance, assumptions and uncertainty',
    'reviewer, approver, professional sign-off and decision ownership',
    'change requests, baseline version, impact assessment and approval state'
  ],
  nonNegotiableControls: [
    'No execution authority is inferred from a profession profile or specialist knowledge pack.',
    'No tool is considered connected or executable merely because a user lists it.',
    'No professional qualification, licence, standard or regulatory status is invented.',
    'No regulated or safety-critical decision is presented as signed off by the assistant.',
    'No approved scope, record, responsibility, permission or baseline is silently changed.',
    'No external submission, communication, purchase or irreversible action occurs without its required authority and approval.'
  ],
  adaptationRules: [
    'Adapt to the exact specialisation, not only the broad profession.',
    'Adapt guidance and workflow depth to experience without withholding necessary safety controls.',
    'Adapt to the project, client, asset, team, tools, operating environment and jurisdiction actually supplied.',
    'Adjust task depth to complexity, criticality and consequence of error.',
    'Ask natural-language clarification questions only when missing context materially affects the work.',
    'Distinguish verified facts, user-provided information, assumptions and unresolved uncertainty.',
    'Do not invent standards, qualifications, licences, evidence, integrations or capabilities.',
    'Never silently alter approved scope, records, permissions, responsibilities or baselines.',
    'Keep execution authority separate from professional context and require explicit approvals.',
    'Use domain-specific packs of comparable depth; do not treat this catalogue as the specialist knowledge itself.'
  ]
});
