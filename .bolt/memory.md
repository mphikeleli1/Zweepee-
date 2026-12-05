# Project memory

## Product intent & audience

- WhatsApp messaging app on Cloudflare Workers using Green API as the WhatsApp gateway; user connects a Green API instance and expects live inbound/outbound message flow with zero config beyond the three Green API variables.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- Not yet inferred.

## Decisions, constraints & rationale

- Webhook endpoint: `GET/POST /api/v25/webhook/greenapi` (`/whatsapp` alias also accepted); diagnostics at `/api/v25/webhook/greenapi/diag` reporting OK/MISCONFIGURED without exposing secrets.
- Required credentials (worker settings): `GREEN_API_INSTANCE_ID`, `GREEN_API_TOKEN`, `GREEN_API_URL`.
- Webhook now always acknowledges with success even when outbound reply fails; errors are logged instead of returned, so Green API never marks the webhook unhealthy/disables deliveries (likely cause of prior "messages stopped flowing"). Temporary Green API outages no longer lose inbound messages.
- Architecture: webhook → parsing → conversation/session engine → outbound reply via Green API; verified by tests (58 passing) including simulated full Green API outage mid-conversation.
- User context: a parallel Lovable app fixed live messages by only adding the Green API variables, but those changes never reached GitHub (credits ran out); this repo was aligned to that behavior — variables set ⇒ messages flow, nothing else required.
- User is frustrated by back-and-forth; prefer minimal, decisive fixes over questions.
- Debugging approach: simulate webhooks against the worker handler with mock bindings before touching deployment config; avoid redundant checks (e.g., POST-only handler needs no curl/GET guard).

## Open questions & assumptions

- User must export/publish this project to GitHub manually (assistant cannot push), then redeploy the Worker and set the three variables; readiness confirmable via `/diag`.
- Not yet confirmed whether user has done the export/redeploy or whether live messages now work end-to-end.