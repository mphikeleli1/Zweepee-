# mrAI full architecture audit — 12 December 2026

Audit base: `main` at `1120ca8b0c06e1d08fa41f277bdf7260575e0972`.

## Executive verdict

**mrAI has useful deterministic safety infrastructure, but the AI-understands / code-executes boundary is not yet enforced end to end.** This is broader than the employment bug and broader than the legacy phrase scenario packs.

The current implementation has three competing routing layers:
1. An AI front-door interpretation in the Worker.
2. Older raw-text, stateful and phrase-driven handlers in the Worker and WhatsApp session engine.
3. A later generic AI response/conductor path.

The front door is therefore not the single authority for free-form intent. A message can be classified by AI and then be reinterpreted by regexes, active-flow state, legacy Rule Book scenario code or direct provider handlers. In several places the later handler ignores the AI result.

**Do not describe the present system as fully AI-routed.** The correct target is one AI interpretation envelope, one typed dispatcher, and deterministic validators/executors behind that boundary.

## Scope examined

Source-level review covered the principal inbound Worker and WhatsApp session path; AI intent parsing and orchestration; employment/CV/job application flows; Rule Book and trades intake; Google Workspace/Gmail; execution service and D1 store; agent factory/personal/business agents; network discovery/interop/MCP; commerce and restaurant order/payment/refund/settlement modules; Paystack/PayFast/PayShap; transport; privacy/account erasure; Sentinel/anti-abuse; inbound action ledger/session locks; scheduled jobs; voice transcription/calling; and associated test coverage.

This is an architecture and code-path audit, not a live penetration test or independent certification of every third-party provider. External credentials, provider contracts, production account scopes, merchant ownership and real settlement accounts cannot be proven from source alone.

## Critical findings

### C1 — AI is not the sole selector for free-form intent

**Evidence**
- `src/worker.js` invokes `interpretMessage` for free text around lines 1144–1177.
- After that classification, the Worker still routes employment operations using raw text: CV delivery, resume/pause/cancel, CV approval/rejection, mandate enable/revoke, application approval/decline, application list, and pending employer-form answers.
- Google connection/status requests are intercepted by raw-text patterns earlier in the Worker (around lines 1039 and 1062), before the front-door interpretation.
- The session engine runs legacy Rule Book and scenario dispatchers before its generic AI fallback.
- The generic AI response fallback is late in the Worker/session path; it does not control handlers that have already returned.

**Risk:** AI can correctly identify a new or compound request, but a later raw-text handler can still consume it or mutate state. This is the root architectural reason local routing fixes keep revealing more failures.

### C2 — Active journeys can consume unrelated text as field answers

**Evidence**
- The heavyweight journey handler can save incoming text into the current step based on session state and narrow destination checks, without a complete AI answer decision for that exact step.
- Google Docs/Drive drafts, Gmail drafts and employer application question flows accept free-form text directly into their active draft/question fields.
- Job onboarding has its own regex-based answer classification and question advancement.

**Risk:** “I need work and KFC for supper” or another interruption can become a CV/profile answer, document body, email content or employer-form answer. A free-text answer may also be accepted when the user intended a new request.

**Required:** AI must classify the whole message against the exact pending question and state version. Only a complete answer may advance it. A new or mixed request must leave the journey unchanged and be queued separately. Deterministic code validates the extracted answer against the question schema.

### C3 — Approval, consent and destructive controls bypass AI interpretation

**Evidence**
- Employment mandate consent uses a fixed affirmative regex in the Worker before the general employment handler.
- CV approval/rejection and per-application approve/decline are recognized with exact raw-text patterns.
- `src/lib/sentinelGate.js` exposes yes/no phrase regex helpers.
- Account erasure is intercepted by exact phrase patterns in `sessionEngine.js` before the session engine's generic AI fallback (the Worker has already called the front-door interpreter), with a separate exact confirmation phrase.
- Google Workspace pending previews use direct YES/NO/CANCEL text checks.

**Risk:** An approval-like word can be applied to the wrong pending action, a stale preview or the wrong application; natural-language consent can be missed; an unrelated “yes” can be misinterpreted if the state is stale. Destructive account deletion is especially sensitive.

