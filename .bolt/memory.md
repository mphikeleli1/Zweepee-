# Project memory

## Product intent & audience

- WhatsApp messaging app on Cloudflare Workers using Green API as the WhatsApp gateway; user connects a Green API instance and expects live inbound/outbound message flow with minimal config.
- User is a non-technical founder ("100% tech novice") who originally built the platform via Google Jules (now discontinued) and later Lovable; all guidance must be click-through, no terminal/CLI.

## Brand personality & voice

- Not yet inferred.

## Visual design & UX direction

- Not yet inferred.

## Decisions, constraints & rationale

- Webhook endpoint: `GET/POST /api/v25/webhook/greenapi` (`/whatsapp` alias also accepted); diagnostics at `/api/v25/webhook/greenapi/diag` reporting OK/MISCONFIGURED without exposing secrets.
- Required credentials (worker settings): `GREEN_API_INSTANCE_ID`, `GREEN_API_TOKEN`, `GREEN_API_URL`.
- Root cause of past "messages stopped flowing" incidents identified: setting variables alone is insufficient — Green API must be pointed at the webhook URL and have incoming-message notifications enabled (what Lovable did automatically via Green API's settings API).
- Built one-visit setup endpoint `GET /api/v25/webhook/greenapi/setup`: calls Green API settings API to register the webhook URL, enable inbound notifications, and report instance state (includes whether instance is authorized / QR scan needed). This replaces manual Green API console configuration.
- Webhook always acknowledges with success even when outbound reply fails; errors logged instead of returned so Green API never disables deliveries.
- Architecture: webhook → parsing → conversation/session engine → outbound reply via Green API; 58 passing tests including simulated full Green API outage mid-conversation; setup endpoint verified against simulated Green API.
- Deployment path given to user (no-code): push via Bolt GitHub integration → Cloudflare Workers auto-deploy from Git → set the three variables → visit `/setup` URL in browser → verify via `/diag`.
- User is frustrated by back-and-forth; prefer minimal, decisive fixes over questions; offer step-by-step guidance only when stuck.
- Debugging approach: simulate webhooks against the worker handler with mock bindings before touching deployment config; avoid redundant checks.

## Open questions & assumptions

- Unconfirmed whether user has redeployed and visited the `/setup` URL; end-to-end flow still needs real-world verification.
- Assumption: user can use Bolt's GitHub integration and Cloudflare dashboard GUI; if blocked (e.g., no GitHub account), a simpler handoff path may be needed.
- Assumption: Green API instance is (or will be) QR-authorized; setup response reports authorization state if not.