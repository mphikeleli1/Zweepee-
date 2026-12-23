# mrAI integration selection policy

## Platform-wide default

mrAI owns the customer relationship and the execution workflow. Integrate directly with the service owner whenever an authorised, technically viable direct route exists. A third-party intermediary, aggregator, broker or filing partner is a last resort—not the default architecture.

Apply this policy to every capability domain: government, payments, refunds, commerce, delivery, travel, jobs, education, legal, health, communications and professional services.

## Selection order

1. **Official direct API or webhook.** Use the service owner's documented interface with mrAI-issued credentials and the required authorisation.
2. **Official delegated or approved integration programme.** Apply for access in mrAI's own name, complete certification/trade testing and obtain the necessary user/delegation permissions. This is still a direct integration when mrAI connects to the service owner.
3. **Permitted customer-side portal workflow.** Where no API exists, use a customer-authorised, terms-compliant workflow only if the service owner permits automation. Do not bypass CAPTCHA, MFA, access controls, rate limits or other safeguards. Otherwise prepare the application and hand the user to the official portal.
4. **Third-party partner.** Use only when no viable authorised direct API or permitted portal route exists for the exact action and destination. Verify the partner's legal authority, scope, technical contract, data handling, evidence, idempotency and recovery. Partner fallback must also be explicitly enabled by an operator; configuration alone must never activate it.

A provider's marketing claim, public website, data lookup API or API gateway does not prove that it supports the required write/filing action. Verify the exact action, entity, document type, jurisdiction, customer eligibility and production access.

The execution connector registry is authoritative for generic ExecutionService provider/domain registrations. Registration now uses the shared Core adapter-contract validator and rejects duplicate provider identities instead of silently replacing an existing adapter. A provider can be registered once and expose multiple validated capability domains. Typed domain integrations remain owned by their Core coordinators and are validated through the shared provider contract; do not create a second generic provider registry. Government destination aliases, official portal origins, direct-provider identifiers and supported filing actions are owned by `src/lib/saPublicServiceRegistry.js`; the partner adapter consumes that policy rather than maintaining a second destination/action allowlist. Core typed provider adapters now share `src/core/execution/providerAdapterContract.js` for provider identity and required-method validation. Merchant payment/refund, merchant checkout, courier, travel flight-status/booking, and professional external-tool boundaries use the same structural contract check while retaining their own state machines, consent gates, receipts and recovery semantics. Employment application submission remains employer-authorised and is not promoted into a live generic connector unless its ATS-specific mandate and receipt contract are present. Travel compatibility facades must receive the same injected Aeronology adapter instead of silently constructing parallel provider clients; the retired Duffel facade now returns explicit unsupported/unconfigured outcomes and cannot invent holds, prices, ticket confirmations or release receipts. The former `AgentExecutionEngine` is removed; signed callbacks and legacy execution review/reconciliation are handled by Core through a compatibility store over existing rows.

## Hard controls

- Never choose a partner merely because its integration is easier or already exists.
- Never send an action to a connector unless its registered provider, domain and action explicitly support that exact operation.
- Never treat a read-only API as a submission API.
- Never infer permission to submit from permission to search, verify or retrieve.
- Do not store or request a customer's portal password, PIN or OTP to make an integration possible.
- Keep user consent, exact-action approval, idempotency and authoritative provider verification in Core for direct and partner routes alike.
- If no authorised route is available, preserve preparation and clearly report NOT_CONNECTED / NOT_SUBMITTED. Do not simulate success or silently route to a partner.
- A partner route must be visibly classified as fallback, must have an explicit destination/action allowlist, and must remain disabled unless `GOVERNMENT_PARTNER_FALLBACK_ENABLED=true` is deliberately set after review. Unknown outcomes must be reconciled before any retry.

## Government filing status recorded for this implementation

- **CIPC:** APIVerse currently documents OAuth 2.0 and read-only company search/retrieval. Its Filing API is listed as “Coming Soon”. Do not implement a filing connector against the read-only Companies API or pretend the Filing API is available. Recheck the official portal before enabling filings.
- **SARS:** SARS operates an Independent Software Vendor (ISV) programme for specified tax-return and directive submissions. Direct integration is possible only after mrAI obtains the applicable SARS authorisation, interface specifications, access key and any required trade testing. A public description of the programme is not production access.
- **Home Affairs:** The government has described a secure API-based Digital Gateway used by participating banks. That does not grant mrAI access. Obtain direct department approval and the relevant technical onboarding before building or enabling a connector.
- **SASSA:** No public direct filing API contract is established by this implementation. Seek written confirmation and an authorised technical route. Until then, preparation/official-channel handoff only.
- **NSFAS, municipalities and CCMA:** No direct submission contract is established here. Verify each authority and exact filing type separately before enabling execution.

This status is a build boundary, not a permanent conclusion that direct integrations are impossible. Reassess official documentation and access arrangements as they change.

## Government connector naming

A direct department connector, once authorised and implemented, uses:

`sa-government-direct-<destination>`

where destination is lowercase and underscores become hyphens. The generic `sa-government-submissions` connector is fallback-only and must never override a registered direct connector. Register a direct connector only after its real API adapter, authorisation, exact action support, receipt verification and recovery lookup are implemented.

## Evidence required before activation

For each provider/action pair retain:
- official API documentation and version;
- written access approval, terms and delegated authority;
- credentials held as secrets with least privilege;
- request/response schema and error semantics;
- sandbox/trade-test evidence and production enablement;
- idempotency and authoritative lookup/recovery behaviour;
- provider-issued receipt/reference and independent verification;
- data minimisation, retention and incident contacts.

No connector is live merely because its provider ID is reserved or its adapter interface compiles.


## Government submission lifecycle wiring

WhatsApp submission preparation, approval, execution, status, portal handoff and user-reference capture are now routed through Core `ExecutionService`. It resolves a destination-specific direct provider first and uses the configured submission partner only as fallback. Portal handoff URLs must exactly match that destination's configured official submission channel. User-supplied references remain unverified until signed provider evidence confirms them. Existing compatibility records are retained; no table migration or production claim is implied.
