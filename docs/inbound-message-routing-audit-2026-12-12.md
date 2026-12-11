# mrAI inbound-message routing audit — 12 December 2026

## Executive finding

**The inbound architecture does not yet enforce the agreed contract.** Free-form WhatsApp text is sent through the AI front door, but AI is not the authority that selects the handler. Several deterministic, phrase-driven handlers run before the AI fallback and can consume the message first. This is a structural design defect, not a missing synonym or a single employment bug.

The latest active-journey safeguard improves the employment path, but it does not fix the wider router. The repeated employment-question response is consistent with a model incorrectly classifying a compound message as an answer; the current independent check is not strong enough to reject that false classification in every case.

## Verified production call path

1. The WhatsApp webhook normalises incoming text and calls `interpretMessage` in `src/worker.js` (around lines 1144–1177).
2. The worker uses the AI result directly for only a narrow subset of employment routing. Other employment operations still use raw-text regexes and command matchers (around lines 1181–1559).
3. The worker then calls `WhatsAppSessionEngine.handleIncomingMessage` (around lines 1562–1597).
4. Inside the session engine, stateful Drive/Google flows and deterministic legacy routes can handle the message before the generic AI fallback.
5. The generic AI fallback in `src/whatsapp/sessionEngine.js` is late in the method. It is not the universal router; it is reached only if earlier deterministic branches return nothing.

**Result:** “Every message was sent to AI” is not the same as “AI decided what the message means.” The latter is the required architecture and is not consistently implemented.

## Confirmed routing defects

### 1. Active preparation journeys can swallow unrelated messages

`processLegacyHeavyweightRuleBookRequest` (around lines 239–307) reads `session.heavyweightJourney`. Unless a narrow destination-keyword check detects a different destination, it stores the entire incoming text as the answer to the current step and advances the journey. It does not require the AI to classify the message as an answer to that exact question.

This is a direct violation of interruption handling. A new request can be stored as preparation data.

### 2. Legacy phrase-driven scenario handlers run before AI

`handleIncomingMessage` calls, in order:

- `processHeavyweightRuleBookRequest`
- `processRound2RuleBookRequest`
- `processRegressionRuleBookRequest`
- a large in-method legacy scenario switch

The current source contains approximately:
- 81 phrase/keyword scenario branches in the legacy heavyweight handler;
- 50 phrase/keyword branches in `round2Handlers.js`;
- 18 phrase/keyword branches in `regressionHandlers.js`.

These are runtime routing paths, not merely test fixtures. They make known examples work by matching phrases, while unfamiliar wording and compound requests can be missed, misrouted or pre-empted before AI gets its turn.

The legacy heavyweight wrapper downgrades many canned scenario responses to preparation-only when there is no verifiable provider receipt. That truthfulness boundary is useful, but it does not fix the routing design.

### 3. Employment has a second, separate raw-text router

The worker's employment block still makes decisions using raw message regexes for CV delivery, resume/pause/cancel, profile lookups, CV approval/rejection, application mandate changes, application references, application lists and employer-question answers.

These controls may remain deterministic at execution time, but their meaning must first be identified by AI and bound to the correct saved action, question or application reference. A text fragment must not trigger a control simply because it matches a phrase pattern.

### 4. Google Workspace routes also pre-empt the AI conductor

Drive, Docs, Gmail and Calendar flows contain direct raw-text command checks and active draft handlers. These are valuable deterministic execution workflows, but they currently sit inside the same early-routing path. They need to receive an AI-validated typed intent, then use deterministic parsing/validation for file IDs, addresses, titles, dates, roles and approval state.

A structured WhatsApp button payload or a numbered selection that is demonstrably tied to the latest displayed options can remain a protocol event. Free-form text must not bypass AI.

### 5. The active-journey second check is not a sufficient proof

The current independent verifier classifies the message without journey context. If it returns no actionable task, the first model's active-answer classification can remain accepted. “No task found” is not proof that a message answers the current question.

For an active journey, two independent interpretations must agree that the **whole message** answers the exact pending question, with no separate request, and agree on the canonical answer value. Any disagreement, partial evidence, unsupported value, model failure or detected task must preserve the journey unchanged and route the new request or ask a clarification.

## Required target architecture

### A. One interpretation envelope per free-form message

The webhook should call the AI once for the primary interpretation and retain a validated envelope containing:
- all separately identified tasks, in the user's order;
- exact evidence spans grounded in the message;
- entities and missing information;
- whether the message answers the exact active question;
- whether it is a new request, interruption, correction, cancellation, approval or clarification;
- the relevant active journey identifier and expected state version.

Do not add command phrase dictionaries or try to anticipate every way a user may speak.

### B. AI chooses the route; deterministic code enforces it

The AI selects a typed route from the registered capability catalogue. Deterministic code then:
- validates the route against registered handlers and current permissions;
- validates evidence, required fields, state version and idempotency;
- performs calculations and API calls;
- checks approval and provider evidence;
- persists state only after validation;
- reports only provider-confirmed outcomes.

No execution-time LLM calls, invented values, or inferred approvals.

### C. Active journeys become interruptible

For every saved journey:
- AI must distinguish an answer to the current question from a new request or mixed request;
- only a complete, grounded answer to that exact question may advance it;
- a new request must leave the active journey unchanged and create a separate task;
- the user can later resume the parked journey;
- cancellation, pause, approval and consent must be interpreted by AI and then checked against the exact pending state/action by deterministic code.

### D. Retire runtime demo phrase packs

Move regression and round-two phrase scenarios into tests/fixtures. Keep verified Rule Books and real capability handlers. A destination's name or a phrase match is not proof that a provider is connected or an action is executable.

### E. Regression suite must test behaviour, not just example phrases

Required end-to-end cases:
- “I need work and KFC for supper” while the job profile is waiting for a yes/no/depends answer;
- an unrelated request during each active journey type;
- a genuine natural-language answer to the pending question;
- answer plus a new request in one message;
- user correction, cancellation and resume;
- approval text for the wrong action or stale reference;
- slang, spelling errors, voice transcription, multilingual input and ambiguous requests;
- AI unavailable, malformed output, model disagreement and low confidence;
- no state mutation, external call or approval on any rejected/ambiguous interpretation.

## Recommended implementation order

1. Make the interpretation envelope mandatory at the worker/session-engine boundary.
2. Add a single typed-intent dispatcher that maps validated intents to registered capability handlers.
3. Gate every free-text handler behind that dispatcher; retain deterministic field validation and execution.
4. Replace blind active-journey answer consumption with the strict agreement contract above.
5. Remove the runtime legacy phrase scenario packs; preserve their useful coverage as tests only.
6. Run the full suite, deploy, then verify with live WhatsApp tests while capturing production logs.

## Scope and limits of this audit

This is a source-level audit of the inbound WhatsApp text path and its directly invoked routing modules. It does not certify every provider adapter, payment workflow, scheduled task, media-upload path or external integration. No runtime code was changed by this audit document.

## Bottom line

The current system has an AI front door followed by multiple older phrase-driven routers. That is why local fixes keep exposing another routing problem. The correct fix is to make AI interpretation the sole selector for free-form intent, and make deterministic code the sole authority for execution.
