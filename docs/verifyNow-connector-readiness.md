# VerifyNow connector readiness

## Purpose

The Core code now contains a server-side VerifyNow API client for two narrow data checks:
- South African ID validity/name comparison through POST /api/external/verify with reportType: said_verification.
- CIPC company record/status through POST /api/external/cipc with reportType: cipc_company_match.

The client defaults to sandbox mode, requires an idempotency key, keeps the API key server-side, applies a request timeout, and returns bounded/sanitised result fields. It does not persist ID numbers or raw provider responses.

## Hard limits

These checks do NOT, by themselves, establish that:
- the WhatsApp account holder is the person named on the ID;
- the person may represent or bind the registered business;
- the person holds a current trade licence or qualification;
- the business/person has current insurance;
- work quality is guaranteed.

A valid ID/name comparison is not biometric or possession proof. Do not set identityVerified=true from this result alone. CIPC company status is not proof of trade competence or authority. Do not set the provider's overall status to VERIFIED from these two checks alone.

## Required before live use

1. Obtain a VerifyNow organisation account and API key.
2. Review and sign the provider's applicable terms and data-processing agreement; confirm retention, subprocessors, hosting, purpose limits and POPIA roles for each check.
3. Configure Worker secret VERIFYNOW_API_KEY; never put it in source, D1, WhatsApp, browser code or logs.
4. Test only with VERIFYNOW_MODE=sandbox and provider-approved sandbox data.
5. Build explicit user consent and a secure capture/identity-binding journey before submitting personal identifiers. Do not collect SA ID numbers in ordinary free-text chat or store them in provider profile fields.
6. Add an independent identity-to-account method (for example, provider-hosted liveness/face verification or another approved method) and bind its attestation to the authenticated mrAI actor and profile version.
7. Add per-trade authoritative credential checks. If the issuer has no supported API, require an issuer-verifiable evidence process or an approved verification partner. Never infer a qualification from an uploaded image alone.
8. Only after all required checks succeed for the same actor and profile version may the existing verification service receive a trusted attestation and mark the provider VERIFIED.

## Configuration state

The connector is not yet wired into production runtime and no API key/account/DPA has been supplied. It is therefore dormant. No live calls have been made, no provider has been verified, and public discovery remains governed by the existing fail-closed VERIFIED-only rule.

CIPC also provides its own APIVerse Companies API with OAuth 2.0 authorisation and subscription. That is a separate future direct integration option; no CIPC access has been provisioned.
