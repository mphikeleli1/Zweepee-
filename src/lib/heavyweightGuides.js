/**
 * Deterministic, source-backed intake guides for South African heavyweight destinations.
 * These guides prepare users; they do not claim provider access or submit transactions.
 */
export const HEAVYWEIGHT_GUIDES = Object.freeze({
  RENTAL_HOUSING: {
    steps: [
      { key: 'province', question: 'Which province and municipality is the rental property in?' },
      { key: 'role', question: 'Are you the tenant, landlord or an authorised representative?' },
      { key: 'dispute', question: 'What is the dispute about: deposit, repairs, rent increase, lease, eviction or something else?' },
      { key: 'dates', question: 'When did the issue start, and what important dates or deadlines apply?' },
      { key: 'evidence', question: 'What evidence do you have: lease, messages, payment proof, inspection report or dated photos? Describe only; do not upload identity or banking details.' },
      { key: 'outcome', question: 'What outcome are you asking for: deposit refund, repairs, reversal of an increase, stopping an eviction or another resolution?' }
    ],
    officialUrl: 'https://www.gov.za/',
    prompt: 'I can help prepare a rental dispute pack. Tell me the province and municipality, whether you are the tenant or landlord, the issue and the outcome you want. Keep ID and bank details out of this chat.',
    checklist: ['Province and municipality where the property is located', 'Your role and the lease or rental arrangement', 'A dated timeline of events and notices', 'Lease, messages, payment proof, inspection reports and dated photos, with private numbers removed', 'The specific resolution you are requesting'],
    nextStep: 'Official route: the Rental Housing Tribunal process is provincial. The relevant provincial housing department publishes its current complaint form, evidence requirements and submission route. This guide prepares information only; it does not assess the dispute or file a complaint.'
  },
  HOME_AFFAIRS: {
    steps: [
      { key: 'service', question: 'Which Home Affairs service is this for: passport, smart ID, birth certificate, visa/permit, marriage, death registration or another service, and which town or province are you in?' },
      { key: 'applicationType', question: 'Is this a first application, renewal, correction, review or replacement?' },
      { key: 'location', question: 'Which town and province should we use to identify the correct official service route?' }
    ],
    officialUrl: 'https://myhomeaffairsonline.dha.gov.za/',
    prompt: 'Is this for a visa or permit, passport, smart ID, birth certificate, paternity/record amendment, marriage or death registration, or another DHA service? Tell me your town or province and whether this is a first application, renewal or correction. Do not send ID, passport or certificate numbers here.',
    checklist: ['Service required and whether first application, renewal or correction', 'Town/province and preferred service location', 'Relevant original supporting documents to take to the official channel'],
    nextStep: 'Official channels: My Home Affairs Online lists its available services and branch appointments; eligible Smart ID and passport applications are handled through eHomeAffairs. A branch visit may be required for biometrics. An application is recorded as lodged only after DHA confirmation.'
  },
  SASSA: {
    steps: [
      { key: 'grantType', question: 'Which grant is this about: SRD, older persons, disability, child support or another grant?' },
      { key: 'requestType', question: 'Is this a new application, status check, review, reconsideration or appeal?' },
      { key: 'province', question: 'Which province are you in?' },
      { key: 'notice', question: 'Have you received a SASSA message or decision notice? Summarise it without names, ID numbers or reference numbers.' }
    ],
    officialUrl: 'https://services.sassa.gov.za/portal/r/sassa/sassa/home',
    prompt: 'Which grant do you need help with: SRD, older persons, disability, child support or another grant? Is this a new application, status check, review or appeal? Do not send your ID number, OTP, bank details or documents in this chat.',
    checklist: ['Grant type and whether application, status, review or appeal', 'Any notice or message received (remove personal numbers)', 'Relevant supporting documents for the grant type; official SASSA may request identity and financial evidence'],
    nextStep: 'Official channel: the SASSA Services Portal. Identity verification is handled by SASSA through its official channel; this guide does not verify identity or determine grant eligibility.'
  },
  SARS: {
    steps: [
      { key: 'taxType', question: 'Is this personal income tax, company tax, VAT, PAYE, tax compliance or customs?' },
      { key: 'period', question: 'Which tax year or filing period is involved?' },
      { key: 'issue', question: 'What do you need to do, or what error/notice did SARS give you? Leave out tax references and personal numbers.' },
      { key: 'deadline', question: 'Is there a deadline on the notice? If yes, tell me the date only.' }
    ],
    officialUrl: 'https://www.sars.gov.za/',
    prompt: 'Is this personal tax, company tax, VAT/PAYE, tax compliance, eFiling access or customs/imports? Tell me the tax period or transaction type and what notice/error you received. Never share your password, OTP, tax reference or banking details here.',
    checklist: ['Tax type and relevant tax year/period', 'Plain-language description of the issue and any deadline', 'Redacted SARS notice or error wording', 'Whether you can access your own SARS eFiling account'],
    nextStep: 'Official channels: SARS eFiling and the SARS website provide account-specific services and submission routes. This guide does not interpret tax notices or determine tax positions.'
  },
  CIPC: {
    steps: [
      { key: 'task', question: 'What CIPC task is this: company registration, annual returns, beneficial ownership, director changes, status, or deregistration?' },
      { key: 'companyType', question: 'What type of entity is involved: private company, NPC, co-operative or another type?' },
      { key: 'status', question: 'Is the entity active, in deregistration, or already deregistered (if known)?' },
      { key: 'notice', question: 'Have you received a CIPC notice? Summarise the wording without company customer codes or personal details.' }
    ],
    officialUrl: 'https://www.cipc.co.za/',
    prompt: 'Is this company registration, annual returns, beneficial ownership, director changes, company status or deregistration/reinstatement? Tell me the company type and the task. Do not send director ID numbers, customer codes, passwords or payment details.',
    checklist: ['Company type and requested CIPC task', 'Whether the company is active, in deregistration or deregistered (if known)', 'Relevant filing period and any CIPC notice', 'Existing documents available, with personal identifiers removed'],
    nextStep: 'Official filing channels: CIPC BizPortal and eServices. CIPC APIVerse documents a read-only Companies API; its Filing API is marked Coming Soon. A filing is recorded as lodged only after CIPC confirmation.'
  },
  TENDERS: {
    steps: [
      { key: 'category', question: 'What goods or services does your business supply?' },
      { key: 'province', question: 'Which province can you deliver or provide services in?' },
      { key: 'business', question: 'Is your business registered and on the Central Supplier Database (CSD)? Reply yes, no or not sure.' },
      { key: 'tenderRef', question: 'Do you have a tender reference already, or are you looking for suitable opportunities? Do not send passwords or banking details.' }
    ],
    officialUrl: 'https://www.etenders.gov.za/',
    prompt: 'Are you looking for tenders, checking eligibility, preparing a bid or registering as a supplier? Tell me your province, goods/services category and business size/type. Do not send tax passwords, bank details or director ID numbers.',
    checklist: ['Goods/services category and delivery province', 'Business registration and CSD status (yes/no only)', 'Relevant capability, experience and certifications', 'Tender reference and closing date, if you already have one'],
    nextStep: 'Official source: the National Treasury eTenders portal publishes tender notices, closing dates, documents and amendments. This guide does not assess bid eligibility or recommend whether to tender.'
  }
  ,
  CCMA: {
    steps: [
      { key: 'province', question: 'Which province is the workplace in, and where did you work?' },
      { key: 'role', question: 'Are you the employee, employer or an authorised representative?' },
      { key: 'dispute', question: 'Is this about dismissal, unfair labour practice, wages, retrenchment or another workplace dispute?' },
      { key: 'dates', question: 'When did the event happen, and when were you notified? Give dates only.' },
      { key: 'documents', question: 'What documents do you have: contract, payslips, notices, messages or disciplinary records? Describe them without personal or banking details.' },
      { key: 'outcome', question: 'What outcome are you seeking: reinstatement, compensation, unpaid wages or another resolution?' }
    ],
    officialUrl: 'https://www.ccma.org.za/',
    prompt: 'I can help organise your workplace dispute information and prepare a referral checklist. Tell me your province, role, dispute type and key dates. Do not share ID numbers, passwords or banking details.',
    checklist: ['Workplace location and your role', 'Type of dispute and a dated timeline', 'Employment contract and relevant policies', 'Dismissal, disciplinary or retrenchment notices, if applicable', 'Payslips, messages and other relevant evidence with personal details redacted', 'The outcome you are seeking'],
    nextStep: 'Official source: the CCMA publishes referral forms, jurisdiction information and time limits. The applicable deadline depends on the matter and is not determined by this guide. This preparation is not a legal finding or a filed referral; any authorised submission requires your explicit approval.'
  },
  HEALTH: {
    steps: [
      { key: 'service', question: 'What do you need help with: checking a practitioner register, a medical-scheme complaint, a PMB dispute or finding the correct health regulator?' },
      { key: 'provider', question: 'Which practitioner, medical scheme or organisation is involved? Share its public name only.' },
      { key: 'issue', question: 'Briefly describe the issue and what response you have already received. Leave out patient numbers and medical record identifiers.' },
      { key: 'dates', question: 'When did this happen, and is there a response or appeal deadline?' },
      { key: 'outcome', question: 'What do you want to happen next: verify registration, request reasons, prepare a complaint or identify the correct regulator?' }
    ],
    officialUrl: 'https://www.hpcsa.co.za/',
    prompt: 'I can help identify the relevant South African health regulator and organise a complaint or verification pack. Tell me whether this concerns a practitioner, medical scheme or PMB issue. Do not share medical record numbers, ID numbers or sensitive clinical details.',
    checklist: ['Name and type of practitioner, scheme or organisation', 'Plain-language issue and dates', 'Copies of relevant correspondence with personal details removed', 'Any deadline stated in a notice', 'The specific action or response you are requesting'],
    nextStep: 'Practitioner registration and professional complaints may fall under different statutory bodies. This guide can identify the relevant official regulator and its published process; it does not assess clinical care, diagnose, or provide legal or medical advice.'
  },
  LEGAL: {
    steps: [
      { key: 'matter', question: 'What is the matter about: a contract, family matter, debt, eviction, court papers, business dispute or something else?' },
      { key: 'location', question: 'Which town or province is the matter connected to?' },
      { key: 'stage', question: 'Is this an early enquiry, a formal demand, an existing case or court papers already served?' },
      { key: 'dates', question: 'Are there any court dates or response deadlines? Give dates only.' },
      { key: 'documents', question: 'What documents do you have? Describe them without sharing identity numbers, account details or confidential information.' },
      { key: 'support', question: 'Do you need help finding a legal practitioner, locating legal aid or organising a document pack?' }
    ],
    officialUrl: 'https://www.lpc.org.za/',
    prompt: 'I can help organise the facts and identify an appropriate South African legal-support route. I am not a lawyer and cannot advise on your legal rights or represent you. Tell me the matter type, location and any deadlines. Do not share confidential or identifying details.',
    checklist: ['Matter type and location', 'Short dated chronology of events', 'Current stage and any court or response deadlines', 'Relevant documents with confidential details redacted', 'Whether you need Legal Aid or a registered legal practitioner'],
    nextStep: 'Official legal-support channels include the Legal Practice Council practitioner directory and Legal Aid South Africa. I can locate the relevant contact channel and prepare a document pack; I do not assess legal rights, interpret court papers or extend deadlines.'
  }

  ,
  MUNICIPAL: {
    steps: [
      { key: 'municipality', question: 'Which municipality and town is this about?' },
      { key: 'service', question: 'Is the issue about water, electricity, rates, refuse, billing, valuation, traffic fines, indigent support or another service?' },
      { key: 'issue', question: 'What happened, and when did it start? Do not share account numbers, meter numbers or identity numbers.' },
      { key: 'notice', question: 'Have you received a bill, disconnection notice, valuation notice or complaint response? Summarise it without reference numbers.' },
      { key: 'history', question: 'Have you already complained to the municipality? If yes, when and what response did you receive?' },
      { key: 'outcome', question: 'What outcome do you want: correction, investigation, refund, reconnection, payment arrangement, objection or escalation?' }
    ],
    officialUrl: 'https://www.gov.za/about-government/government-system/local-government',
    prompt: 'I can organise a municipal complaint or objection pack. Tell me the municipality, service, what happened and the outcome you want. Do not send account numbers, ID numbers, meter credentials or banking details.',
    checklist: ['Municipality and service category', 'Dated timeline and a clear description of the problem', 'Relevant bill or notice with account and personal numbers removed', 'Previous complaint dates and responses', 'Amounts in dispute and the outcome requested'],
    nextStep: 'Municipal processes and escalation channels differ by municipality. The relevant municipality publishes its current portal, objection periods and complaint routes. This guide prepares information only; no complaint, payment or account change is made.'
  }

  ,
  LICENSING: {
    steps: [
      { key: 'licence', question: 'What licence or approval do you need: driving licence, vehicle licence, operating licence, security registration, drone permit or another approval?' },
      { key: 'location', question: 'Which province and municipality are involved?' },
      { key: 'applicant', question: 'Is the applicant an individual, company, non-profit or another organisation?' },
      { key: 'status', question: 'Is this a new application, renewal, amendment, transfer, lost document or an appeal?' },
      { key: 'notice', question: 'Have you received a notice, reference or deadline? Share the wording without ID numbers, licence numbers or passwords.' },
      { key: 'documents', question: 'Which supporting documents do you already have? List document types only; do not upload identity documents or credentials here.' }
    ],
    officialUrl: 'https://www.gov.za/services',
    prompt: 'I can identify the likely South African licensing route and prepare a checklist. Tell me the licence type, province, applicant type and whether this is a new application or renewal. Do not send ID numbers, licence numbers, passwords or payment details.',
    checklist: ['Exact licence or approval type', 'Province and responsible authority, if known', 'Applicant type and application stage', 'Relevant notice and any deadline, with identifiers removed', 'List of supporting documents already available'],
    nextStep: 'Licensing authorities and requirements differ by licence type and province. The responsible authority publishes current forms, fees and appointment information. This guide can locate that authority and prepare documents; it does not issue, renew or amend a licence.'
  },
  BUSINESS_REGULATORY: {
    steps: [
      { key: 'registration', question: 'What do you need: CIDB grading, PSIRA registration, NPO registration, liquor licence, SETA/QCTO accreditation, SABS certification or another business approval?' },
      { key: 'entity', question: 'What type of applicant is it: sole proprietor, registered company, non-profit or individual?' },
      { key: 'province', question: 'Which province will the business operate in?' },
      { key: 'stage', question: 'Is this a new application, renewal, upgrade, compliance return or response to a notice?' },
      { key: 'readiness', question: 'Which supporting items do you already have: company documents, tax status, premises details, qualifications, insurance or financial statements? Answer by document type only.' },
      { key: 'deadline', question: 'Is there a tender closing date, renewal date or regulator deadline? Give the date only.' }
    ],
    officialUrl: 'https://www.gov.za/services',
    prompt: 'I can organise the requirements for a South African business registration or regulatory approval. Tell me the approval type, entity type, province and application stage. Do not share director ID numbers, tax passwords, bank details or confidential records.',
    checklist: ['Exact regulator, licence or accreditation required', 'Entity type and province of operation', 'Company and tax compliance status (yes/no only)', 'Relevant premises, qualifications, insurance or financial documents', 'Renewal, tender or regulator deadlines'],
    nextStep: 'Requirements differ between regulators such as CIDB, PSIRA, liquor authorities, SETAs and QCTO. The responsible regulator publishes its current checklist, fees and submission route. This guide prepares information only and does not grant accreditation or registration.'
  }

  ,
  AGRICULTURE: {
    steps: [
      { key: 'activity', question: 'What is the farming activity: crops, livestock, processing, export, farm infrastructure, grant funding or water use?' },
      { key: 'province', question: 'Which province and municipality is the farm in?' },
      { key: 'applicant', question: 'Are you an individual farmer, company, cooperative or emerging farmer?' },
      { key: 'land', question: 'Do you own, lease or use communal/traditional land? Do not share title-deed or identity numbers.' },
      { key: 'support', question: 'What support or approval do you need: grant, water-use authorisation, export/phytosanitary documents, livestock registration or another service?' },
      { key: 'stage', question: 'Is this a new application, renewal, compliance issue or response to a notice? Give any deadline date only.' }
    ],
    officialUrl: 'https://www.dalrrd.gov.za/',
    prompt: 'I can organise a South African agriculture support or approval checklist. Tell me your farming activity, province, applicant type and the approval or support you need. Do not send ID numbers, bank details, passwords or title-deed references.',
    checklist: ['Farming activity and province', 'Applicant type and land-use arrangement', 'Exact grant, permit, water-use or export requirement', 'Relevant production, business or land-use documents by type only', 'Any regulator notice or application deadline'],
    nextStep: 'Agricultural grants, water-use authorisations, export controls and provincial support have different responsible authorities and eligibility rules. DALRRD and the relevant authority publish programme details, forms, dates and contact channels. This guide does not determine eligibility, approve funding or issue permits.'
  },
  PROPERTY_RENTALS: {
    steps: [
      { key: 'role', question: 'Are you the property owner, managing agent, tenant or an authorised representative?' },
      { key: 'property', question: 'Which town or municipality is the property in, and is it residential or commercial?' },
      { key: 'task', question: 'What do you need: manage rent records, prepare a lease pack, handle maintenance, organise tenant onboarding or check an agent/property-practitioner requirement?' },
      { key: 'status', question: 'Is this a new tenancy, an existing tenancy or a property-management process already under way?' },
      { key: 'records', question: 'Which records do you have: signed lease, inspection report, maintenance log, payment ledger or correspondence? Do not share tenant ID numbers, bank details or screening reports.' },
      { key: 'outcome', question: 'What should be prepared next: a document checklist, maintenance workflow, rent ledger structure or referral to the relevant regulator?' }
    ],
    officialUrl: 'https://theppra.org.za/',
    prompt: 'I can help organise property-management information and documents. Tell me your role, property location and the task. Do not send tenant identity documents, bank details, credit reports or private screening information.',
    checklist: ['Your role and property location', 'Residential or commercial property and tenancy stage', 'Lease, inspection and maintenance records by document type', 'A rent ledger with personal and banking details removed', 'The specific workflow or regulator question to resolve'],
    nextStep: 'Property-practitioner registration and rental-dispute processes are separate matters. The Property Practitioners Regulatory Authority and provincial Rental Housing Tribunals publish their respective requirements and contact channels. This guide does not collect rent, screen tenants or make legal determinations.'
  }

  ,
  FINANCIAL_REFERRALS: {
    steps: [
      { key: 'service', question: 'Is this about insurance, funeral cover, credit, a loan, a financial adviser, a policy complaint or verifying a financial-services provider?' },
      { key: 'provider', question: 'What is the provider or product name? Share its public name only.' },
      { key: 'registration', question: 'Do you have the provider’s FSP number or registration details? Share only the public registration number, never account or policy numbers.' },
      { key: 'issue', question: 'What do you need: verify authorisation, understand a disclosure document, prepare a complaint or find the correct ombud?' },
      { key: 'history', question: 'Have you already contacted the provider or received a written response? Summarise it without personal or financial identifiers.' },
      { key: 'outcome', question: 'What would you like prepared next: a verification checklist, questions for the provider or a complaint evidence pack?' }
    ],
    officialUrl: 'https://www.fsca.co.za/',
    prompt: 'I can help you verify a South African financial-services provider and organise questions or a complaint pack. I do not recommend loans, insurance or investments. Share only public provider details; never send account numbers, policy numbers, ID numbers, passwords or banking details.',
    checklist: ['Provider and product public names', 'Public FSP or registration details, if available', 'Relevant disclosure, quote or policy wording with personal data removed', 'Dated summary of the issue and provider response', 'Questions or complaint outcome you want to raise'],
    nextStep: 'The FSCA publishes provider-authorisation information. The relevant ombud depends on the product and complaint type. This guide can locate official channels and prepare a complaint pack; it does not assess suitability, recommend a product, arrange credit or handle money.'
  }

  ,
  STOKVEL: {
    steps: [
      { key: 'group', question: 'What type of stokvel is this: savings, grocery, burial, investment, rotating payout or another group?' },
      { key: 'role', question: 'Are you the chairperson, treasurer, secretary, member or someone setting up the group?' },
      { key: 'rules', question: 'Does the group already have a written constitution or rules covering contributions, meetings, payouts and missed payments?' },
      { key: 'records', question: 'What records exist: member register, meeting minutes, contribution ledger, bank statements or payout schedule? Do not share member names, account numbers or bank statements here.' },
      { key: 'issue', question: 'Are you setting up the group, improving recordkeeping, preparing a meeting, resolving a dispute or reviewing group rules?' },
      { key: 'outcome', question: 'What should I prepare: a constitution outline, meeting agenda, contribution ledger template, payout schedule or dispute record?' }
    ],
    officialUrl: 'https://www.fsca.co.za/',
    prompt: 'I can help organise stokvel rules, meeting records and contribution tracking templates. I do not hold, transfer, collect or distribute members’ money. Tell me the group type, your role and what document or process you need. Do not share members’ ID numbers or bank details.',
    checklist: ['Group type, purpose and member roles', 'Written rules for contributions, missed payments, meetings and payouts', 'Member register stored securely by the group', 'Contribution and payout records reconciled by authorised members', 'Meeting minutes and a documented dispute process'],
    nextStep: 'This guide can prepare neutral recordkeeping templates and locate the relevant official regulator’s provider-verification channel. It does not set financial controls, direct withdrawals or payouts, recommend an investment product, or handle stokvel funds.'
  },
  ACCOMMODATION_BOOKING: {
    steps: [
      { key: 'destination', question: 'Where do you need to stay? Give the town, suburb or area.' },
      { key: 'dates', question: 'What are your check-in and check-out dates?' },
      { key: 'guests', question: 'How many adults and children will stay? Give children’s ages only if relevant.' },
      { key: 'budget', question: 'What is your total budget for the stay, and which currency?' },
      { key: 'requirements', question: 'What matters most: private bathroom, parking, breakfast, accessibility, family-friendly space, or another requirement?' },
      { key: 'provider', question: 'Do you have a preferred hotel or booking platform, or should we prepare criteria for comparing options?' }
    ],
    officialUrl: 'https://www.southafrica.net/',
    prompt: 'I can organise your accommodation requirements and help compare verified options when a live provider source is available. Tell me the area, dates, guests and total budget. Never send card details, passwords or one-time PINs in chat.',
    checklist: ['Destination and preferred area', 'Check-in and check-out dates', 'Number of guests and room requirements', 'Total budget including taxes and fees', 'Cancellation/refund terms, exact address and recent independent reviews to verify before paying'],
    nextStep: 'Live property availability and booking are not connected. No accommodation provider is connected for live availability or booking in this journey. The provider’s official platform displays property details, dates, total price, taxes, cancellation terms and payment destination. No room has been reserved and no payment has been made.'
  },
  SUBSCRIPTIONS: {
    steps: [
      { key: 'provider', question: 'Which company provides the service: your fibre ISP, mobile network, gym or another provider? Give the public company name only.' },
      { key: 'service', question: 'What service or package do you want to cancel? Do not send an account number, ID number, password or OTP.' },
      { key: 'contract', question: 'Is this month-to-month or a fixed-term contract? If fixed-term, when did it start and what end date is shown on your agreement, if known?' },
      { key: 'reason', question: 'Why are you cancelling: moving, price, poor service, duplicate service or another reason?' },
      { key: 'notice', question: 'Have you already given notice or contacted the provider? If yes, when and what response did you receive?' },
      { key: 'outcome', question: 'When should the cancellation take effect, and do you want a final-bill check or a written cancellation confirmation?' }
    ],
    officialUrl: 'https://www.gov.za/',
    prompt: 'I can prepare a clear cancellation request and checklist for your service provider. Tell me the provider, service, contract type and reason. Do not send account numbers, ID numbers, passwords, OTPs or banking details.',
    checklist: ['Provider and exact service/package name', 'Contract type and relevant start/end dates', 'Cancellation reason and requested effective date', 'Notice already given and provider response', 'Request for written cancellation confirmation and final-bill breakdown'],
    nextStep: 'Cancellation terms and notice periods depend on the contract and applicable consumer law. The provider’s official cancellation channel publishes its process and acknowledgement method. This guide can prepare a request and track a response; it does not access your account, cancel the service or stop a debit order.'
  }

});

export function getHeavyweightGuide(destinationId) {
  return HEAVYWEIGHT_GUIDES[destinationId] || null;
}
