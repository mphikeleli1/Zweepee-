# mrAI Universal Voice and WhatsApp Live Calling

Status: **ARCHITECTURE DECISION RECORDED — NOT IMPLEMENTED OR ENABLED**

## Decision

Text messages, WhatsApp voice notes, and live WhatsApp calls are three transports into one mrAI conversation and one authoritative Core. Voice is not a second assistant, agent, memory, intent router, task engine, permission system, approval system, or execution runtime.

The existing Core remains authoritative for actor identity, consent, intent interpretation, clarification, task/journey state, approvals, execution, audit, idempotency, and recovery.

## Current repository facts

- `src/voice.js` already transcribes Green-API voice notes with Workers AI Whisper. The resulting text is intended to enter the ordinary message flow.
- `src/worker.js` currently imports the Green-API voice-note transcription path and a separate KrosAI outbound phone-call adapter.
- `src/whatsapp/transport.js` currently contains Green-API transport handling. This is not the Meta WhatsApp Business Calling API.
- The current outbound KrosAI adapter is not a WhatsApp live-call implementation and must not be repurposed as one.
- The active WorkLife branch must not silently switch the existing WhatsApp sender or provider.

## Target experience

A user opens the existing mrAI WhatsApp conversation and taps the native call icon. The user speaks naturally; mrAI answers aloud in the same call. The call and the WhatsApp chat resolve to the same verified actor and conversation context. After hanging up, the user can continue by text or voice note without restating the task.

The first release is inbound/user-initiated calls. Business-initiated calls are a later capability and require Meta's explicit call-permission flow, country/number eligibility, rate limits, and separate consent enforcement.

## Target architecture

1. **Meta Calling ingress and signalling adapter**
   - Dedicated, verified Meta WhatsApp Cloud API phone-number configuration.
   - Subscribe to and authenticate the Meta `calls` webhook.
   - Validate webhook signature, phone-number/account binding, event schema, timestamp, call ID, and replay/idempotency before accepting a call event.
   - Handle call connect, accept/reject, terminate, and status events through a provider-specific adapter.
   - Keep Graph API credentials server-side only.
   - Do not treat call-control webhooks as user intent or permission to execute a business action.

2. **Realtime media bridge**
   - Negotiate Meta's WebRTC SDP offer/answer and transport exactly as required by the currently supported Meta Calling API.
   - Evaluate Cloudflare Realtime SFU and its bidirectional WebSocket media adapters as the preferred Cloudflare-native media path. Confirm that Meta's WebRTC/ICE/DTLS-SRTP requirements interoperate with the SFU before committing to it.
   - The media bridge converts live call audio to bounded PCM frames for speech processing and converts generated speech back to the call.
   - It must not hold business authority or task state.
   - Use per-call isolated sessions, strict resource limits, call timeouts, cancellation, backpressure, and cleanup on termination.
   - Do not stream audio to an unapproved third party.

3. **Universal Conversation Layer**
   - Normalize a completed speech turn into the same inbound conversation envelope used by typed messages and transcribed voice notes.
   - Preserve verified actor ID, conversation ID, modality, turn ID, locale if reliably detected, and call-session reference.
   - Partial transcripts may be used for conversational responsiveness but must not trigger task mutations or external side effects. Only a final, bounded transcript becomes a user utterance.
   - Every free-form spoken utterance enters the universal Core AI intent gate. No keyword, transcript, or speech-confidence shortcut may bypass it.
   - Structured call lifecycle events may be handled by the transport layer only; they cannot approve or execute a user action.

4. **Shared Core**
   - Reuse existing Core intent interpretation, clarification, actor-bound memory, consent, task/journey lifecycle, action-specific approval, execution gateway, audit, idempotency, response outbox, and recovery.
   - A call is another conversation transport, not a new task owner.
   - If a user starts in text and calls, or calls and returns to text, resolve to the same actor and active task only after identity binding is verified.
   - If identity or context cannot be verified, fail closed and ask the user to continue in the authenticated WhatsApp thread.

5. **Speech output**
   - Convert Core-authored user-facing responses to speech using a pluggable TTS adapter.
   - The text response remains canonical; audio is its presentation.
   - Preserve user-facing language policy, avoid speaking hidden/internal tool output, and support interruption/barge-in, end-of-turn detection, and cancellation of stale speech.
   - Voice generation must not invent a more permissive answer than the Core response.

## Safety and privacy invariants

