# South African trade authority verification

## Purpose

mrAI is a marketplace and evidence-routing layer, not a verification agency or certification body. This registry identifies the competent source and supported verification route for selected South African trades. It does not itself verify a person.

## Current authority map

| Trade scope | Authority | Current route represented in code | Important limit |
|---|---|---|---|
| Gas practitioners | SAQCC Gas | Public official practitioner register; issuer confirmation | Registration scope must match the actual gas type/work and be current. |
| Plumbing | Plumbing Industry Registration Board (PIRB) | Public plumber verification and listed-company directory; issuer confirmation | Registration designation matters. Only a PIRB Licensed Plumber may issue PIRB plumbing CoCs. |
| Electrical installation contractors | Department of Employment and Labour | Direct issuer confirmation | The Department says it is mandated to register electrical contractors. No public API is assumed. |
| Specified construction management professions | SACPCMP | Authority portal or issuer confirmation | Only the specified professional categories are mapped; this is not a blanket requirement for all construction trades. |

Official source links:
- SAQCC Gas register: https://saqccgas.co.za/gas-practioners/database/
- SAQCC Gas mandate and scope: https://saqccgas.co.za/about-saqcc-gas/
- PIRB plumber verification: https://www.pirb.co.za/verify-plumber/
- PIRB company directory: https://www.pirb.co.za/find-a-registered-plumber/
- PIRB registration designations: https://www.pirb.co.za/registration/
- Department electrical contractor warning and verification contact: https://www.gov.za/news/media-statements/employment-and-labour-warns-public-fake-electrical-contractors-26-jul-2021
- Electrical Installation Regulations: https://www.labour.gov.za/DocumentCenter/Regulations%20and%20Notices/Regulations/Occupational%20Health%20and%20Safety/eir2009.pdf
- SACPCMP registration categories: https://mypcm.sacpcmp.org.za/Register-Who

## Connector contract

`tradesAuthorityVerificationProvider.js` composes separately authorised providers:
1. Identity verification.
2. Identity-to-authenticated-mrAI-account binding.
3. Business verification.
4. A connector for the mapped trade authority. If a statutory authority is mapped, this connector is mandatory and a generic partner cannot replace it.
5. For trades without a mapped statutory register only, `generalTradeVerifier.verifyTradeProvider` may use a separately contracted trade-verification partner, and that partner must explicitly return `statutoryAuthorityStatus: NON_STATUTORY` after screening the trade. An unresolved or statutory result cannot be approved through the general-partner route.
6. A trusted attestation issuer that binds all results to the same provider actor and profile version.

Each authority or contracted-partner connector must return an issuer/provider-confirmed status, exact actor and profile version, its own verifier ID, exact verified scopes, evidence references, attestation ID and expiry. A screenshot or uploaded card alone is not a successful authority check.

Trades with a mapped statutory authority must use that authority's connector; a generic partner cannot replace a statutory register check. Trade descriptions that signal multiple statutory authorities, or an unresolved statutory scope, are held for explicit authority mapping and cannot fall through to a general partner. Only non-statutory trades without a mapped register may use the separately contracted general-trade verification partner. If the required connector or partner is not configured, the provider remains pending and hidden. The code does not scrape authority websites or infer a public API.

## Expiry

Verification results are time-limited. Core stores the validity deadline and public discovery excludes expired provider verification. A profile change clears the old verification deadline and returns the profile to pending review. Reverification must create a new attestation.

## Verification provenance in provider records

A successful review now records the external verifier ID, whether the route was a statutory authority or contracted partner, the authority/partner reference and the check timestamp on the provider profile and append-only review audit. Provider status and customer shortlist records can expose the verification route without presenting a partner check as statutory registration. Discovery, provider acceptance, quote submission, quote acceptance and booking recheck the current profile version, verification expiry and exact verified scope. Existing verification evidence remains attributed to the external issuer/partner; mrAI stores the result and expiry but does not certify the provider.