**Required:** AI classifies the user's meaning, but deterministic code must bind approval to the exact actor, action, payload hash, preview version, target reference and expiry. Require an explicit, fresh confirmation for destructive actions. If ambiguous or mismatched, do nothing and ask.

### C4 — The intent evidence validator does not prove the intent is correct

**Evidence**
- `normalizeInterpretation` checks that quoted evidence occurs in the message, and that entity values occur in the message.
- It does not independently prove that the evidence semantically supports the chosen intent.
- It accepts model-generated summaries. `buildOrchestrationTasks` uses evidence plus the model-generated summary when resolving destinations. A hallucinated destination in the summary can therefore influence route selection even when that destination is absent from the user's message.
- Entity keys are not restricted to a per-intent schema at the normalisation boundary.

**Risk:** A model can quote real words but assign the wrong intent, or introduce an unsupported destination in its summary. Substring grounding is necessary but not sufficient.

**Required:** Route selection must use a validated intent plus grounded evidence/entities only. Summaries are display text, never routing authority. Add per-intent entity schemas, semantic consistency checks, ambiguity handling and a clarification path. Do not use a second LLM to execute or invent facts.

### C5 — Rule Book and trades intake still perform natural-language intent detection with regex

**Evidence**
- `src/lib/ruleBookEngine.js` uses regex matchers to classify complaint/problem types and a phrase heuristic to detect a new request.
- `src/lib/tradesIntent.js` infers provider-seeking and quote intent from words such as “find”, “hire”, “quote”, “plumber”, etc.
- `src/employment/commands.js` defines a fixed list of phrases for job-search requests.
- `src/employment/jobOnboarding.js` infers user categories and answers using phrase/keyword regexes.

**Risk:** New wording, slang, spelling errors, voice transcription and multilingual input can be missed or sent to the wrong journey. Compound messages are particularly vulnerable.

**Boundary distinction:** Deterministic extraction/validation of numbers, currency, email formats, identifiers, dates and structured fields is appropriate after AI has identified the task and supplied grounded field candidates. Arithmetic, pricing rules, permission checks and state transitions must remain deterministic. Regex must not decide what the user wants.

### C6 — Runtime legacy phrase scenario packs are still active

**Evidence**
- Legacy heavyweight scenario handlers, round-two handlers and regression handlers run before the generic AI conductor.
- The earlier inbound audit counted approximately 81, 50 and 18 phrase/keyword scenario branches respectively in those modules.
- A truthfulness wrapper downgrades many legacy scenario outputs to preparation-only without verified provider receipts, but the phrase-driven routing still runs.

**Risk:** Demo/test scenario data and older destination-specific examples remain executable routing code. They can pre-empt new intents and create inconsistent experiences.

**Required:** Move examples to tests/fixtures. Only registered capability handlers and real Rule Books remain in runtime. A destination label or matching phrase is not an executable provider integration.

## High-priority findings

### H1 — AI interpretation is not passed as a mandatory contract to every handler

The Worker computes a front-door interpretation, but session-engine calls and several handlers still accept raw text as the primary routing input. The interface does not make it impossible to call a handler without an approved intent envelope.

**Required:** Introduce a mandatory immutable `InterpretationEnvelope` at the inbound boundary. Every free-text route receives that envelope plus the raw text only as source evidence. A handler must reject missing, stale, invalid or unsupported envelopes.

### H2 — Voice and media paths need the same semantic gate

Voice notes are transcribed and then should be treated as ordinary free-form text; transcription does not make them a trusted command. Images/documents may be processed by specialised extractors, but extracted text and model classifications must remain untrusted data until the user confirms document type or intended action.

**Required:** Feed voice transcripts through the same AI interpretation contract. For media, separate extraction from intent selection; require confirmation before sensitive profile changes, sharing, filing or execution.

### H3 — Structured buttons and numeric selections need freshness and ownership checks

Buttons, locations and exact numbered choices can be protocol events and need not be reinterpreted as free text. But they must be bound to the sender, current prompt, displayed option set, journey ID/state version and expiry. A stale “1” must not select a different action in a later flow.

**Required:** Signed/opaque action tokens or persisted one-time choice records; reject stale, replayed or cross-flow payloads. A bare number is deterministic only when it unambiguously maps to the immediately pending choice.

