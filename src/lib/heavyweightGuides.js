/**
 * Deterministic, source-backed intake guides for South African heavyweight destinations.
 * These guides prepare users; they do not claim provider access or submit transactions.
 */
export const HEAVYWEIGHT_GUIDES = Object.freeze({
  WORK_ASSISTANT: {
    steps: [
      { key: 'workOutcome', question: 'What do you want mrAI to organise or get done for your work or business?' },
      { key: 'workContext', question: 'Is this for your own work, a business, a team, a client or a project?' },
      { key: 'systems', question: 'Which tools or services should be involved: WhatsApp, Google Drive, Gmail, Calendar, documents, or something else?' },
      { key: 'authority', question: 'What may mrAI prepare only, and what actions would need your separate approval before anything is changed or sent?' },
      { key: 'success', question: 'What would a successful result look like, and when do you need it?' }
    ],
    officialUrl: 'https://support.google.com/',
    prompt: 'Tell me the work or business outcome you want. I will first map the tasks, tools and permissions. Nothing will be sent, shared, scheduled or changed without the required specific approval.',
    checklist: ['Desired outcome and deadline', 'Whether this is personal work, a business, a team, a client or a project', 'Tools and services you explicitly want connected', 'What mrAI may prepare versus actions requiring separate approval', 'People, dependencies and constraints relevant to the work'],
    nextStep: 'mrAI can organise a work plan and prepare supported actions. External services must be connected with the permissions they require, and each consequential action needs its own approval. This intake does not itself create projects, assign people, send messages or change external records.'
  },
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
      { key: 'grantType', question: 'Which grant is this about: SRD, older persons, disability, child support or another grant?' },
      { key: 'requestType', question: 'Is this a new application, status check, review, reconsideration or appeal?' },
      { key: 'province', question: 'Which province are you in?' },
      { key: 'notice', question: 'Have you received a SASSA message or decision notice? Summarise it without names, ID numbers or reference numbers.' }
    ],
    officialUrl: 'https://services.sassa.gov.za/portal/r/sassa/sassa/home',
    prompt: 'Which grant do you need help with: SRD, older persons, disability, child support or another grant? Is this a new application, status check, review or appeal? Do not send your ID number, OTP, bank details or documents in this chat.',
    checklist: ['Grant type and whether application, status, review or appeal', 'Any notice or message received (remove personal numbers)', 'Relevant supporting documents for the grant type; official SASSA may request identity and financial evidence'],
    nextStep: 'Use the official SASSA Services Portal. For identity verification, continue only on SASSA’s official channel.'
  },
  NSFAS: {
    steps: [
      { key: 'issue', question: 'What is happening with your NSFAS: application outcome, missing allowance, accommodation payment, appeal, academic progression or something else?' },
      { key: 'academicYear', question: 'Which academic year does this concern?' },
      { key: 'institution', question: 'Which university or college are you registered at?' },
      { key: 'notice', question: 'Have you received a myNSFAS status or decision message? Summarise the wording without names, ID numbers or reference numbers.' },
      { key: 'outcome', question: 'What would you like to happen next: understand a status, prepare an appeal draft, follow up a payment or organise a query for your institution?' }
    ],
    officialUrl: 'https://www.nsfas.org.za/',
    prompt: 'I can help organise your NSFAS issue and prepare a checklist or draft from your answers. Tell me the issue, academic year and institution. Do not send your ID number, password, OTP, bank details or student number here.',
    checklist: ['Issue type and academic year', 'University or TVET college', 'Redacted myNSFAS status or decision wording', 'Relevant dates and supporting documents, with personal identifiers removed', 'The outcome you are asking NSFAS or your institution to consider'],
    nextStep: 'Use the official NSFAS website and your myNSFAS account to verify current requirements, appeal eligibility, deadlines and submission steps. mrAI does not decide funding eligibility, access your account or submit an appeal. Keep a copy of anything you submit and its official acknowledgement.'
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
    nextStep: 'Use SARS eFiling or the official SARS website for account-specific actions and submissions.'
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
    nextStep: 'Use CIPC BizPortal or eServices for current filings. CIPC APIVerse currently documents a read-only Companies API; its Filing API is marked Coming Soon. mrAI must use an authorised filing channel and must not claim a filing is lodged until CIPC confirms it.'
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
    nextStep: 'Use the National Treasury eTenders portal to verify the live notice, closing date, documents and amendments before preparing a bid.'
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
    nextStep: 'Check the CCMA website for the current referral form, jurisdiction rules and time limits. Many disputes have strict referral deadlines; verify the applicable deadline promptly. This preparation is not a legal finding or a filed referral. No referral is filed here; your explicit approval is required before lodging anything through an authorised channel.'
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
    nextStep: 'Practitioner registration and professional complaints may fall under different statutory bodies. Verify the correct regulator and current process on its official website. This guide does not provide a diagnosis or medical/legal advice.'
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
    nextStep: 'Verify practitioner status through the Legal Practice Council and check Legal Aid South Africa eligibility where relevant. If court papers or a deadline are involved, seek qualified legal assistance promptly; this preparation does not file papers or extend deadlines.'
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
    prompt: 'I can identify the likely South African licensing route and prepare a checklist. Tell me the licence type, province, applicant type and whether this is a new application or renewal. Do not send ID numbers, licence numbers, passwords or payment details.',
    checklist: ['Exact licence or approval type', 'Province and responsible authority, if known', 'Applicant type and application stage', 'Relevant notice and any deadline, with identifiers removed', 'List of supporting documents already available'],
    nextStep: 'Licensing authorities and requirements differ by licence type and province. Verify the responsible authority, current forms, fees and appointment process on its official channel before applying. This guide does not issue, renew or amend a licence.'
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
    nextStep: 'Requirements differ significantly between regulators such as CIDB, PSIRA, liquor authorities, SETAs and QCTO. Verify the current checklist, fees and submission route with the responsible regulator. This guide prepares information only and does not grant accreditation or registration.'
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
    nextStep: 'Agricultural grants, water-use authorisations, export controls and provincial support have different responsible authorities and eligibility rules. Verify the current programme, forms, dates and responsible office with DALRRD or the relevant authority. This guide does not approve funding or issue permits.'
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
    nextStep: 'Property-practitioner registration and rental-dispute processes are separate matters. Verify the applicable requirements with the Property Practitioners Regulatory Authority or the relevant provincial Rental Housing Tribunal. This guide does not collect rent, screen tenants or make legal determinations.'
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
    nextStep: 'Check the provider and the scope of its authorisation using the FSCA official channels. The correct ombud depends on the product and complaint type. Verify the current route before submitting anything. This guide does not assess suitability, recommend a product, arrange credit or handle money.'
  }

  ,
  PAYMENTS: {
    steps: [
      { key: 'paymentPurpose', question: 'What are you trying to do: pay a bill, pay a person or business, request money, make a cross-border transfer, or check a payment?' },
      { key: 'payee', question: 'Who is the named recipient or service provider? Give the public business or organisation name only. Do not send account or card numbers.' },
      { key: 'amount', question: 'What amount and currency are involved? If you do not know yet, say not sure.' },
      { key: 'reference', question: 'Is there an invoice or bill reference? Share only the non-sensitive reference printed on the bill, not an account number, ID number or banking detail.' },
      { key: 'paymentChannel', question: 'Which bank or payment provider do you intend to use, if any? For example, your own banking app, PayShap, PayFast or Paystack.' },
      { key: 'verification', question: 'Have you independently confirmed the recipient and payment details using a trusted source, separate from the message requesting payment? Reply yes, no or not sure.' }
    ],
    officialUrl: 'https://www.resbank.co.za/',
    prompt: 'I can organise the details and prepare a payment checklist. I cannot move money or confirm that a bill or recipient is legitimate. Never share card numbers, CVV, PINs, passwords, OTPs or full bank-account details in WhatsApp.',
    checklist: ['Payment purpose and named recipient', 'Amount and currency', 'Non-sensitive invoice or bill reference, if applicable', 'Payment channel you intend to use', 'Recipient and payment details independently verified through a trusted channel'],
    nextStep: 'No payment has been initiated, authorised or made. Pay only through your own bank or the payment provider’s official app or website after independently verifying the recipient, amount and reference. Never act on changed bank details received only by email or WhatsApp. mrAI does not hold customer funds, collect banking credentials, provide investment or credit recommendations, or claim a payment succeeded without provider-confirmed evidence.'
  },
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
    nextStep: 'Keep financial records under the group’s own authorised controls and require clear approval rules for withdrawals and payouts. If the group uses a financial-services provider or investment product, verify the provider and its authorisation through the relevant official regulator. This guide creates administration material only; it never handles or controls stokvel funds.'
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
    nextStep: 'Live property availability and booking are not connected. No accommodation provider is connected for live availability or booking in this journey. Confirm the property, exact dates, total price, taxes, cancellation terms and payment destination directly on the provider’s official platform before paying. No room has been reserved and no payment has been made.'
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
    nextStep: 'Cancellation terms and notice periods depend on the contract and applicable consumer law. Send the prepared request through the provider’s verified official cancellation channel and keep its acknowledgement. Check any final bill and ask the provider to confirm in writing that recurring billing has stopped. This guide does not access your account, cancel the service or stop a debit order.'
  },
  EDUCATION_APPLICATIONS: {
    steps: [
      { key: 'pathway', question: 'What are you applying for: a school place, university, TVET college, skills programme, adult learning or another course?' },
      { key: 'learnerStage', question: 'What is your current stage: school learner, Grade 12, already matriculated, adult returning to study or international applicant?' },
      { key: 'institution', question: 'Which school, college or institution are you interested in? Give its public name only, or say you need help choosing.' },
      { key: 'programme', question: 'Which grade, course, qualification or field of study are you applying for?' },
      { key: 'location', question: 'Which province or town should we use to identify the correct official application route?' },
      { key: 'intake', question: 'When do you want to start, and have you already applied or received a response? Give the year or term and summarise any response without personal reference numbers.' },
      { key: 'readiness', question: 'What supporting information do you already have: latest results, previous qualifications, proof of residence or other documents? Do not send ID/passport numbers, passwords or document images here.' }
    ],
    officialUrl: 'https://www.education.gov.za/FurtherStudies/Howtoapply.aspx',
    prompt: 'I can organise your education application requirements and identify the correct official route. Tell me whether this is for a school, university, TVET college, skills programme or adult learning. Do not send ID or passport numbers, passwords, student numbers or payment details.',
    checklist: ['Education pathway, institution and intended grade/course', 'Province or town and intended intake year/term', 'Current entry requirements and closing dates checked directly with the institution or provincial education department', 'Relevant results and prior qualifications, kept ready for the official application channel', 'Application acknowledgement and any response, with personal identifiers removed', 'Funding needs checked separately through the official funding provider; NSFAS is a separate process'],
    nextStep: 'Application routes differ. School placement is handled through the relevant provincial education department or school. University applicants must verify the institution’s own requirements and apply through its official channel; some KwaZulu-Natal institutions use the Central Applications Office (CAO). TVET applicants should confirm the route directly with the college. Check current dates, fees, entry requirements and programme availability on the official provider site. International applicants must verify study-permit and qualification-evaluation requirements. This guide does not decide admission or funding eligibility, submit an application, or guarantee a place.'
  },
  MARKETPLACE_SELL: {
    steps: [
      { key: 'item', question: 'What item are you selling? Include the make, model or useful identifying details.' },
      { key: 'condition', question: 'What condition is it in, and are there any faults or missing parts?' },
      { key: 'price', question: 'What price are you asking, in rand? You can say negotiable.' },
      { key: 'location', question: 'Which town or suburb is the item in?' },
      { key: 'photos', question: 'Can you provide clear photos of the item when a listing service becomes available? Do not send identity documents or private account details.' }
    ],
    officialUrl: null,
    providerPending: true,
    prompt: 'I can prepare your item details for a marketplace listing. The live marketplace listing service is not connected yet, so your item will not be published or offered for sale by mrAI.',
    checklist: ['Item description and identifying details', 'Honest condition and disclosed faults', 'Asking price in rand', 'Town or suburb', 'Clear item photos ready for the listing service'],
    nextStep: 'Your seller listing draft can be prepared and saved. It is not published, no buyer has been contacted, and no payment or handover is arranged. A live listing and safe transaction flow require a connected marketplace service.'
  },
  MARKETPLACE_BUY: {
    steps: [
      { key: 'item', question: 'What used item are you looking for? Include the make, model or important specifications.' },
      { key: 'condition', question: 'What condition would you accept, and are there any faults you would not accept?' },
      { key: 'budget', question: 'What is your maximum budget in rand?' },
      { key: 'location', question: 'Which town or suburb should the search cover, and how far are you willing to travel?' },
      { key: 'requirements', question: 'What else matters: preferred brands, size, age, proof of ownership or other requirements?' }
    ],
    officialUrl: null,
    providerPending: true,
    prompt: 'I can prepare your used-item search request. Live marketplace listings and seller contact are not connected yet, so I cannot show verified available stock or arrange a purchase.',
    checklist: ['Item and required specifications', 'Acceptable condition and exclusions', 'Maximum budget in rand', 'Search area and travel range', 'Other buyer requirements'],
    nextStep: 'Your buyer request can be prepared and saved. No live listings have been searched or verified, no seller has been contacted, and no payment or collection is arranged until a marketplace service is connected.'
  },
  COURIER_DELIVERY: {
    steps: [
      { key: 'item', question: 'What exactly needs to be collected and delivered?' },
      { key: 'pickup', question: 'What is the full collection address, including business or contact name if relevant?' },
      { key: 'dropoff', question: 'What is the full delivery address and who should receive it?' },
      { key: 'timing', question: 'When should it be collected or delivered? Give a date and preferred time window.' },
      { key: 'sizeWeight', question: 'What are the approximate dimensions and weight, and how many parcels are there?' },
      { key: 'handling', question: 'Are there any handling requirements, access instructions or delivery notes?' }
    ],
    officialUrl: null,
    providerPending: true,
    prompt: 'I can prepare the delivery request and keep its details safely in your mrAI task. A courier provider is not connected yet, so I cannot quote, take payment, book collection or provide live tracking.',
    checklist: ['Item description and parcel count', 'Collection address and contact', 'Delivery address and recipient', 'Requested collection/delivery date and time window', 'Parcel dimensions and weight', 'Handling and access instructions'],
    nextStep: 'Your delivery request can be prepared and saved. No courier provider is connected yet, so this is not a quote or booking. mrAI will not collect payment, promise collection, dispatch a courier or claim tracking is available until an authorised provider is connected and the full payment-and-booking flow is verified.'
  },
  GOVERNMENT_NAVIGATION: {
    steps: [
      { key: 'serviceNeed', question: 'What are you trying to get done with government? Describe the problem or outcome in your own words. You do not need to know the department.' },
      { key: 'location', question: 'Which town, province or municipality is involved? If it is a national service, say national.' },
      { key: 'requestType', question: 'What do you need: a new application, information, a status check, a correction, a complaint, an appointment or something else?' },
      { key: 'history', question: 'Have you already contacted a department or received a notice? Summarise what happened without sharing ID numbers, account numbers, OTPs or reference numbers.' }
    ],
    officialUrl: 'https://www.gov.za/services',
    prompt: 'Tell me what you need to get done with government in your own words. You do not need to know which department is responsible. Do not share ID numbers, account numbers, passwords, OTPs or reference numbers.',
    checklist: ['Plain-language description of the service or problem', 'Town, province or municipality, where relevant', 'Type of request and any important date', 'Any notice or previous response summarised without personal identifiers', 'Correct official department and application channel confirmed before sharing documents or making payment'],
    nextStep: 'The South African Government Services directory is the official starting point for finding services. If the description clearly matches a supported destination, mrAI will suggest that destination; otherwise use the official services directory and government contact directory to identify the responsible department. Confirm current requirements and deadlines with the department. This preparation does not access an account, submit an application, make a complaint, determine eligibility or guarantee a response.'
  },

});

export function getHeavyweightGuide(destinationId) {
  return HEAVYWEIGHT_GUIDES[destinationId] || null;
}