Migration `0020_core_trades_verification_provenance.sql` adds the verifier and route audit fields; migration `0022_core_trades_verified_scopes.sql` stores exact verified scopes. Both are source-only and have not been applied.

## What is not connected yet

- No SAQCC Gas, PIRB, Department or SACPCMP API integration has been provisioned.
- No issuer agreement, employer portal access or approved partner connector has been provisioned.
- The VerifyNow client is a dormant candidate for identity/business data checks; it is not proof of account-holder identity or trade competence.
- No real credential check has been run and no provider has been marked verified by these new connectors.

This is the intended division of responsibility: the issuer or contracted verification provider checks its own records; mrAI records the result, enforces consent and expiry, and presents an accurate status.


## Mandatory authority connector response

A configured authority connector must not return a positive result merely because a document was uploaded or a practitioner supplied a registration number. A positive result must include all of the following, bound to the exact provider actor and profile version:

- `verified: true` and `credentialsCurrent: true`
- `issuerConfirmed: true`: the issuer itself or a contracted verification partner has confirmed the record
- `scopeMatch: true`: the registered scope covers the work being advertised
- `checkedAt`: a valid timestamp no later than the current time
- `validUntil`: a future expiry/recheck deadline
- `authorityId`, `attestationId`, `authorityReference`, and evidence references
- The connector must return a non-empty `verifiedScopes` list containing the exact trade or specialisation being advertised. The provider is not discoverable for a scope that the external verifier did not explicitly confirm.

The runtime rejects missing issuer confirmation, scope mismatch, stale checks, missing authority references, expired results, actor mismatch, or profile-version mismatch. For non-statutory trade categories, the contracted verification partner must return its own partner ID, attestation, evidence references, scope match and expiry. An internal staff member cannot replace external confirmation by simply approving a document.

Public-register checks are currently manual/portal-based for the mapped sources. For example, SAQCC Gas tells users to verify by its portal or contact the body; its public search supports registration number, surname, gas type, province and area. PIRB's public verification page searches by plumber name or registration number. No undocumented API is presumed.


## Provider onboarding data

Provider registration now asks for the issuing body, registration number and registered scope/designation where the provider has an official trade registration. The provider may answer "none" where they hold no such registration. The prompt explicitly says not to send an ID number.

This field is stored separately from the provider's general self-declared qualification/insurance claims and is passed only to the trusted authority connector for checking. It is still an unverified claim until the issuer or contracted verifier confirms it. It is not displayed as a verified credential and does not by itself make a provider discoverable.


## Expiry and withdrawal controls

- A provider whose verification validity deadline has passed is excluded from discovery immediately.
- The provider's owned profile reports `REVERIFICATION_REQUIRED` rather than implying that the old verification is current.
- The authorised review queue includes expired verified profiles. A new independent check is required before the profile can return to verified discovery.
- A provider can withdraw public-listing consent. The owner-controlled operation removes the profile from public discovery and writes a separate consent-withdrawal audit event. It does not delete the private provider record or erase the historical verification decision.
- Restoring public listing requires the provider to explicitly register/consent again; profile changes reset verification and require a fresh independent review.


## WhatsApp provider self-service controls

The shared interpretation gate now has distinct canonical intents for a provider asking to withdraw their public listing or update their work availability. Both use the existing `commerce.trades` capability and actor-owned task/journey stores; they do not create a second provider-management system.

- **Withdraw listing:** the provider is shown what will happen and must answer yes or no. Yes withdraws public-listing consent; no leaves it unchanged. The private profile and verification history are retained.
- **Update availability:** the provider chooses available, limited or unavailable. This changes only the provider's declared availability; it is not a live confirmation of appointment capacity.
- Invalid answers do not change provider state. Completed journeys have a recovery path if task-state persistence is interrupted.
- The customer discovery query still returns only providers whose independent verification is current, whose public-listing consent is active and whose declared availability is available or limited.


