/**
 * Public procurement intent contracts for Core 2.0.
 * This is domain configuration only; no phrase matching or provider calls.
 */
export const TENDER_INTENT_STEPS = Object.freeze({
  PUBLIC_TENDER_DISCOVERY: Object.freeze([
    { key: 'work_scope', question: 'What goods, services or work are you looking to supply?' },
    { key: 'operating_location', question: 'Which province or areas can your business serve?' },
    { key: 'industry_category', question: 'Which industry or procurement category best describes your business?' }
  ]),
  PUBLIC_TENDER_BID_PREPARATION: Object.freeze([
    { key: 'tender_reference', question: 'Which tender reference or official listing are you preparing a bid for?' },
    { key: 'business_name', question: 'What is the registered business name that will submit the bid?' },
    { key: 'bid_scope', question: 'Which part of the tender scope are you intending to bid for?' },
    { key: 'supplier_csd_status', question: 'Is your business registered on the Central Supplier Database (CSD)?', allowedValues: ['YES', 'NO', 'NOT_SURE'] },
    { key: 'supplier_tax_status', question: 'Do you currently have valid tax-compliance evidence for this business?', allowedValues: ['YES', 'NO', 'NOT_SURE'] },
    { key: 'supplier_bbbee_status', question: 'Does your business have a current B-BBEE certificate or affidavit?', allowedValues: ['YES', 'NO', 'NOT_SURE'] },
    { key: 'supplier_industry_certification_status', question: 'Does your business hold any industry-specific certification relevant to this tender?', allowedValues: ['YES', 'NO', 'NOT_SURE'] }
  ]),
  PUBLIC_TENDER_STATUS: Object.freeze([
    { key: 'tender_reference', question: 'What is the tender reference number?' },
    { key: 'procuring_entity', question: 'Which department or organisation issued it?' }
  ])
});

export function isTenderIntent(intent) {
  return Object.prototype.hasOwnProperty.call(TENDER_INTENT_STEPS, intent);
}