### H4 — Execution services have good safeguards, but caller authority must be narrowed

Positive controls observed:
- `ExecutionEngine` persists a prepared payload and hash, requires approval bound to the actor and exact payload hash, checks expiry and claims the execution state atomically.
- Provider timeout/uncertain outcomes are not blindly retried.
- Completion requires verified provider evidence.
- WhatsApp inbound action ledger provides event/action deduplication and reconciliation for uncertain outbound sends.
- Session locks serialize messages for one sender.
- Payment/order modules contain extensive status, reconciliation, refund and settlement guards.

Remaining concern:
- These safeguards protect execution after a request reaches them. They do not establish that the correct user intent selected the action.
- The execution service accepts an approval object from its caller. Ensure only the central dispatcher can construct it after a fresh AI interpretation and exact pending-action binding; do not expose a path where any internal caller can manufacture `approved: true`.
- Recheck every provider adapter for operation allowlists, actor/account ownership, payload schema, idempotency, timeout reconciliation and signed callbacks.

### H5 — Some capability declarations are not live integrations

The route registry includes destinations whose provider status is checked at runtime or marked as requiring a Rule Book. The canonical Rule Book registry is still much narrower than the destination catalogue. A declared destination, adapter class or URL is not evidence of live connectivity.

**Required:** Keep a capability registry with explicit states: `PREPARATION_ONLY`, `CONNECTED_READ_ONLY`, `CONNECTED_WRITE_REQUIRES_APPROVAL`, `LIVE_VERIFIED`, `DISABLED`. Require real provider health/credential checks before claiming an action is available. Do not present a staged vacancy or public click-and-collect page as a live employer/merchant integration.

### H6 — Deterministic job matching can rank; it cannot infer missing user facts

Job matching uses profile text and fixed keyword scoring. This is acceptable as a transparent deterministic ranking signal if the input profile is user-confirmed and the vacancy is current/source-verified. It is not a substitute for AI understanding of the user's role, skills, language or preferences, nor for source verification.

**Required:** AI may map the user's natural-language work history into structured candidate fields; the user must confirm material fields. Deterministic scoring ranks verified vacancies. Never invent experience, qualifications, eligibility or employer requirements.

### H7 — Operational failure and retry states need a single cross-capability contract

The repository contains strong local idempotency and uncertain-outcome handling, but separate subsystems own different state machines and recovery rules.

**Required:** Standardise the lifecycle across all write capabilities: `RECEIVED → UNDERSTOOD → NEEDS_CLARIFICATION / PREPARED → AWAITING_APPROVAL → EXECUTING → COMPLETED / FAILED / UNCERTAIN → RECONCILIATION`. Never auto-retry an uncertain external write without provider reconciliation. Persist the interpretation ID, action ID, actor, target, payload hash, approval evidence and provider receipt.

## Areas with sound foundations worth preserving

- AI intent output is constrained by an allowlist, JSON parsing, confidence bounds and message-evidence checks.
- The Worker fails closed if AI interpretation itself is unavailable.
- ExecutionEngine has payload hashing, expiry, actor binding, atomic claim and verified-completion checks.
- Inbound action ledger prevents duplicate handling and marks uncertain sends for reconciliation.
- Session lock serializes concurrent inbound messages.
- Payment, refund, settlement and courier modules include meaningful reconciliation/safety states.
- Google Workspace uses OAuth account tokens and has a shared approval/execution service for write actions.
- Provider gaps are sometimes explicitly reported as preparation-only rather than pretending an external action happened.

These foundations should be strengthened, not replaced.

## Target architecture — mandatory contract

### 1. Understand
Every free-form text message, including voice transcription, goes through AI. AI returns a strict structured envelope:
- message ID and active state version;
- one or more tasks, preserving order;
- allowed intent ID per task;
- exact evidence spans;
- grounded entities using a per-intent schema;
- missing fields and clarification need;
- answer-to-current-question decision;
- interruption/correction/cancellation/approval meaning;
- confidence and ambiguity state.

AI does not answer from imagined external facts and does not execute.

### 2. Validate
Deterministic code validates:
- schema and allowed intent;
- exact evidence offsets/quotes;
- entity types and grounding;
- task-to-intent consistency;
- state version and active question;
- actor, account and target ownership;
- action availability and permission;
- approval freshness, action identity and payload hash;
- idempotency and rate limits.