## Provider-owned verification status

A provider can ask for the status of their own registration through the shared WhatsApp interpretation and trades capability. The response reads only the profile linked to the authenticated actor and the latest verification-audit decision.

The response distinguishes: no decision recorded yet, more evidence requested, currently verified, verification expired/reverification required, and not approved. It also reports the provider's public-listing consent, declared availability and whether the profile currently meets the stored discovery conditions. It does not expose reviewer identities, private review notes, evidence references, or another provider's information.

A pending profile is described as having no independent decision recorded; the message does not imply that a reviewer is actively working on it. mrAI reports the status held in its records and does not itself certify a trade or qualification.

## Provider response to an evidence request

When the latest independent-review decision for the authenticated provider is `MORE_EVIDENCE_REQUIRED`, the provider can start a WhatsApp response journey. The response is bound to that exact review decision and the current provider profile version. It is append-only, actor-scoped, and unique per review decision; stale requests and duplicate submissions are rejected.

The provider can explain what has been addressed and include document names or reference details. The response is recorded for the reviewer and leaves the verification decision unchanged; only the independent reviewer can make a new decision. The optional evidence-reference field is metadata only. This journey does **not** upload files, validate documents, or certify evidence. Actual file upload and reviewer-side response handling remain separate integration work.

Migration `0013_core_trades_provider_evidence_responses.sql` is source-only and has not been applied.

## Reviewer handling of provider responses

The authenticated reviewer queue now includes the provider's latest response and submitted document-reference metadata for the exact outstanding `MORE_EVIDENCE_REQUIRED` decision. Response-bearing cases are surfaced ahead of other pending cases. The reviewer still must pass the independent reviewer-authorization check and submit a fresh decision against the current profile version.

A renewed decision is blocked until a response exists for the latest evidence request and profile version. The response does not count as verification evidence by itself; a `VERIFY` decision still requires the independent credential-verification provider to return all required identity, account-binding, business, issuer, scope and currency attestations. The reviewer queue is a service/API capability; no reviewer dashboard or user-facing reviewer interface is claimed here.


## Durable customer job-request records

The customer intake path now creates a durable, customer-owned Trades job record in Core D1 when the request is prepared. The record preserves the original request, the discovery snapshot and a first append-only event marking the request as prepared. Creation is idempotent across retries, and read methods are scoped to the owning customer.

This is a request record, not a booking or provider engagement. It does not assign a provider, contact a tradesperson, submit a quote, reserve a date, collect payment or mark work complete. Those require explicit customer/provider journeys and authenticated party authority. Migration `0014_core_trades_jobs.sql` is source-only and has not been applied.

## Customer provider selection and provider response

The job lifecycle store now supports a customer selecting one of the provider identities in that job's discovery snapshot. Before recording the selection it rechecks the provider's current independent verification expiry, public-listing consent, declared availability, trade/specialisation and exact service area. A provider whose status changed after discovery is rejected.

A selection is recorded as awaiting provider response; it does not send a WhatsApp message or otherwise contact the provider. The assigned provider can read only their own incoming requests and accept or decline against the current job version. Both decisions are recorded in a separate append-only lifecycle event stream. A provider acceptance changes the job to `PROVIDER_ACCEPTED`; it is not a quote, agreed price, appointment or booking. A decline leaves the customer free to select another eligible provider.

Runtime methods and Core adapter intents expose customer selection, provider-owned incoming requests and provider response through the shared natural-language task path. Cross-party event notices are now queued in the existing durable WhatsApp response outbox after lifecycle changes, including provider selection, provider response, quote submission/decision, appointment proposal/decision, progress/evidence, completion and variation events. A notice is queued only when the recipient has a current verified WhatsApp actor link. After a successful queue, the Worker bridge immediately attempts delivery for the verified recipient actor when its trusted WhatsApp sender is configured. If no sender is configured, the notice remains queued for a later verified delivery opportunity. Ambiguous sends are marked uncertain and are not automatically retried. No live customer/provider chat is claimed. The provider-response schema gap was subsequently closed in source by migration `0015_core_trades_quotes_and_lifecycle.sql`; it remains unapplied.


