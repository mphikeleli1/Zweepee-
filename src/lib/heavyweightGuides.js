/**
 * Deterministic, source-backed intake guides for South African heavyweight destinations.
 * These guides prepare users; they do not claim company access or submit transactions.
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
    prompt: 'I can help prepare a information for a rental complaint. Tell me the province and municipality, whether you are the tenant or landlord, the issue and the outcome you want. Keep ID and bank details out of this chat.',
    checklist: ['Province and municipality where the property is located', 'Your role and the lease or rental arrangement', 'A dated timeline of events and notices', 'Lease, messages, payment proof, inspection reports and dated photos, with private numbers removed', 'The specific resolution you are requesting'],
    nextStep: 'The Rental Housing Tribunal process is provincial. Use the official government portal to locate the relevant provincial housing department and verify its current complaint form, evidence requirements and submission route before filing.'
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
    nextStep: 'Use My Home Affairs Online for the services it currently lists and for branch appointments. Eligible Smart ID and passport applications are handled through eHomeAffairs. A branch visit may still be required for biometrics; mrAI must not claim an application is lodged until the DHA confirms it.'
  },
  SASSA: {
    steps: [
      { key: 'grantType', question: 'Which grant is this about: Social Relief of Distress (SRD), older persons, disability, child support or another grant?' },
      { key: 'requestType', question: 'Is this a new application, checking progress, asking for the decision to be looked at again or an appeal?' },
      { key: 'province', question: 'Which province are you in?' },
      { key: 'notice', question: 'Have you received a message or decision notice from the South African Social Security Agency (SASSA)? Summarise it without names, ID numbers or reference numbers.' }
    ],
    officialUrl: 'https://services.sassa.gov.za/portal/r/sassa/sassa/home',
    prompt: 'Which grant do you need help with: Social Relief of Distress (SRD), older persons, disability, child support or another grant? Is this a new application, status check, review or appeal? Do not send your ID number, one-time code, bank details or documents in this chat.',
    checklist: ['Grant type and whether application, status, review or appeal', 'Any notice or message received (remove personal numbers)', 'Relevant supporting documents for the grant type; official SASSA may request identity and financial evidence'],
    nextStep: 'Use the official SASSA Services Portal. To prove who you are, use only the official SASSA website or office.'
  },
  SARS: {
    steps: [
      { key: 'taxType', question: 'Is this personal income tax, company tax, value-added tax (VAT), employees' tax (PAYE), tax compliance or customs?' },
      { key: 'period', question: 'Which tax year or period are you dealing with?' },
      { key: 'issue', question: 'What do you need to do, or what message or notice did the South African Revenue Service (SARS) give you? Leave out tax references and personal numbers.' },
      { key: 'deadline', question: 'Is there a deadline on the notice? If yes, tell me the date only.' }
    ],
    officialUrl: 'https://www.sars.gov.za/',
    prompt: 'Is this personal tax, company tax, value-added tax (VAT) or employees' tax (PAYE), tax compliance, access to the SARS online tax service or customs/imports? Tell me the tax period or transaction type and what notice/error you received. Never share your password, one-time code, tax reference or banking details here.',
    checklist: ['Tax type and relevant tax year/period', 'Plain-language description of the issue and any deadline', 'A copy of the SARS notice with personal details covered', 'Whether you can sign in to SARS's online tax service'],
    nextStep: 'Use SARS's online tax service or official website for actions on your tax account and for submissions.'
  },
  CIPC: {
    steps: [
      { key: 'task', question: 'What do you need to do with the Companies and Intellectual Property Commission (CIPC): register a company, file annual returns, report who owns or controls it, change directors, check its status or close it?' },
      { key: 'companyType', question: 'What type of organisation is involved: private company, non-profit company, co-operative or another type?' },
      { key: 'status', question: 'Is the entity active, in deregistration, or already deregistered (if known)?' },
      { key: 'notice', question: 'Have you received a notice from the Companies and Intellectual Property Commission (CIPC)? Summarise the wording without company access codes or personal details.' }
    ],
    officialUrl: 'https://www.cipc.co.za/',
    prompt: 'Is this company registration, yearly company returns, who owns or controls the company, director changes, company status or closing a company or restoring one that was closed? Tell me the type of company and what you need to do. Do not send director ID numbers, customer codes, passwords or payment details.',
    checklist: ['Company type and requested CIPC task', 'Whether the company is active, being closed or already closed (if known)', 'Relevant tax period and any CIPC notice', 'Existing documents available, with personal identifiers removed'],
    nextStep: 'Use the Companies and Intellectual Property Commission's official online services for current filings. mrAI must not say a filing has been submitted until the Commission confirms it.'
  },
  TENDERS: {
    steps: [
      { key: 'category', question: 'What goods or services does your business supply?' },
      { key: 'province', question: 'Which province can you deliver or provide services in?' },
      { key: 'business', question: 'Is your business registered on the government's supplier list, called the Central Supplier Database (CSD)? Reply yes, no or not sure.' },
      { key: 'tenderRef', question: 'Do you have a tender reference already, or are you looking for suitable opportunities? Do not send passwords or banking details.' }
    ],
    officialUrl: 'https://www.etenders.gov.za/',
    prompt: 'Are you looking for tenders, checking whether you qualify, preparing a bid or registering as a supplier? Tell me your province, what your business sells or does and business size and what it does. Do not send tax passwords, bank details or director ID numbers.',
    checklist: ['Goods/services category and delivery province', 'Business registration and whether the business is on the government's supplier list (yes/no only)', 'What your business can supply, work it has done and any certificates', 'Tender reference and closing date, if you already have one'],
    nextStep: 'Use the National Treasury's eTenders website to check the current notice, closing date, documents and any changes before preparing a bid.'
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
    prompt: 'I can help organise your workplace dispute information and prepare a list of information needed to send your case. Tell me your province, role, dispute type and key dates. Do not share ID numbers, passwords or banking details.',
    checklist: ['Workplace location and your role', 'Type of dispute and a dated timeline', 'Employment contract and relevant policies', 'Dismissal, disciplinary or retrenchment notices, if applicable', 'Payslips, messages and other relevant evidence with personal details with private details covered', 'The outcome you are seeking'],
    nextStep: 'Check the CCMA website for the current referral form, which types of cases it can handle and time limits. Many disputes have strict deadline for sending your cases; verify the applicable deadline promptly. This preparation is not a legal finding or a filed referral. No referral is filed here; your explicit approval is required before lodging anything through an authorised channel.'
  },
  HEALTH: {
    steps: [
      { key: 'service', question: 'What do you need help with: checking whether a health professional is registered, making a complaint about a medical scheme, disputing cover for essential medical treatment, or finding the right government office responsible for health?' },
      { key: 'company', question: 'Which practitioner, medical scheme or organisation is involved? Share its public name only.' },
      { key: 'issue', question: 'Briefly describe the issue and what response you have already received. Leave out patient numbers and medical record identifiers.' },
      { key: 'dates', question: 'When did this happen, and is there a response or appeal deadline?' },
      { key: 'outcome', question: 'What do you want to happen next: verify registration, request reasons, prepare a complaint or identify the government office responsible?' }
    ],
    officialUrl: 'https://www.hpcsa.co.za/',
    prompt: 'I can help identify the right government office responsible for health and organise the information for a complaint or registration check. Is this about a health professional or a medical scheme? Do not share medical record numbers, ID numbers or sensitive clinical details.',
    checklist: ['Name and type of practitioner, scheme or organisation', 'Plain-language issue and dates', 'Copies of relevant correspondence with personal details removed', 'Any deadline stated in a notice', 'The specific action or response you are requesting'],
    nextStep: 'Health professional registration and complaints may be handled by different government government bodys. Verify the government office responsible and current process on its official website. This guide does not provide a diagnosis or medical/legal advice.'
  },
  LEGAL: {
    steps: [
      { key: 'matter', question: 'What is the matter about: a contract, family matter, debt, eviction, court papers, business dispute or something else?' },
      { key: 'location', question: 'Which town or province is the matter connected to?' },
      { key: 'stage', question: 'Is this an early enquiry, a formal demand, an existing case or court documents already received?' },
      { key: 'dates', question: 'Are there any court dates or response deadlines? Give dates only.' },
      { key: 'documents', question: 'What papers or records do you have? Describe them without sharing identity numbers, account details or private information.' },
      { key: 'support', question: 'Do you need help finding a legal practitioner, locating legal aid or organising a document pack?' }
    ],
    officialUrl: 'https://www.lpc.org.za/',
    prompt: 'I can help organise the facts and identify an appropriate South African legal-support route. I am not a lawyer and cannot advise on your legal rights or represent you. Tell me the matter type, location and any deadlines. Do not share confidential or identifying details.',
    checklist: ['Matter type and location', 'Short dated chronology of events', 'Current stage and any court or response deadlines', 'Relevant documents with private details covered', 'Whether you need Legal Aid or a qualified lawyer'],
    nextStep: 'Verify practitioner status through the Legal Practice Council and check Legal Aid South Africa whether you qualify where relevant. If court papers or a deadline are involved, seek qualified legal assistance promptly; this preparation does not file papers or extend deadlines.'
  }

  ,
  MUNICIPAL: {
    steps: [
      { key: 'municipality', question: 'Which municipality and town is this about?' },
      { key: 'service', question: 'Is the issue about water, electricity, rates, refuse, billing, valuation, traffic fines, help with bills if you cannot afford them or another service?' },
      { key: 'issue', question: 'What happened, and when did it start? Do not share account numbers, meter numbers or identity numbers.' },
      { key: 'notice', question: 'Have you received a bill, disconnection notice, valuation notice or complaint response? Summarise it without reference numbers.' },
      { key: 'history', question: 'Have you already complained to the municipality? If yes, when and what response did you receive?' },
      { key: 'outcome', question: 'What outcome do you want: correction, investigation, refund, reconnection, payment arrangement, objection or escalation?' }
    ],
    officialUrl: 'https://www.gov.za/about-government/government-system/local-government',
    prompt: 'I can organise a information for a municipal complaint or objection. Tell me the municipality, service, what happened and the outcome you want. Do not send account numbers, ID numbers, meter access codes or banking details.',
    checklist: ['Municipality and service category', 'Dated timeline and a clear description of the problem', 'Relevant bill or notice with account and personal numbers removed', 'Previous complaint dates and responses', 'Amounts in dispute and the outcome requested'],
    nextStep: 'Municipal processes and escalation channels differ by municipality. Verify the current portal, objection period and complaint route with the relevant municipality before filing. No complaint, payment or account change is made by this preparation guide.'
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
    prompt: 'I can identify the likely South African government office that handles the licence and prepare a checklist. Tell me the licence type, province, applicant type and whether this is a new application or renewal. Do not send ID numbers, licence numbers, passwords or payment details.',
    checklist: ['Exact licence or approval type', 'Province and responsible authority, if known', 'Applicant type and application stage', 'Relevant notice and any deadline, with identifiers removed', 'List of supporting documents already available'],
    nextStep: 'Licensing authorities and requirements differ by licence type and province. Verify the responsible authority, current forms, fees and appointment process on its official channel before applying. This guide does not issue, renew or amend a licence.'
  },
  BUSINESS_REGULATORY: {
    steps: [
      { key: 'registration', question: 'What do you need: a construction-business rating from the Construction Industry Development Board (CIDB), private security registration with the Private Security Industry Regulatory Authority (PSIRA), non-profit registration, a liquor licence, skills-training approval, standards certification from the South African Bureau of Standards (SABS), or another business approval?' },
      { key: 'entity', question: 'Who is applying: an individual running a business, a registered company, a non-profit or a person?' },
      { key: 'province', question: 'Which province will the business operate in?' },
      { key: 'stage', question: 'Is this a new application, renewal, upgrade, compliance return or response to a notice?' },
      { key: 'readiness', question: 'Which supporting items do you already have: company documents, tax status, premises details, qualifications, insurance or financial statements? Answer by document type only.' },
      { key: 'deadline', question: 'Is there a tender closing date, renewal date or government office deadline? Give the date only.' }
    ],
    officialUrl: 'https://www.gov.za/services',
    prompt: 'I can organise the requirements for a South African business registration or government approval. Tell me the approval type, type of organisation, province and application stage. Do not share director ID numbers, tax passwords, bank details or confidential records.',
    checklist: ['Exact government office, licence or approval required', 'Entity type and province of operation', 'Company and tax compliance status (yes/no only)', 'Relevant premises, qualifications, insurance or financial documents', 'Renewal, tender or government office deadlines'],
    nextStep: 'Requirements differ between the government office for construction businesses, government office for private security businesses, liquor authorities and skills-training bodies. Verify the current checklist, fees and submission route with the government office responsible. This guide prepares information only and does not grant approval or registration.'
  }

  ,
  AGRICULTURE: {
    steps: [
      { key: 'activity', question: 'What is the farming activity: crops, livestock, processing, export, farm infrastructure, grant funding or water use?' },
      { key: 'province', question: 'Which province and municipality is the farm in?' },
      { key: 'applicant', question: 'Are you an individual farmer, company, cooperative or emerging farmer?' },
      { key: 'land', question: 'Do you own, lease or use communal/traditional land? Do not share title-deed or identity numbers.' },
      { key: 'support', question: 'What support or approval do you need: grant, permission to use water, export papers showing that plants and produce meet health requirements, livestock registration or another service?' },
      { key: 'stage', question: 'Is this a new application, renewal, compliance issue or response to a notice? Give any deadline date only.' }
    ],
    officialUrl: 'https://www.dalrrd.gov.za/',
    prompt: 'I can organise a South African agriculture support or approval checklist. Tell me your farming activity, province, applicant type and the approval or support you need. Do not send ID numbers, bank details, passwords or title-deed references.',
    checklist: ['Farming activity and province', 'Applicant type and land-use arrangement', 'Exact grant, permit, water-use or export requirement', 'Relevant production, business or land-use documents by type only', 'Any government office notice or application deadline'],
    nextStep: 'Agricultural grants, permission to use water, export requirements and provincial support each have different requirements and government offices. Check the current programme, forms and dates with the Department of Agriculture or the relevant government office. This guide does not approve funding or issue permits.'
  },
  PROPERTY_RENTALS: {
    steps: [
      { key: 'role', question: 'Are you the property owner, managing agent, tenant or an authorised representative?' },
      { key: 'property', question: 'Which town or municipality is the property in, and is it residential or commercial?' },
      { key: 'task', question: 'What do you need: manage rent records, prepare a lease pack, handle maintenance, bring a new tenant in or check an agent/property-practitioner requirement?' },
      { key: 'status', question: 'Is this a new tenancy, an existing tenancy or a property-management process already under way?' },
      { key: 'records', question: 'Which records do you have: signed lease, inspection report, maintenance log, payment ledger or correspondence? Do not share tenant ID numbers, bank details or screening reports.' },
      { key: 'outcome', question: 'What should be prepared next: a document checklist, maintenance process, rent payment record or referral to the government office responsible?' }
    ],
    officialUrl: 'https://theppra.org.za/',
    prompt: 'I can help organise property-management information and documents. Tell me your role, property location and what you need help with. Do not send tenant identity documents, bank details, credit reports or private screening information.',
    checklist: ['Your role and property location', 'Residential or commercial property and stage of the rental agreement', 'Lease, inspection and maintenance records by document type', 'A rent payment record with personal and banking details removed', 'The specific workflow or government office question to resolve'],
    nextStep: 'Property agent registration and rental complaints are handled separately. Verify the applicable requirements with the Property Practitioners Regulatory Authority (PPRA) or the relevant provincial Rental Housing Tribunal. This guide does not collect rent, screen tenants or make legal determinations.'
  }

  ,
  FINANCIAL_REFERRALS: {
    steps: [
      { key: 'service', question: 'Is this about insurance, funeral cover, credit, a loan, a financial adviser, a policy complaint or verifying a financial services company?' },
      { key: 'company', question: 'What is the company or product name? Share its public name only.' },
      { key: 'registration', question: 'Do you have the company's registration number with the Financial Sector Conduct Authority (FSCA), if known? Share only the public registration number, never account or policy numbers.' },
      { key: 'issue', question: 'What do you need: check that the company has permission to offer the service, understand its information document, prepare a complaint or find the right independent office that handles complaints?' },
      { key: 'history', question: 'Have you already contacted the company or received a written response? Summarise it without personal or financial identifiers.' },
      { key: 'outcome', question: 'What would you like prepared next: a checklist, questions for the company or a complaint evidence pack?' }
    ],
    officialUrl: 'https://www.fsca.co.za/',
    prompt: 'I can help you verify a South African financial services company and organise questions or a complaint. I do not recommend loans, insurance or investments. Share only public company details; never send account numbers, policy numbers, ID numbers, passwords or banking details.',
    checklist: ['Company and product names', 'Public company registration details, if available', 'Relevant disclosure, quote or policy wording with personal data removed', 'Dated summary of the issue and company's response', 'Questions or complaint outcome you want to raise'],
    nextStep: 'Check the company and the financial services it is allowed to offer on the Financial Sector Conduct Authority (FSCA) website. The right independent office that handles complaints depends on the product and complaint type. Verify the current route before submitting anything. This guide does not assess suitability, recommend a product, arrange credit or handle money.'
  }

  ,
  STOKVEL: {
    steps: [
      { key: 'group', question: 'What type of stokvel is this: savings, grocery, burial, investment, rotating payout or another group?' },
      { key: 'role', question: 'Are you the chairperson, treasurer, secretary, member or someone setting up the group?' },
      { key: 'rules', question: 'Does the group already have a written group rules (sometimes called a constitution) covering contributions, meetings, payouts and missed payments?' },
      { key: 'records', question: 'What records exist: member register, meeting minutes, contribution record, bank statements or payout schedule? Do not share member names, account numbers or bank statements here.' },
      { key: 'issue', question: 'Are you setting up the group, improving recordkeeping, preparing a meeting, resolving a dispute or reviewing group rules?' },
      { key: 'outcome', question: 'What should I prepare: a constitution outline, meeting agenda, contribution record template, payout schedule or dispute record?' }
    ],
    officialUrl: 'https://www.fsca.co.za/',
    prompt: 'I can help organise stokvel rules, meeting records and contribution tracking templates. I do not hold, transfer, collect or distribute members’ money. Tell me the group type, your role and what document or process you need. Do not share members’ ID numbers or bank details.',
    checklist: ['Group type, purpose and member roles', 'Written rules for contributions, missed payments, meetings and payouts', 'Member register stored securely by the group', 'Contribution and payout records checked against bank records by the members allowed to do so', 'Meeting minutes and a documented dispute process'],
    nextStep: 'Keep financial records under the group’s own rules agreed by the group and require clear approval rules for withdrawals and payouts. If the group uses a financial services company or investment product, verify the company and the services it is allowed to offer through the relevant official government body. This guide creates administration material only; it never handles or controls stokvel funds.'
  },
  ACCOMMODATION_BOOKING: {
    steps: [
      { key: 'destination', question: 'Where do you need to stay? Give the town, suburb or area.' },
      { key: 'dates', question: 'What are your check-in and check-out dates?' },
      { key: 'guests', question: 'How many adults and children will stay? Give children’s ages only if relevant.' },
      { key: 'budget', question: 'What is your total budget for the stay, and which currency?' },
      { key: 'requirements', question: 'What matters most: private bathroom, parking, breakfast, accessibility, family-friendly space, or another requirement?' },
      { key: 'company', question: 'Do you have a preferred hotel or booking website, or should I help you compare options?' }
    ],
    officialUrl: 'https://www.southafrica.net/',
    prompt: 'I can organise your accommodation needs and help compare real options when I can check a live booking website. Tell me the area, dates, guests and total budget. Never send card details, passwords or one-time codes in chat.',
    checklist: ['Destination and preferred area', 'Check-in and check-out dates', 'Number of guests and room requirements', 'Total budget including taxes and fees', 'Cancellation/refund terms, exact address and recent independent reviews to verify before paying'],
    nextStep: 'I can't check current room availability or book a room from here yet. Confirm the property, exact dates, total price, taxes, cancellation terms and payment destination directly on the company’s official platform before paying. No room has been reserved and no payment has been made.'
  },
  SUBSCRIPTIONS: {
    steps: [
      { key: 'company', question: 'Which company provides the service: your internet company, mobile network, gym or another company? Give the public company name only.' },
      { key: 'service', question: 'What service or package do you want to cancel? Do not send an account number, ID number, password or one-time code.' },
      { key: 'contract', question: 'Is this month-to-month or a fixed-term contract? If fixed-term, when did it start and what end date is shown on your agreement, if known?' },
      { key: 'reason', question: 'Why are you cancelling: moving, price, poor service, duplicate service or another reason?' },
      { key: 'notice', question: 'Have you already given notice or contacted the company? If yes, when and what response did you receive?' },
      { key: 'outcome', question: 'When should the cancellation take effect, and do you want a final-bill check or a written cancellation confirmation?' }
    ],
    officialUrl: 'https://www.gov.za/',
    prompt: 'I can prepare a clear cancellation request and checklist for your company. Tell me the company, service, contract type and reason. Do not send account numbers, ID numbers, passwords, one-time codes or banking details.',
    checklist: ['Company and exact service name', 'Contract type and relevant start/end dates', 'Cancellation reason and requested effective date', 'Notice already given and company's response', 'Request for written cancellation confirmation and final-bill breakdown'],
    nextStep: 'Cancellation terms and notice periods depend on the contract and applicable consumer law. Send the request through the company's official cancellation page or customer service, and keep its reply. Check any final bill and ask the company to confirm in writing that recurring billing has stopped. This guide does not access your account, cancel the service or stop a debit order.'
  }

});

export function getHeavyweightGuide(destinationId) {
  return HEAVYWEIGHT_GUIDES[destinationId] || null;
}
