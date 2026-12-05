# Project memory

## Product intent & audience

- WhatsApp messaging app on Cloudflare Workers using Green API as the WhatsApp gateway; user connects a Green API instance and expects live inbound/outbound message flow.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- Not yet inferred.

## Decisions, constraints & rationale

- Webhook endpoint: `GET/POST /api/v25/webhook/greenapi` (`/whatsapp` alias also accepted).
- Required credentials (worker settings): `GREEN_API_INSTANCE_ID`, `GREEN_API_TOKEN`, `GREEN_API_URL`.
- Added diagnostics endpoint at `/api/v25/webhook/greenapi/diag` reporting OK/MISCONFIGURED without exposing secrets.
- Added logging on the webhook for every incoming Green API event and failure.
- Architecture: webhook → parsing → conversation/session engine → outbound reply via Green API; verified by tests (53 passing) and full-pipeline simulation.
- Debugging approach: simulate webhooks against the worker handler with mock bindings before touching deployment config.

## Open questions & assumptions

- Root cause assumed to be deployment/config, not code: webhook URL in Green API console, missing credentials on deployed worker, or instance not in "authorized" state.
- Awaiting user confirmation from the `/diag` endpoint whether credentials are set.