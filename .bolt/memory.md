# Project memory

## Product intent & audience

- WhatsApp messaging app on Cloudflare Workers using Green API as the WhatsApp gateway; user connects a Green API instance and expects live inbound/outbound message flow with minimal config.
- User is a non-technical founder ("100% tech novice") who originally built the platform via Google Jules (now discontinued) and later Lovable; all guidance must be click-through, no terminal/CLI.
- User arrived with a Lovable chat as the only context and doesn't understand how the app was built or deployed; assumes zero prior knowledge of GitHub/Cloudflare — explain deployments as button-click steps, never concepts.

## Brand personality & voice

- Brand: mrAI™.
- Tagline: Ask • Get It • Done.
- Descriptor: Your Personal AI Assistant on WhatsApp.
- Voice: plain, warm, direct, reassuring and action-oriented; no customer-facing jargon.
- Promise: the user asks naturally, mrAI does the work it is authorised and able to do, follows through and explains the result honestly.

## Visual design & UX direction

- WhatsApp is the primary customer home and default interface. Do not require a separate mrAI app or portal for ordinary customer use.
- Optional operator consoles, provider pages and legally required external steps may exist, but must not replace WhatsApp as the customer home; explain handoffs and return the customer to WhatsApp.
- Brand reference supplied by founder: circular dark navy badge, electric cyan-to-green ring and orbit, white mrAI lettering with green AI, WhatsApp mark, and the exact brand lines above. Use the supplied logo as the visual reference; do not invent a different identity.

## Decisions, constraints & rationale

- Webhook endpoint: `GET/POST /api/v25/webhook/greenapi` (`/whatsapp` alias also accepted); diagnostics at `/api/v25/webhook/greenapi/diag` reporting OK/MISCONFIGURED without exposing secrets.
- Required credentials (worker settings): `GREEN_API_INSTANCE_ID`, `GREEN_API_TOKEN`, `GREEN_API_URL`.
- Root cause of past "messages stopped flowing" incidents identified: setting variables alone is insufficient — Green API must be pointed at the webhook URL and have incoming-message notifications enabled (what Lovable did automatically via Green API's settings API).
- Built one-visit setup endpoint `GET /api/v25/webhook/greenapi/setup`: calls Green API settings API to register the webhook URL, enable inbound notifications, and report instance state (includes whether instance is authorized / QR scan needed). Replaces manual Green API console configuration.
- Webhook always acknowledges with success even when outbound reply fails; errors logged instead of returned so Green API never disables deliveries.
- Architecture: webhook → parsing → conversation/session engine → outbound reply via Green API; 58 passing tests including simulated full Green API outage mid-conversation; setup endpoint verified against simulated Green API.
- Deployment pivot: user moved away from the manual no-code GitHub → Cloudflare GUI path in favor of delegating deployment to Copilot via a ready-to-paste instruction script (wrangler-based: run tests, `wrangler whoami`, `wrangler deploy`, then verify `/diag` and `/setup` in browser). Script tells Copilot to create missing KV/D1 bindings and add secrets via `wrangler secret put` if diag reports them missing — never hardcode credentials.
- User is frustrated by back-and-forth; prefer minimal, decisive fixes over questions. When delegating to tools (Copilot etc.), user wants a single complete instruction script they can paste, with the assistant adjusting if the tool gets stuck.
- Debugging approach: simulate webhooks against the worker handler with mock bindings before touching deployment config; avoid redundant checks.
- If user reports a button/screen mismatch during any guided step, ask only for the exact spot and what they see, then unblock.

## Open questions & assumptions

- Awaiting result of the Copilot-driven deploy: whether tests passed, deploy succeeded, and what `/diag` and `/setup` returned.
- End-to-end flow still needs real-world verification (post-`/setup`, real WhatsApp message).
- Assumption: the three Green API credentials already exist as Cloudflare Worker secrets; if not, values must come from the user and be set via `wrangler secret put`.
- Assumption: Copilot has access to the full current codebase and wrangler.json; unresolved if the user's Copilot session lacks the local repo.
- Assumption: Green API instance is (or will be) QR-authorized; setup response reports authorization state if not.

## Authoritative product strategy

- Follow `docs/MRAI_PRODUCT_CONSTITUTION_WHATSAPP_FIRST.md` for the whole product and repository.
- mrAI is one personal AI assistant across a broad ecosystem, not a set of disconnected bots. Keep every opportunity with a credible lawful, commercial and delivery path; sequence work without silently cancelling viable products.
- WhatsApp is the primary customer home. Backend APIs, databases, specialist tools and justified external handoffs are allowed; do not force customers into another app for the core experience.
- Build and own differentiated software and workflows; integrate specialists where they are stronger. Test against incumbents rather than assuming WhatsApp alone wins.
- The cumulative ecosystem, familiar WhatsApp access and consent-based continuity are potential advantages that must be proven through reliable outcomes and repeat use.
- Never overstate capability or external completion. Distinguish planned, designed, implemented, tested, integrated, production-verified and customer-proven.