- The Core remains the only authority for tasks and external actions.
- Speaking "yes" is not a generic approval. Approval must still be bound to the exact action, actor, immutable payload, destination, and state version through the existing approval mechanism.
- No credentials, OTPs, recovery codes, payment secrets, or authentication fields may be requested, transcribed into persistent task state, sent to models, or logged.
- Do not record or retain raw call audio by default. If recording is ever introduced, it needs a separate explicit consent and retention design.
- Redact transcripts and provider payloads from ordinary logs. Persist only the minimum transcript/context required by existing Core policy and retention controls.
- Enforce per-actor concurrency, call duration, audio size/rate, request quotas, and abuse controls.
- On media, STT, TTS, webhook, identity, or Core failure: stop speech safely, do not execute side effects, and provide a clear recovery path in WhatsApp where possible.
- Human escalation, emergency routing, and regulated professional boundaries must be explicitly designed; never imply that mrAI is an emergency service or licensed professional.

## Provider and number strategy

The current repository uses Green-API for WhatsApp transport. WhatsApp Business Calling is a Meta Cloud API capability; Green-API message transport is not sufficient evidence that the existing sender supports calling.

Do not migrate or disconnect the current production/test sender as part of this feature. First provision a separate Meta Cloud API test sender/number, configure its webhook and calling capability, and prove inbound call interoperability. Only after that proof should we decide whether the launch sender can be migrated or whether a dedicated calling-enabled mrAI number is preferable.

Prefer direct Meta Cloud API signalling. Use Cloudflare Realtime as media infrastructure only if the protocol compatibility and operational requirements are verified. Avoid adding a call-centre aggregator unless direct implementation proves infeasible.

## Implementation gates

### Gate 0 — repository and platform compatibility
- Confirm current active branch/head and existing WhatsApp ingress architecture.
- Confirm Meta account, test sender, Cloud API version, permissions, webhook subscriptions, and number eligibility.
- Verify Cloudflare Realtime SFU can negotiate the exact Meta SDP/ICE profile and sustain bidirectional audio.
- Confirm supported speech-to-text and text-to-speech models, latency, languages (especially South African English and local language requirements), cost, and data handling.
- No production sender change.

### Gate 1 — inbound call transport only
- Dedicated test sender receives user-initiated calls.
- Signature-verified webhook and idempotent call lifecycle.
- Call can be accepted, rejected, and terminated safely.
- No Core task execution yet; test with a deterministic greeting and teardown.
- Prove media quality, latency, interruption, timeout, and resource cleanup.

### Gate 2 — Core-connected voice conversation
- Bind call to verified WhatsApp actor and conversation.
- Final speech turns enter the exact same Core ingress and AI gate as text.
- Core responses are spoken through TTS.
- Text/voice continuity and actor isolation tests pass.
- All approval and side-effect invariants pass.

### Gate 3 — controlled preview
- End-to-end preview test with synthetic/test accounts.
- Tests cover webhook signature/replay, call ID dedupe, actor mismatch, transcript injection, partial transcript suppression, barge-in, stale audio cancellation, task continuity, explicit approval, no generic YES approval, no side effect on failure, data minimisation, and cleanup.
- Real device tests on Android and iOS, with South African network conditions.
- Measured p50/p95 time-to-first-audio and end-to-end turn latency, cost per call minute, and failure rates.

### Gate 4 — launch readiness
- Verified number eligibility and Meta policy compliance.
- Secrets and separate preview/production configuration.
- Retention, privacy notice, consent, abuse, support and incident procedures.
- Capacity and per-user limits.
- Explicit owner approval before any production number migration, deployment, or outbound calling.

## Initial delivery scope

Build inbound live voice first. Do not start with outbound calling, call recording, telephony/PSTN bridging, multi-party calls, or a second agent. Keep voice-note transcription on the existing shared message path. Add live calling as a transport adapter only after Gate 0 confirms the media path.

## Evidence references

- Meta's WhatsApp Business Calling API supports inbound and outbound WhatsApp calls and exposes call media/signalling for application processing.
- Cloudflare Realtime SFU provides WebRTC media routing and bidirectional WebSocket media adapters that can deliver/ingest PCM audio. Interoperability with Meta's exact SDP/ICE profile remains an explicit Gate 0 test, not an assumption.
- South Africa is not among the documented exclusions for user-initiated WhatsApp Business Calling where Cloud API is supported. Business-initiated calls remain permission- and eligibility-gated.
