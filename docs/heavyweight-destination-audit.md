# mrAI heavyweight destination audit

Last audited: 2026-12-08  
Scope: default branch source code, canonical Rule Book registry, WhatsApp heavyweight handlers, South African API stack declarations, and scheduled employment feed wiring.

## The rule for this inventory

A destination is **not live** because a name, URL, adapter label, or `active: true` flag appears in source code. A capability is live only when a real provider connection exists, credentials and permissions are configured, the request is executed against that provider, the response is validated, and the result is persisted with evidence. A drafted pack is not a submission; a handoff link is not a booking; a candidate-reported application is not employer confirmation.

## Executive finding

The repository has broad destination coverage in intent handlers and scenario declarations, but the canonical executable Rule Book registry currently contains only **three deterministic flow modules: NSFAS, QUOTE and TRADES**. Most heavyweight government, property, travel and professional-service destinations are currently **guided/intake or declared-gap work**, not end-to-end connected services.

The API stack file also contains placeholder methods that return hard-coded prices, fake references/PINs, or success-like statuses. Those must never be treated as provider responses. The presence of these methods does not prove the named API is integrated.

## Destination inventory

| Heavyweight destination | Evidence in repository | Current verified status | What is still required |
|---|---|---|---|
| Home Affairs — eHomeAffairs, civic services, birth-record correction, death registration, visas | DHA eHomeAffairs fetcher declaration; critical-skills visa, birth amendment/paternity and deceased-estate handlers | **Guided preparation only; DHA/VFS/Civic Services integrations declared gaps** | Confirm official service routes and forms; implement a provider-safe browser/API adapter where permitted; capture applicant evidence; explicit review/consent; submission receipt and status polling |
| Accommodation and housing — rental disputes, deposits, repairs, Rental Housing Tribunal | Landlord/tenant/geyser/deposit scenario; RHT portal named as declared gap | **Intake concept only; no connected RHT intake or verified attorney directory** | Province-specific RHT routes, evidence intake, correct complaint workflow, verified professional referral source, case reference and tracking |
| Property and rentals — rent collection / landlord workflows | PayProp listed in API stack declarations | **Declaration only; query method is not a live PayProp call** | PayProp partner access, credentials, supported endpoints, webhook reconciliation and consent |
| SASSA / social assistance | SASSA/ITSAA and indigent-relief scenarios; SASSA fetcher declaration | **Preparation/intake only; live status and appeal submission are gaps** | Official status access, user-authorised data retrieval, current rules, submission channel and receipt tracking |
| NSFAS / education funding | Dedicated `NSFAS` deterministic Rule Book module and registry entry | **Executable guided flow; external portal submission/status not proven by registry** | Confirm current official process and evidence requirements; authenticated submission or verified handoff; receipt/status evidence |
| SARS / tax / customs | Multiple tax and customs scenarios; SARS fetcher declarations | **Preparation/calculation scenarios; eFiling and EDI connections are declared gaps** | Official integration or permitted assisted browser workflow; verified calculations from current rates; filing receipts and status |
| CIPC / company formation and compliance | Business formation scenarios and API stack references | **Preparation/handoff only unless a real provider response is recorded** | BizPortal/CIPC access, company identity checks, filing/payment and confirmation adapter |
| Municipal services — rates, fines, indigent, building, utilities | PayAt/3PE/SwitchPay declarations; municipal scenario handlers | **Declared only; municipal gateway declaration itself says gap** | Confirm provider contract, municipality coverage, live bill lookup, payment confirmation, dispute/appeal routing |
| Tenders and supplier opportunities | National Treasury eTenders source declaration and tax-clearance scenarios | **Source URL declared; no verified ingestion/alert feed established by this audit** | Licensed/allowed source ingestion, deduplication, closing-date validation, eligibility rules, source citations and saved opportunity tracking |
| Employment and learnerships | Employment journey engine, GovPosts feed and conditional Adzuna feed; six-hour scheduled refresh | **Engine and GovPosts feed implemented; Adzuna requires credentials plus written commercial permission; ATS submission adapters remain unconnected** | Configure permitted sources; verify live listing freshness; employer ATS adapters; idempotent application receipts and employer-confirmed status |
| Travel — flights, hotels, car hire, check-in | Amadeus/Travelpayouts/Aeronology/1Checkin names and scenario handlers | **Not live on the evidence audited; API-stack methods return hard-coded sample values** | Contracted provider access, real search/price/availability, booking hold/confirmation, cancellation/refund and ticket/PNR verification |
| Health and professional registers | HPCSA and other registry fetcher declarations; healthcare scenarios | **Declared lookup gaps; no verified registry adapter** | Official register access, provider identity matching, freshness controls and clear non-clinical boundaries |
| Legal and dispute support | LPC/CCMA/RHT/court scenario handlers | **Guided document preparation only; no live filing or verified referral network proven** | Verified practitioner directory, jurisdiction-specific workflow, user approval, filing channel and receipt |
| Payments, remittance and financial products | Flash, Stitch, PayJustNow, Mukuru, Comparisure/Root names in API stack | **Declarations and sample-return methods; no proof of live provider execution in this stack** | Commercial/technical agreements, credentialed adapters, regulated-partner routing, payment status verification and strict no-custody settlement model |
| Retail, grocery and delivery | Takealot/Awin/Blue Label/Courier Guy and grocery scenario handlers | **Mixed; stack methods contain hard-coded sample outputs and must not be treated as live catalogues/quotes** | Real catalogue, stock, price, delivery quote and order APIs; one final customer total backed by provider quotes |
| Transport, vehicle and licensing | NaTIS, AARTO, DLTC, C-BRTA and public-transport scenarios | **Mostly declared gaps / preparation only** | Official booking/filing integrations, verified slot/fine data and confirmation references |

