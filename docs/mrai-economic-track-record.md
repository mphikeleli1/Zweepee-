# mrAI Economic Track Record

## Purpose

The Economic Track Record helps a person build a portable history of real economic activity, including activity that may not appear in a conventional payslip or bank statement. It is designed to include informal-market participants without treating informal activity as inferior.

Examples include airtime and data purchases, rent and utility payments, work completed, invoices paid, business sales, income received and stokvel contributions.

## Evidence rules

- Every record belongs to one authenticated person and is stored in the encrypted personal memory vault.
- Source type is supplied by a trusted mrAI integration or explicitly labelled as user-declared. A message cannot declare itself provider-verified.
- Keep event type, amount, currency, date, counterparty where appropriate, source reference and evidence status.
- A purchase is evidence of a purchase, not proof of income. Airtime spending is not proof of repayment ability.
- Rent or invoice payment timing counts as payment evidence only when the source confirms both the due date and paid date.
- Uploaded documents are labelled as supplied documents until their contents and provenance are checked.
- Corrections must preserve the original source and record an audit trail; never silently rewrite a provider-confirmed fact.

## Scoring rule

The first release produces an evidence profile, not a home-made credit score. It reports activity counts, month-by-month activity, totals by currency, source quality and verified on-time/late payment evidence. User-declared, document-supplied and provider-confirmed evidence are counted separately. It does not infer earnings from spending or rank people.

A future score must be developed with a qualified, lawful scoring partner, tested for accuracy and unfair bias, explained to the person, and used only with the person's explicit permission. A partner such as Notto may be assessed; no partnership or provider connection is implied by this document.

## Current implementation status

The domain validation and evidence-summary module is implemented with tests and stores structured event details inside the encrypted personal memory record. Users can also tell mrAI about their own economic activity in WhatsApp; these entries are labelled user-declared, never provider-verified. Verified paid mrAI food orders are written to the economic activity history. The WhatsApp intent gate now recognises economic activity and can capture user-declared airtime/data purchases, rent, utilities, income received, work completed, business sales and stokvel contributions when the user clearly states them. These records are explicitly labelled as user-declared. Automatic airtime, rent, utility, income and wider business-event integrations, user-facing WhatsApp controls, score validation, portability/export and production rollout are not yet implemented.
