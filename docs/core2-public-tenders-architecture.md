# Public Tenders — Core 2.0

Status: **CORE-NATIVE INTAKE, DIRECT READ-ONLY ETENDERS SEARCH, EXPLAINABLE MATCHING AND WHATSAPP RESPONSE ADDED; NOT RELEASE-READY**

## Ownership

Public tenders are a Core 2.0 capability, `procurement.public_tenders`. The canonical intents are:

- `PUBLIC_TENDER_DISCOVERY`
- `PUBLIC_TENDER_BID_PREPARATION`
- `PUBLIC_TENDER_STATUS`

All three resolve to one shared capability and use the existing Core task and journey stores, actor ownership, state versioning, idempotent journey advancement, encrypted task/journey persistence and runtime recovery. There is no tender-specific session store, approval engine, vault, task manager or execution engine.

The shared Core record key ring must be configured before tender tasks or journeys can be written. The shared D1 stores now fail closed for `procurement.public_tenders` when the encryption key ring is absent; tender answers and source result snapshots must never fall back to plaintext JSON.

The previous `TENDERS` destination entry, `TENDERS` heavyweight guide and `TENDERS` aliases in `saPublicServiceRegistry.js` have been removed. Tender work must not use `sessionEngine.js` or `heavyweightJourney`. The generic legacy journey machinery remains for unrelated destinations and must not be treated as tender infrastructure.

Trades supplier discovery and RFQ workflows remain separate. They support a tradesperson buying materials for a job; they are not public-sector tender discovery or bid submission.

## Direct official source

The Core read-only source client calls the National Treasury eTenders OCDS API directly:

- API: `https://ocds-api.etenders.gov.za/api/OCDSReleases`
- OpenAPI: `https://ocds-api.etenders.gov.za/swagger/v1/swagger.json`
- Public notice portal: `https://www.etenders.gov.za/`
- Transparency and publication policy: `https://data.etenders.gov.za/Home/LearnMore`

The client uses the documented `PageNumber`, `PageSize`, `dateFrom` and `dateTo` query parameters. It validates the release package, maps only source-provided fields, retains the OCID/release identifiers, source timestamps and official document links, bounds page size/page count, deduplicates by OCID, and excludes records with an explicitly expired closing date. It compares the requested operating area only against the notice title, description and procuring-entity text. A text match is labelled as such; otherwise the location is marked not stated by source. The current public OCDS TenderItem schema does not expose a reliable delivery-location field, so mrAI must not claim geographic eligibility from this feed. It does not invent missing dates, eligibility, values, location or supplier status.

The National Treasury publication policy says the data is only the procurement information shared with Treasury; it is not a complete record of every South African procurement process. The portal also labels the data beta and warns that completeness, accuracy and timeliness are not guaranteed. Therefore:
- absence from this feed never means no tender exists;
- every candidate notice must be verified on the issuing authority's official notice and amendments;
- users must see the source and last-checked time;
- no eligibility or bid-success guarantee may be made.

## Current user flow

1. Free-form WhatsApp text enters the universal Core interpretation gate.
2. A validated tender intent maps to `procurement.public_tenders`.
3. Core creates/resumes the actor-owned task and journey.
4. The adapter asks only for the missing details relevant to that operation.
5. Discovery calls the direct read-only OCDS source after intake using work scope and procurement category; operating area is used only for conservative notice-text matching. Source results and provenance are stored in the encrypted Core task record.
6. Core renders questions, source matches and reference lookups into plain WhatsApp language and queues delivery through the existing durable response outbox.
7. Match explanations expose matching work/category terms and a text-relevance percentage. That percentage is explicitly not an eligibility score. Location is shown as confirmed in notice text or unconfirmed; it is never inferred from unavailable delivery-location data.
8. The response remains a discovery/preparation result. It is not a verified eligibility decision, official application, bid submission or award.

Bid preparation collects the tender reference, registered business name and intended bid scope, then retrieves the source-backed tender record. Discovery ranks matches using explainable source-text relevance terms; this score is not a legal, commercial or supplier-eligibility assessment. Where the source publishes eligibility text, submission details or document links, Core returns those exact fields as a starting checklist. This does not download or inspect the documents, decide eligibility, verify supplier registration, create a completed bid, sign declarations, pay fees or submit to an authority. Status lookup returns a source snapshot only, not an authoritative status confirmation. CSD supplier self-registration requires the supplier to complete its own identity/business details, activate by email and enter an SMS OTP; mrAI must hand the user to the official CSD portal for those steps and must never collect credentials or OTPs in WhatsApp. CSD access and reuse of supplier information are governed by CSD user categories and terms; no public third-party supplier lookup or mrAI API permission has been verified.

## Explicitly not implemented

- CSD supplier profile/registration verification or authorised CSD API access. Official self-registration: https://secure.csd.gov.za/Account/RegistrationProcess. Supplier terms: https://secure.csd.gov.za/Home/Terms.
- A comprehensive feed for municipal, SOE, university, public entity and authority portals that do not publish to National Treasury.
- Official amendment/change notifications, durable feed cursoring, scheduled refresh, user alert consent and status reconciliation.
- Tender document retrieval, virus scanning, secure document pack assembly and field-by-field bid validation.
- Tender-specific authority connectors and applicant-controlled portal handoff.
- Exact bid snapshot review, immutable approval binding, submission, official receipt verification and uncertain-outcome recovery.

No tender submission is enabled. Do not add a generic browser submission route. Each authority requires its own verified permitted channel, field/document contract, applicant authentication boundary, action-specific approval, receipt proof and recovery design.

## Release gates

1. Run the focused tender routing, OCDS client, task-adapter and WhatsApp-response renderer tests plus the full Core test suite. The focused tests cover Core task/journey ownership, replay, no-submission invariants, source failures, location uncertainty, and absence of the legacy TENDERS destination/guide.
2. Verify the live API response shape and pagination against real pages; record rate/timeout behaviour and malformed-page handling.
3. Add durable source cursor/cache and scheduled refresh using the existing shared Core scheduling/outbox infrastructure, not a tender-specific scheduler.
4. Add official source connectors only where their access terms and interfaces are verified.
5. Add CSD verification only through an authorised official route.
6. Implement bid preparation with encrypted vault references and exact document/version provenance.
7. Implement authority-specific submission only after exact user review, explicit payload-bound approval, applicant-controlled authentication and authoritative receipt reconciliation.
8. Prove the legacy tender route is unreachable and unrelated legacy destinations retain regression parity.

No production migration, merge or deployment is authorised by this work.
