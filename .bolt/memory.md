# Project memory

## Product intent & audience

- WhatsApp messaging app on Cloudflare Workers using Green API as the WhatsApp gateway; user connects a Green API instance and expects live inbound/outbound message flow with zero config beyond the three Green API variables.
- User is a non-technical founder ("100% tech novice") who originally built the platform via Google Jules (now discontinued); all guidance must be click-through, no terminal/CLI.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- Not yet inferred.

## Decisions, constraints & rationale

- Webhook endpoint: `GET/POST /api/v25/webhook/greenapi` (`/whatsapp` alias also accepted); diagnostics at `/api/v25/webhook/greenapi/diag` reporting OK/MISCONFIGURED without exposing secrets.
- Required credentials (worker settings): `GREEN_API_INSTANCE_ID`, `GREEN_API_TOKEN`, `GREEN_API_URL`.
- Webhook always acknowledges with success even when outbound reply fails; errors are logged instead of returned, so Green API never marks the webhook unhealthy/disables deliveries (likely cause of prior "messages stopped flowing").
- Architecture: webhook → parsing → conversation/session engine → outbound reply via Green API; verified by tests (58 passing) including simulated full Green API outage mid-conversation.
- User context: a parallel Lovable app fixed live messages by only adding the Green API variables, but those changes never reached GitHub; this repo was aligned to that behavior — variables set ⇒ messages flow, nothing else required.
- Deployment path given to user (no-code): Bolt GitHub integration → push to existing repo → Cloudflare Workers "connect to Git" for auto-deploys → set the three variables → set Green API webhook URL → verify via `/diag`.
- User is frustrated by back-and-forth; prefer minimal, decisive fixes over questions; offer step-by-step guidance only when stuck.
- Debugging approach: simulate webhooks against the worker handler with mock bindings before touching deployment config; avoid redundant checks.

## Open questions & assumptions

- Unconfirmed whether user has completed export to GitHub / redeploy or whether live messages work end-to-end; readiness confirmable via `/diag`.
- Assumption: user can use Bolt's GitHub integration and Cloudflare dashboard GUI; if blocked (e.g., no GitHub account), a simpler handoff path may be needed.