## Customer provider choice and provider response (source implementation)

The Core Trades adapter now exposes natural-language task intents for:
- a customer selecting an exact business from the saved verified shortlist for an owned open job;
- a tradesperson viewing incoming requests assigned to their own provider account;
- a tradesperson accepting or declining an assigned request; and
- a customer checking the saved status and provider response on their own job.

The adapter delegates to the existing D1 job and lifecycle stores. Customer job lookup is actor-scoped; provider inbox and response operations are provider-actor-scoped. Provider choice must match exactly one business in the job's stored discovery snapshot, and the lifecycle store rechecks current verification, expiry, consent, availability, trade/specialisation, service area and profile version before recording the selection. A provider response requires the assigned provider identity and current job version.

These actions record lifecycle state only; cross-party notices are queued in the durable response outbox when the recipient has a current verified WhatsApp actor link. Where the trusted Worker sender is configured, the bridge attempts delivery immediately after queueing; otherwise notices remain pending in the outbox. No provider is contacted before customer selection, no quote is agreed, no booking is created, no money is collected and no work is certified. The customer must separately review and agree any submitted quote; acceptance still does not create a booking. Migrations remain source-only; no database migration has been applied. No runtime or end-to-end tests are claimed.

## Trades quote submission and customer decision

A provider can prepare a quotation using the existing Trades Rule Book and attach it to an exact accepted job reference. The lifecycle store accepts it only from the provider identity assigned to that job and only while the provider response is accepted and the job is awaiting its first quote. The quote record is linked to the job and provider, receives a stable quote reference, and is recorded in the lifecycle event stream. A duplicate retry with the same quote draft is treated as a replay. Only one quote may be pending at a time; after a customer declines, the provider may submit a revised quote while the earlier quote remains in history.

The customer can request the status of their own job to read the submitted quote and its exact quote reference. The customer decision journey requires the exact job reference, quote reference and an explicit accept or decline decision. A generic yes/no or acknowledgement is not treated as quote approval. The decision is checked against the customer-owned job, current job version and current submitted quote.

Accepting a quote moves the job to `QUOTE_ACCEPTED`; it does **not** book the work, reserve a date or collect payment. A cross-party notice is queued for a currently verified recipient link and the bridge attempts immediate outbox delivery when the trusted sender is configured. Declining records the decision and leaves the job unbooked. Outbox delivery, external calendar sync and payment remain separate integrations. Internal appointment proposal and mutual booking confirmation are handled in the next lifecycle stage.

`0015_core_trades_provider_selection.sql` creates the provider-response column and shared append-only lifecycle event ledger; `0015_core_trades_quotes_and_lifecycle.sql` creates the quote table. The quote migration does not recreate the shared ledger. Both are source-only and have not been applied. No tests, builds, deployments or production changes are claimed.


## Appointment proposal and internal booking

After the customer accepts a quote, the assigned provider can propose an exact appointment window against that job. The proposal is accepted only while the job remains quote-accepted and the provider identity, current verification, listing consent, availability, service-area match and profile version remain eligible. Appointment times are stored in South African local time (UTC+02:00), must be in the future, have a bounded duration, and cannot overlap the provider's other proposed or confirmed appointments; the database also enforces the overlap guard against concurrent proposals.

The customer can inspect the exact appointment reference and time through their own job status, then explicitly confirm or decline that appointment. A generic yes/no is not treated as confirmation. Only the owning customer's explicit confirmation changes the internal job status to `BOOKED`; declining leaves the accepted quote in place so the provider can propose another time. Appointment and decision history is append-only.

