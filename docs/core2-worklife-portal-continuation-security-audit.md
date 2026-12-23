# Core 2.0 — Official portal continuation and sensitive persistence audit

Status: **BLOCKED FOR BACKGROUND PORTAL EXECUTION AND SENSITIVE WORKLIFE DATA**

This audit records source-verified constraints. It does not enable portal automation or change production behaviour.

## 1. Existing shared execution boundary

Core already has one action approval and execution boundary:
- `src/core/execution/executionGateway.js` prepares actions through the existing ExecutionService.
- The approval binds actor, task, provider/domain/action, account target, immutable operation hash, preview hash, preview version and expiry.
- Execution rechecks the same binding, consumes the approval once, rechecks write ownership and delegates to ExecutionService.
- A successful provider result is distinguished from unknown/uncertain outcomes; receipt evidence is issued only when the provider supplies a reference.

Official portal continuation must extend this boundary, not introduce another approval or execution engine. A portal action must bind at least actor, task, exact authority and verified host, session identity, operation/action identifier, immutable prepared payload hash, preview hash/version, approval expiry, and a single-use continuation nonce. Any change to host, payload, task version, approval, consent or session invalidates continuation.

## 2. Browser Run bridge is not a durable authenticated portal session

The inspected `src/commerce/cloudflareBrowserRun.js` currently:
- acquires a Browser Run session for an individual operation;
- executes a supplied Playwright script;
- closes the acquired session in `finally`.

Its current interface does not expose durable actor/task-bound session persistence, a resumable Live View session, an authenticated continuation lease, or a verified return-to-WhatsApp callback. Its generic script parameter and allowed-domain guard are not an authority-specific form automation policy.

Therefore this bridge must not be repurposed as a logged-in government/employer portal continuation by passing dynamic AI-generated scripts or arbitrary user URLs. A separate source-backed managed-session implementation, if present elsewhere, must be inspected and reused before adding anything. Do not claim this bridge provides it.

## 3. Required shared continuation contract

The shared Core continuation coordinator must:
1. Accept only an existing Core task and an exact, already prepared action.
2. Resolve the authority and portal host from a reviewed, versioned registry entry; never accept a model- or user-supplied host as execution authority.
3. Verify a purpose-bound consent record and the existing Core approval for the exact payload and destination.
4. Create a short-lived, actor/task/action-bound continuation record with a cryptographically random one-time nonce. Persist only opaque session references and minimum safe metadata.
5. Hand the applicant a private, short-lived official-page session link. Passwords, OTPs, recovery codes and authentication secrets are entered by the applicant directly on the official page and are never inspected, captured, sent to WhatsApp/model prompts, or persisted by mrAI.
6. Resume only after a trusted session/continuation callback. Revalidate actor, task, portal host, consent, approval, payload hash/version, session expiry and nonce atomically before any action.
7. Run only a statically reviewed authority-and-operation-specific adapter with explicit field mappings, document allowlists, permitted navigation/actions, and stop points. No arbitrary scripts from AI output.
8. Stop for CAPTCHA, MFA, personal declaration, signature, biometric, payment confirmation, or any action the portal terms or law reserve to the applicant. Never bypass portal restrictions, rate limits or security controls.
9. Require an authoritative receipt or status lookup. A click, HTTP response, local state update or user-reported reference is not proof. Unknown outcomes enter reconciliation and are never blindly resubmitted.
10. Reuse the same coordinator for Government Services and WorkLife. No domain-specific duplicate portal/session/approval engines.

## 4. Sensitive task and journey persistence

Source inspection confirms:
- `src/core/tasks/d1TaskStore.js` serialises the complete task record with `JSON.stringify(record)` into `record_json`.
- `src/core/journeys/d1JourneyStore.js` does the same for complete journey data.
- WorkLife answers are currently held in journey `data.answers`, and the prepared action plus confirmed inputs are held on the task.
- The existing `src/vault/encryptedVaultStore.js` encrypts document bytes and metadata, but it is not currently wired as an encrypted record codec for Core task/journey payloads.

Consequently, grievance narratives, disciplinary information, pay details, identity data and pension/beneficiary information must not be collected into these plaintext task/journey payloads in production.

Required shared fix (not a WorkLife-specific vault):
- Introduce a versioned application-level encrypted record codec at the shared Core persistence boundary.
- Use authenticated encryption (AES-GCM or equivalent), fresh random nonces, and AAD binding at minimum schema, record kind, actor ID and record ID.
- Keep query/index columns limited to the minimum non-sensitive routing/state metadata; encrypt the full sensitive record payload.
- Support an explicit key identifier and controlled current/previous-key rotation and recovery. Never silently fall back to plaintext when encryption is required.
- Fail closed for sensitive journeys if encryption configuration or decryption is unavailable.
- Ensure logs, traces, error details and WhatsApp responses never include plaintext sensitive payloads.
- Define expiry/deletion and key-loss recovery behaviour before enabling sensitive records.

Acceptance tests must prove ciphertext-at-rest (including task answers and prepared inputs), authenticated decryption, wrong-actor/AAD rejection, tamper rejection, key rotation and recovery, no plaintext leakage in logs/errors, safe expiry/deletion, and backward compatibility for non-sensitive existing Core records.

## 5. Current decision

WorkLife remains preparation-only and must not be represented as a live filing service. Do not enable sensitive intake or external submission until the shared encrypted persistence and continuation contracts above are implemented and tested. No migration, merge, deployment or live submission is authorised by this audit.