## Canonical executable Rule Books

The canonical registry in `src/lib/ruleBookRegistry.js` currently registers:
- `NSFAS`
- `QUOTE`
- `TRADES`

Other Rule Book names dynamically registered by WhatsApp scenario handlers are declarations, not canonical executable flow modules. This distinction must remain visible in product behaviour and monitoring.

## High-priority engineering sequence

1. **Identity and housing first:** Home Affairs and accommodation have high user impact and sensitive evidence. Build one governed intake/evidence model, then separate DHA, RHT, court and professional handoff adapters. Never claim an application was filed without a provider receipt.
2. **Government source-of-truth layer:** SASSA, NSFAS, SARS, CIPC, municipalities and tenders each need an explicit source contract, freshness policy, allowed-use check, validated response schema and audit evidence.
3. **Travel/accommodation commerce:** Connect live search and price/availability first; only then enable booking and payment orchestration. Do not use sample amounts.
4. **Professional network:** Verify each practitioner against an authoritative register and current standing before referral. Do not fabricate matches.
5. **Universal adapter contract:** Every provider adapter must declare capabilities, required consent, credential/permission state, freshness, idempotency, confirmation evidence, and a fail-closed unavailable state.
6. **Operational truth tests:** Add tests that fail if an unavailable provider path returns a success status, invented price, fabricated reference, claimed appointment, or claimed submission.

## Critical defects found during this audit

- `src/commerce/saApiStack.js` marks provider names `active: true` without proving configuration or connectivity.
- Several `query...` methods in that file return fixed sample prices, fabricated references/PINs, or success-like statuses instead of calling a provider.
- The generic browser-rendering fallback returns `DECLARED_GAP` but also says it can complete the work in 48 hours and sets `surrogateCredentialUsed: true`. That is not a safe or truthful execution contract and must not be used as an actual fallback.
- Some WhatsApp heavyweight scenarios claimed attorney matches, prepared official forms, active benefits, or booked travel despite declared provider gaps. The housing intake, DHA critical-skills visa, DHA birth-record correction and DHA deceased-estate responses have now been changed to state the gap and avoid claiming an action or evidence that does not exist. More legacy scenarios still require the same audit.

## Acceptance standard for calling a heavyweight live

A destination is only promoted to **LIVE** after all of the following pass:
1. Provider identity and commercial/legal permission are verified.
2. Credentials are stored as deployment secrets, never in source.
3. A real provider request succeeds in a non-production/sandbox environment.
4. Response fields, amounts, dates, identity and status are validated.
5. Idempotency and retry behaviour are tested.
6. User consent and an explicit approval checkpoint are enforced for binding actions.
7. A provider-generated receipt/reference is persisted and shown to the user.
8. Follow-up status is independently verified, with provider timestamps and source attribution.
9. Failure, stale data, rate limiting and revoked credentials fail closed.

No destination should be described as fully operational until this standard is met.