This is an internal mrAI booking record only. It does not create an external calendar event, collect payment or prove the provider attended. A cross-party WhatsApp notice is queued when the recipient has a current verified actor link; delivery is attempted by the Worker bridge through the outbox when its trusted sender is configured. Actual outbox delivery, external calendar integration and later work-progress, completion and handover stages remain separate. Migration `0016_core_trades_appointments.sql` is source-only and has not been applied.


## Pre-work job cancellation

Either the customer or the assigned provider can cancel an owned job while it is still before work start: requested, provider-accepted, quote-submitted, quote-accepted or booked. The cancellation requires the exact job reference and current job version. Any active proposed or confirmed appointment is cancelled in the same lifecycle operation and its cancellation is retained in the appointment history. The job cancellation is recorded in its own append-only audit table with actor, role, prior status and reason.

Once work has moved to `IN_PROGRESS` or beyond, this simple cancellation path is blocked. The parties must use the existing completion/change/dispute process rather than silently erase work already underway. Cancellation does not process a payment or refund. A cross-party notice is queued only when the other party has a current verified WhatsApp actor link; delivery is attempted automatically by the bridge when the configured sender is available; otherwise the notice remains queued. Migration `0021_core_trades_job_cancellations.sql` is source-only and has not been applied.

## Job progress, evidence and customer completion sign-off

A booked job can move into `IN_PROGRESS` when its assigned provider records the start of work. The provider can append progress notes and evidence descriptions or user-supplied references. These are job-specific delivery milestones only: references are not fetched or independently verified, and this flow does not upload files. The append-only job work history is visible to the customer and assigned provider.

The assigned provider can submit a completion summary only after at least one evidence record exists. Submission moves the job to `COMPLETION_SUBMITTED`; it does not mark the job complete. The customer must identify the exact completion reference and explicitly accept, request changes or raise a dispute. Acceptance moves the internal job to `COMPLETED` as customer sign-off, not independent technical certification. A change request returns the job to `IN_PROGRESS`; a dispute is recorded as `DISPUTED` and is not automatically resolved. Lifecycle notices are queued for verified recipients and the bridge attempts immediate outbox delivery when the trusted sender is configured.

## Supplier RFQ and response lifecycle

The assigned tradesperson can prepare an RFQ draft against a booked job and its accepted quote or customer-accepted variation. The draft is stored as a requisition in the existing Professional Work procurement register and linked to the job. It is not distributed to suppliers. A supplier response can be recorded only by the assigned tradesperson after they have received it outside mrAI; the record is explicitly provider-reported and not independently verified. At least two recorded quotations against the same RFQ are required for a comparison. Price ranking is limited to quotes with matching currency, quantity and unit. Specification, VAT, delivery, warranty, validity and supplier identity must be checked separately. A provider may choose an exact saved quotation to create a private purchase-order draft. This is an internal draft only: it is not approved, issued or sent. No supplier is contacted, no response is authenticated as supplier-originated, no spend is approved and no purchase order is issued.

## Supplier discovery and quote comparison

Supplier discovery is federated across all connected external tools explicitly classified as `SUPPLIER`, read-only and not requiring approval. Each source is reported separately; one source failure does not erase valid results from another. The runtime will not fall back to invented suppliers, generic web snippets or unverified catalogue assumptions. Search results must include a named supplier, exact item, numeric price, currency, unit, availability status and HTTPS source URL. Results are saved to the actor-owned task against the booked Trades job and accepted quote or customer-accepted variation. A source result is an observation at retrieval time, not proof of current stock, a binding quotation or supplier reliability.

Quote comparison groups only exact matching item names, specification, currency and unit, and sorts by listed price within that group. It does not claim best overall value. Delivery, VAT, specification, stock and final pricing must be confirmed with the supplier. Search and comparison are read-only: no supplier is contacted, no purchase order is issued, no spend is approved and no payment is made. If no eligible supplier connector is configured, discovery fails closed as not connected.

## Job materials and supplier procurement