If anything is ambiguous or inconsistent: no state mutation, no provider call, ask one clear question.

### 3. Locate and prepare
A registered deterministic capability handler checks real sources and provider availability, gathers missing fields and prepares an immutable preview. No AI-created facts, invented vacancy, menu, price, balance, payment state or provider receipt.

### 4. Approve
AI interprets the user's approval language. Deterministic code binds it to the exact preview/action and requires a fresh, explicit decision from the correct actor. A CV approval is not application approval; application approval is not permission for another application; account deletion has its own separate confirmation.

### 5. Execute and track
Deterministic code executes with idempotency, atomic state transitions and provider-specific proof. A timeout is `UNCERTAIN`, not failure or success. Only verified provider evidence may be reported as completed.

### 6. Interrupt and resume
A new request never overwrites the active journey. Save the journey, process the new task separately, and offer resume later. Every free-text response is interpreted in context; every button/number selection is checked against its current one-time prompt.

## Implementation plan — safest order

1. **Central inbound contract:** make the validated AI envelope mandatory; remove pre-AI free-text intercepts for Google connect/status and account erasure; move all employment command and approval routes behind typed intents.
2. **Active journey isolation:** remove raw-text auto-consumption from every active journey (employment, Rule Books, trades, Google Docs/Drive/Gmail/Calendar, employer forms). Add pause/park/resume and exact state-version binding.
3. **Approval and consent service:** one central action-bound approval validator; separate consent scopes and per-application approvals; fresh confirmation for account deletion and destructive Google writes.
4. **Single dispatcher:** map allowed intents to registered capability IDs; route only from grounded evidence/entities. Summaries never affect routing.
5. **Retire legacy phrase routers:** move the legacy heavyweight/round-two/regression packs to tests; delete runtime phrase-based natural-language routing from employment, trades and Rule Book code.
6. **Capability truth registry:** audit each provider's real credentials, scopes, contract, production status, read/write capability, proof and rollback/reconciliation path.
7. **Cross-capability regression suite:** test compound messages, interruption, ambiguity, voice/slang/multilingual, model failure/disagreement, stale approvals, replay, duplicate webhooks, provider timeouts and recovery. Assert no side effect on every rejected/ambiguous case.
8. **Live staged rollout:** deploy behind a feature flag; run WhatsApp test cases; inspect D1/KV/action logs; gradually route capabilities through the central dispatcher. Do not delete old handlers until parity tests prove the replacement.

## Minimum acceptance tests

- “I need work and KFC for supper” while every kind of journey is awaiting an answer.
- A real answer to each active question, including natural-language variants.
- A new request, correction, interruption or mixed request during every active flow.
- Approval text with wrong action, wrong application reference, wrong account, stale preview, expired token or changed payload.
- “Yes” with no pending action; “no” during a content field; “cancel” inside a message that also asks for a new task.
- Voice transcript with slang, transcription errors and multiple tasks.
- Multilingual and code-switched messages.
- AI malformed output, low confidence, model disagreement and AI outage.
- Duplicate/replayed inbound webhook and concurrent messages.
- Provider timeout after acceptance; verify no blind retry and no false success.
- Cross-user/cross-account file, application, order and execution ID attempts.
- Destructive account deletion: request, separate confirmation, expiry, audit trail and recovery policy.
- Assert for every failure case: no unintended state change, no external write, no approval, no duplicate payment, no false completion.

## Test/deployment baseline at audit time

The current main commit's CI test run completed successfully: **682 tests passed, 0 failed**. The main deployment workflow also completed successfully. This confirms the existing suite passes; it does **not** establish that the suite covers the architecture risks above. New boundary-level and end-to-end tests are required before the routing redesign is considered safe.

## Final conclusion

The biggest risk is not that the AI model is occasionally wrong. It is that the architecture allows several other components to make a second, competing guess about what the user meant after AI has already interpreted the message.

Fix the boundary once. Make it impossible for free text to reach a capability without a validated AI interpretation. Keep all execution deterministic. Keep every approval tied to the exact action. Then the same rule protects employment, commerce, trades, Google Workspace, payments, government preparation and future capabilities.
