# mrAI outcome ownership and AI journey contract

**Status:** Required product and engineering contract. This document does not certify any vertical as connected or production-ready.

## Product rule

mrAI owns the user's request journey from the first natural-language message until the intended outcome is achieved, the user cancels or pauses, or an external decision-maker/provider becomes the remaining dependency.

AI must remain involved throughout that journey. AI is not limited to the first intent classification. It understands every new message, retains the goal and authorised context, adapts questions and explanations, handles corrections and interruptions, and keeps the user informed.

AI does not execute side effects. Deterministic application code alone performs validated, authorised and approved operations.

## Outcome examples

### Obtain a visa

mrAI should establish destination, purpose, nationality/residency facts needed for the route, timing and relevant circumstances; identify the appropriate official process; explain requirements; gather and check the user's information; prepare the application; help submit through an authorised channel; track status; and help the user respond to further requests.

The immigration authority decides whether to grant the visa. mrAI must never guarantee approval or invent official requirements. If direct submission or tracking is not technically and legally connected, it must say so and continue with the strongest available preparation and handoff.

### Obtain a liquor licence

mrAI should understand the business, premises, intended activity and licence sought; identify the relevant jurisdiction and official requirements; create a tailored checklist; gather and validate documents; coordinate required professionals, inspections or supporting steps; prepare the application; assist with authorised submission; and track outstanding actions and status.

The competent authority makes the licensing decision. mrAI must not claim to issue a licence or guarantee approval.

### Buy a bus ticket

mrAI should understand origin, destination, travel date, passenger details, timing and preferences; find available services; compare relevant options; confirm the selected fare and terms; obtain any required payment approval; book through an authorised provider; and deliver the confirmed ticket and trip details.

A search result or prepared booking is not a ticket. Completion requires a trusted booking confirmation.

### Sell a television

mrAI should understand the model, condition, accessories, location and seller's expectations; help prepare an accurate listing and asking price; show it for approval; publish it through the connected marketplace; manage buyer questions and offers; obtain the seller's decision; coordinate the approved payment and collection/delivery process; and confirm completion from reliable transaction evidence.

A drafted listing is not a sale. Do not claim payment or handover is complete without confirmation.

## AI's role on every turn

For each inbound message during a task, AI should interpret the full message in context and determine whether the user is:

- answering the current question;
- asking for an explanation, examples or options;
- correcting or replacing information;
- adding a related or independent task;
- changing the goal or topic;
- asking to pause, resume or cancel;
- responding to a proposed action or approval; or
- reporting an external event or outcome.

AI proposes the next useful conversational step: the next question, explanation, checklist, summary, review or follow-up. It must not ask again for information already established, and should normally ask one useful question at a time.

The journey is adaptive, not a fixed questionnaire. It must account for the user's actual answers, context, constraints, progress and available capabilities.

## Deterministic execution boundary

AI output is an untrusted proposal. Deterministic code must validate source evidence, schema, current state/version, capability availability, identity, permissions, policy and any required exact approval before acting.

Deterministic code owns authentication, durable state, audit, provider selection, document writes, submissions, bookings, messages, payments, listings and all other side effects. It also owns idempotency, replay protection, reconciliation and the recorded execution outcome.

The executor must not invoke an LLM. It receives only a persisted, validated and authorised operation. After execution, the confirmed result is returned to the AI conversation so mrAI can explain what happened and continue the journey.

Never treat a generic "yes" as approval for a different or changed action. Approval must identify the exact action and relevant target, amount, recipient or other material parameters.

## External dependencies and honest completion

mrAI must distinguish clearly between:
- **EXECUTABLE:** the required operation is connected and can be performed through an authorised integration.
- **PREPARATION_ONLY:** mrAI can gather, check and prepare, but cannot perform the external operation.
- **GUIDANCE_ONLY:** mrAI can explain and direct the user to an official or qualified channel.
- **NOT_CONNECTED:** no reliable workflow or provider connection is available yet.

An authority's approval, a provider's inventory, a payment settlement or a buyer's performance is outside mrAI's control. mrAI owns the coordination and follow-through, not the power to guarantee another party's decision or performance.

If an external outcome is uncertain, report it as pending/uncertain and reconcile it before retrying or claiming success. Never fabricate a submission reference, booking, ticket, licence, visa, payment or completed sale.

## Required journey lifecycle

1. Understand the user's desired outcome and constraints.
2. Identify all distinct tasks and dependencies in the request.
3. Check the real capability and provider availability for each task.
4. Explain any material limitations before the user relies on the workflow.
5. Ask adaptive, minimal questions and gather only necessary information.
6. Prepare the next step and show consequential details for review.
7. Obtain explicit, action-specific approval where required.
8. Execute only through deterministic, authorised code.
9. Verify and persist the provider/application outcome.
10. Bring the result back into the AI conversation; explain it and continue until completion, cancellation, pause or a clearly explained external dependency.

Users may correct information, change topic, add tasks, pause, resume or cancel without being trapped in a legacy flow. Independent tasks in one message must not be lost because another task is underway.

## Acceptance criteria

A vertical is not connected merely because it appears in a prompt, catalogue, registry, menu or Rule Book. Before calling it connected, demonstrate end-to-end tests proving:

1. Natural-language requests start the right outcome journey without depending on a memorised phrase list.
2. AI is invoked for every user turn in the journey, including answers, corrections, interruptions and follow-ups.
3. AI adapts the next step to the user's real answers and avoids redundant or compound questioning.
4. The journey supports multiple tasks, topic changes, pause/resume and cancellation.
5. State, evidence, permissions, policy and action-specific approval are checked deterministically.
6. No side effect occurs from model output alone.
7. The executor works without an AI binding and contains no model invocation.
8. Success is reported only after trusted confirmation; uncertain outcomes are reconciled.
9. Tests cover the whole WhatsApp experience, not just isolated functions.

## Current repository status

The Core 2 interpreter already processes inbound natural-language messages and requires independent model agreement for actionable tasks and active-journey answers. Core 3 also invokes the interpreter when planning each inbound event, and its executor is separate from the interpreter.

That is not yet proof that AI adapts every step of every existing Rule Book journey, nor that every listed vertical has a working provider integration. Existing fixed Rule Book question flows and incomplete capability adapters must be assessed and connected against this contract. This document records the required behaviour; it does not claim implementation or deployment.