Trades job-linked materials and supplier records reuse the existing Professional Work OS procurement register; they do not create a second tradesperson back office. The assigned provider must have an active Professional Work workspace and an accepted quote for the booked job. Requisitions, supplier quotations, comparisons, approval requests, purchase-order drafts, delivery records, invoice records and matching reviews are saved to that provider's workspace with the exact Trades job reference and the accepted quote or an accepted variation as scope reference. If the provider has multiple active workspaces, the exact workspace must be selected. These procurement records are private to the provider and are not exposed to the customer.

Supplier offers may be retrieved from connected read-only sources, but mrAI does not independently verify suppliers, request quotations, contact suppliers, approve spend, issue purchase orders, confirm delivery, reconcile invoices or make payments. Purchase orders remain drafts; delivery and supplier details remain unverified. The job status view does not expose the provider's private supplier costs. No new procurement database or duplicate register is introduced.

## Job variations and change orders

After a quote has been accepted, the assigned provider may submit one pending change order against that accepted quote. It records the exact scope change and reason, with an optional explicit rand price delta and schedule impact. The original accepted quote is never overwritten. Only the customer can accept or decline the exact variation reference. Until acceptance, additional work, charges and schedule changes are not authorised. Accepted variations remain separate, versioned records linked to the original quote; submission and review history is append-only. No payment is collected; cross-party lifecycle notices are queued only when a verified WhatsApp actor link exists, with delivery attempted by the bridge when its trusted sender is configured. Migration `0018_core_trades_job_variations.sql` is source-only and has not been applied.

This is deliberately not a second tradesperson back office. The Trades job record owns only marketplace/job-specific status, evidence references, completion submissions and customer sign-off. Broader professional work packages, client records, materials/procurement, project planning, practice operations, invoices, expenses and daily work remain in the existing Professional Work OS. Cross-party notices may be queued through verified actor links, and the bridge attempts delivery when its trusted sender is configured; no external file upload, technical certification, payment collection or dispute resolution is claimed. Migration `0017_core_trades_job_work_events.sql` is source-only and has not been applied.


## Supplier delivery, invoice and matching records

Trades supplier procurement reuses the assigned provider's existing Professional Work procurement register. A delivery record must reference the exact RFQ and purchase-order draft, match the saved supplier and unit, and cannot make cumulative recorded deliveries exceed the ordered quantity. Delivery notes, dates and condition are provider-reported evidence only; mrAI does not confirm physical receipt.

An invoice record must reference the exact purchase-order draft and match its saved supplier. Invoice number, total and currency are recorded as provider-entered data. No tax invoice authentication, VAT validation, supplier authentication or payment approval is performed.

A reconciliation record compares saved delivery quantities with the PO quantity and invoice amount/currency with the PO amount/currency. A matching result is labelled `MATCHED_FOR_HUMAN_REVIEW`, not approved; mismatches are labelled `EXCEPTION_REVIEW_REQUIRED`. The calculation does not prove goods were received, work was completed, the invoice is valid, VAT is correct, or payment is due. A competent authorised person must verify the underlying evidence and approve any next step. No supplier is contacted, no PO is issued, and no invoice is approved or paid by these workflows.


## Trades job labour, expenses and cost summary

Trades labour time is recorded as a job-linked `TIME_ENTRY` in the existing Professional Work service-activity register, using the exact job reference, date, duration, hourly rate and currency. Other job expenses are recorded as `ACTUAL` financial entries in the same Professional Work workspace, with the exact job reference. These remain provider-entered and unverified.

The job cost summary reads only records explicitly linked to the exact job and accepted baseline/variation scope. It separates labour cost, supplier invoices, purchase-order drafts not yet invoiced, other reported actual expenses and commitments by currency. It does not add different currencies together or count an invoiced PO draft again as an uninvoiced commitment.

The accepted customer quote is currently stored as free text, not a structured revenue amount. Therefore the summary must not infer contract revenue, profit or margin. Accepted variation price adjustments may be shown separately. This view is indicative job-cost tracking, not verified accounting, tax calculation or financial sign-off.


