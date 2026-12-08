/**
 * Deterministic, source-backed intake guides for South African heavyweight destinations.
 * These guides prepare users; they do not claim provider access or submit transactions.
 */
export const HEAVYWEIGHT_GUIDES = Object.freeze({
  HOME_AFFAIRS: {
    officialUrl: 'https://myhomeaffairsonline.dha.gov.za/',
    prompt: 'Is this for a visa or permit, passport, smart ID, birth certificate, paternity/record amendment, marriage or death registration, or another DHA service? Tell me your town or province and whether this is a first application, renewal or correction. Do not send ID, passport or certificate numbers here.',
    checklist: ['Service required and whether first application, renewal or correction', 'Town/province and preferred service location', 'Relevant original supporting documents to take to the official channel'],
    nextStep: 'Use the official My Home Affairs Online portal to check available services and appointment options.'
  },
  SASSA: {
    officialUrl: 'https://services.sassa.gov.za/portal/r/sassa/sassa/home',
    prompt: 'Which grant do you need help with: SRD, older persons, disability, child support or another grant? Is this a new application, status check, review or appeal? Do not send your ID number, OTP, bank details or documents in this chat.',
    checklist: ['Grant type and whether application, status, review or appeal', 'Any notice or message received (remove personal numbers)', 'Relevant supporting documents for the grant type; official SASSA may request identity and financial evidence'],
    nextStep: 'Use the official SASSA Services Portal. For identity verification, continue only on SASSA’s official channel.'
  },
  SARS: {
    officialUrl: 'https://www.sars.gov.za/',
    prompt: 'Is this personal tax, company tax, VAT/PAYE, tax compliance, eFiling access or customs/imports? Tell me the tax period or transaction type and what notice/error you received. Never share your password, OTP, tax reference or banking details here.',
    checklist: ['Tax type and relevant tax year/period', 'Plain-language description of the issue and any deadline', 'Redacted SARS notice or error wording', 'Whether you can access your own SARS eFiling account'],
    nextStep: 'Use SARS eFiling or the official SARS website for account-specific actions and submissions.'
  },
  CIPC: {
    officialUrl: 'https://www.cipc.co.za/',
    prompt: 'Is this company registration, annual returns, beneficial ownership, director changes, company status or deregistration/reinstatement? Tell me the company type and the task. Do not send director ID numbers, customer codes, passwords or payment details.',
    checklist: ['Company type and requested CIPC task', 'Whether the company is active, in deregistration or deregistered (if known)', 'Relevant filing period and any CIPC notice', 'Existing documents available, with personal identifiers removed'],
    nextStep: 'CIPC filings are completed through its official electronic platforms; I can prepare a checklist, but cannot lodge the filing from this chat.'
  },
  MUNICIPAL: {
    officialUrl: 'https://www.gov.za/about-government/government-system/local-government',
    prompt: 'Which municipality and service is involved: water, electricity, rates, billing, valuation objection, traffic fine, indigent support or another issue? Tell me what happened, when, and the outcome you want. Do not send account numbers, ID numbers or meter credentials.',
    checklist: ['Municipality and service category', 'Dates, amounts in dispute (if relevant) and a short timeline', 'Redacted bill, notice or reference wording', 'Previous complaint reference and response, if any'],
    nextStep: 'The correct municipal portal and escalation route depend on the municipality; I will identify the official route from the details you provide.'
  },
  TENDERS: {
    officialUrl: 'https://www.etenders.gov.za/',
    prompt: 'Are you looking for tenders, checking eligibility, preparing a bid or registering as a supplier? Tell me your province, goods/services category and business size/type. Do not send tax passwords, bank details or director ID numbers.',
    checklist: ['Goods/services category and delivery province', 'Business registration and CSD status (yes/no only)', 'Relevant capability, experience and certifications', 'Tender reference and closing date, if you already have one'],
    nextStep: 'Use the National Treasury eTenders portal to verify the live notice, closing date, documents and amendments before preparing a bid.'
  }
});

export function getHeavyweightGuide(destinationId) {
  return HEAVYWEIGHT_GUIDES[destinationId] || null;
}