## Trades job crew and subcontractor coordination

- Crew assignments reuse the existing actor-owned Professional Work `resources` register; no duplicate crew database is introduced.
- Each assignment is linked to the exact Trades job and records the person's name, job role, stated responsibility and relationship type (employee, subcontractor or self).
- The crew summary reads only active assignments linked to the exact job in the selected Professional Work workspace.
- These are provider-entered internal allocations. They do not verify identity, skills, licences, availability, attendance or safety induction, and do not establish an accepted subcontract.
- No external invitation, supplier/subcontractor contact, contract, payment or schedule booking is sent or created. Those require separately authorised workflows and connected providers.
- Labour hours and expenses remain in the existing time and financial registers and can be linked to the same job. Subcontractor payment is not inferred from an assignment; any amount must be separately recorded as a user-reported cost with its own evidence and approval process.
- This component is source-wired only. Runtime behaviour and permissions remain unverified until the authorised test and deployment process is run.

## Internal Trades crew shift scheduling

Trades crew assignments remain in the existing Professional Work resource register. A provider can now schedule a person who is already assigned to the exact job by recording a future South African local date and start/end time. The shift is saved as a linked resource allocation in that same register; a job-specific schedule summary reads those records. A repeated shift for the same crew assignment is rejected when its recorded interval overlaps another saved shift in the same Professional Work workspace.

This is an internal work plan, not a confirmed appointment or a live crew calendar. It does not check a person's availability outside shifts already recorded in that workspace, invite or notify the person, obtain acceptance, verify competence, record attendance, or synchronise an external calendar. The existing customer/provider appointment flow remains separate: only the customer's explicit confirmation of the provider's proposed appointment makes the Trades job internally booked. No migration or external integration is required for these resource-register entries.

Crew shift cancellation is also recorded append-only in the same resource register. The provider must supply the exact active shift reference and job reference. Cancellation adds a separate audit entry; the original shift remains in history and is excluded from active schedule summaries and subsequent overlap checks. No crew member is notified, and cancellation does not update a customer appointment.

## Individual crew work allocation

A provider can allocate a specific work item to the person already assigned to an exact active crew shift on a booked job. The allocation is stored in the existing Professional Work actions register, linked to the Trades job, crew assignment and shift. A job-specific summary reads those work items. The due time is the recorded end of the selected shift. Allocations are internal open work items only: no crew member is notified, asked to accept, or marked as having completed the work. They do not replace the shift plan, customer appointment, or job progress/completion evidence.

## Trades customer invoice drafts and payment tracking

Trades customer billing reuses the Professional Work billing register. A provider can record an unissued invoice draft linked to the exact job, with an explicitly supplied amount, currency and due date. The amount is not inferred from the accepted quote and tax is not calculated or validated. A user-reported payment receipt can be linked to the exact saved invoice reference, subject to matching currency and preventing reported receipts from exceeding the invoice amount. A job billing summary shows invoice drafts, reported receipts and an indicative user-reported balance.

These are private records only. mrAI does not issue or send invoices, collect or process payments, reconcile bank transactions, confirm cleared funds, validate tax/VAT, or certify an amount as legally due. The summary does not establish an accounting balance. All values remain user-entered and unverified.

## Trades customer handover and after-service follow-up

After the customer accepts the submitted job completion, the assigned provider can create a private handover draft in the existing Professional Work handover and work-product registers. The draft records the named recipient, handover summary, outstanding items, risks and job/accepted-quote references. It is not sent or marked delivered.

For completed or disputed jobs, the provider can record an after-service follow-up in the existing client-interaction register, including the follow-up date, next action, context and contact channel. This is an internal record only: no reminder is scheduled and no customer message is sent. Neither record independently certifies workmanship, closes a dispute, creates a warranty, or confirms customer receipt.
