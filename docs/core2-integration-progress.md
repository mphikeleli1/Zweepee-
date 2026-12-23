# Core 2.0 integration progress

Integration branch: `integration/core2-preserve-features-20261216`

Latest verified implementation commit: `9c7d9eea0c3aa80799716235f027986aa965f2c0`

Latest documentation commit includes the state-continuity audit; the current branch also includes the read-only legacy-state inventory and employer-registration checkpoint coverage.

Draft comparison PRs: #254 (Core source against integration branch) and #255 (integration branch against main). Neither is approved for merge or release.

## Verified complete
- Preserved the #252 baseline, including #247 blocked-operation recovery, #250 execution recovery, and #251 customer checkout handoff.
- Reconciled the migration directory, removed eight duplicate migration files, and retained the existing canonical 0055–0062 sequence.
- Corrected migration 0060 so approved application snapshot JSON/hash are copied through the employment application table rebuild.
- CI replays all 63 SQL migrations in filename order against disposable SQLite, seeds linked candidate/employer/vacancy/application/event/audit/notification records before 0060, verifies those records and approved snapshot evidence survive, verifies a second application to the same vacancy is allowed, verifies all five rebuilt named indexes are present, verifies the 0061 application-pack snapshot columns remain and the 0062 typed inbound payload column is applied, verifies notification deduplication is still enforced, and runs `PRAGMA foreign_key_check`.
- The feature catalogue now matches the preserved source tree rather than referring to nonexistent modules or omitting preserved modules.
- Core runtime accepts explicit deterministic capability adapters by exact capability ID. It rejects unknown or incomplete adapters; every adapter must implement `start()`, `advance()` and `reconcile()`.
- Each adapter must declare a unique `supportedIntents` allowlist limited to intents assigned to that capability. Runtime availability is derived from the adapter's actual allowlist, not from a broad capability-family label. The planner rejects an unsupported intent before task persistence, and dispatch independently checks the allowlist immediately before invoking `start()`.
- Employment adapter allowlist is explicit: `JOB_SEEKING`, `CV_REQUEST`, and `APPLICATION_ANSWER_CORRECTION`. This declares supported intent entry points; it does not claim every employment sub-feature is production-live.
- Added a state-continuity audit at `docs/core2-state-continuity-map.md`. It records the existing `mrai_journey_state` source, restored legacy session fields, separate business records and the missing Core bridge. This is an audit only; no state migration or cutover has occurred.\n- Added `createLegacyFoodStateStore()` as a fenced Core-side food-state writer primitive. Food patches use the exact D1 source version and SHA-256 hash, preserve unrelated session fields, and cannot directly replace mixed-service `blockedOperations`. Public restaurant retry claims are scoped to the exact `PUBLIC_RESTAURANT_ORDER` operation, use expiring leases/cooldowns, redact claim tokens from returned operation data, and reject uncertain/expired/non-food operations. Tests cover stale-write conflicts, preservation of unrelated Google operations, invalid checkout patches, exact KFC operation claims, lease renewal, branch-selection updates, and CAS conflicts. This writer is not imported by the Worker and is not a live Core food adapter or cutover.
- Added `inspectLegacyFoodState()` as a typed, read-only continuity contract for food checkout and public restaurant retry state. It validates basket/quote/pricing invariants, binds KFC branch selection to its exact saved operation, classifies mixed `blockedOperations` entries by kind, and redacts internal claim tokens. It is not a writer, importer or live food adapter; `migrationReady` remains false.\n- Added `inspectLegacyFoodState()` as a typed, read-only continuity contract for the food checkout and public restaurant retry state. It validates basket/quote/pricing invariants, binds KFC branch selection to its exact saved operation, classifies mixed `blockedOperations` entries by kind, and redacts internal claim tokens. It is not a writer, importer or live food adapter; `migrationReady` remains false.

## Latest CI evidence
GitHub Actions run `49823676140` completed successfully for exact implementation commit `9c7d9eea0c3aa80799716235f027986aa965f2c0`: 1,254 tests passed, all 63 SQL migrations replayed successfully, and `PRAGMA foreign_key_check` was clean. The run includes real webhook regressions proving a blocked KFC request restores its saved Sandton operation and Retry proceeds through branch selection to a verified menu. This is automated test evidence, not a live WhatsApp production test. Earlier full-suite evidence remains historical; the current run supersedes it.


- Added a provider-neutral typed WhatsApp inbound envelope at `src/core/transport/inboundEnvelope.js`. It preserves the original provider/event/actor identity and timestamp and distinguishes text, button, location, audio, document and image events. Media is represented only by opaque references; raw bytes and credentials are not accepted as content. Invalid identity, timestamps, coordinates, lengths and media references fail closed. Unit coverage is in `tests/core-v2-inbound-envelope.test.js`. This is a tested contract layer, not yet wired into the Worker or the Core coordinator; current production ingress remains legacy.

## Not complete — release blockers
- `src/worker.js` does not import or call `createCoreV2Runtime`. The authenticated webhook still parses Green-API/Meta messages, performs voice transcription and document/menu-photo special handling, constructs `WhatsAppSessionEngine`, runs the legacy front-door interpretation, and then calls `sessionEngine.handleIncomingMessage()`. The same legacy session engine is also instantiated in other webhook paths. This confirms the new Core is not yet on production ingress.
- The Worker’s existing inbound side-effect ledger, sender-lock/fencing, document intake, voice transcription, button/location handling and menu-photo extraction are production responsibilities that must be explicitly preserved or moved behind Core-owned deterministic adapters before replacing the handler. The new Core inbound event store is separate; it is not yet a drop-in replacement for those controls.
- No non-employment capability adapters have been implemented. Food ordering/delivery, Google, transport, payments, commerce, business services, travel and other preserved service families are not yet executable through Core 2.0.
- The current Core task/journey model has not yet been reconciled with all legacy KV, D1, Durable Object, queue, basket, order, approval, payment and provider-recovery state. The new compatibility reader only reads the durable `mrai_journey_state` checkpoint; the inventory is metadata-only and explicitly marks migration as not ready.
- Production Cloudflare D1 applied-migration ledger and live schema have not been independently reconciled.
- No full Worker dry-run or live WhatsApp Core 2.0 ingress test has been performed.
- No merge, production migration, secret change or deployment has occurred.

## Next engineering sequence
1. Reconcile the actual Cloudflare D1 applied-migration ledger/schema and indexes against the repository; prepare rollback/recovery evidence before any production migration proposal.
2. Complete a handler-by-handler ingress inventory, then define typed Core inbound events for text, voice transcription, buttons, locations, documents/media and provider callbacks, preserving original event identity, sender fencing and idempotency.
3. Extend the read-only compatibility layer from metadata inventory to a typed, conflict-detecting continuity contract for the exact legacy state shapes documented in `docs/core2-state-continuity-map.md`; retain each existing business table as authoritative until a reviewed ownership change.
4. Port service families into explicit deterministic capability adapters, preserving their existing state and provider safeguards. No legacy phrase router/session engine fallback.
5. Add adapter parity and real-world interruption/retry/replay tests for each service family.
6. Replace the Worker inbound route with a thin authenticated/deduplicated transport boundary that calls Core 2.0 only. Do not cut over while any preserved feature lacks a working Core adapter.
7. Add architecture tests forbidding production ingress from importing/calling legacy phrase routing and session orchestration.
8. Run full tests, migration rehearsal, Worker dry-run and independent review against one exact commit.
9. Keep production untouched until every release gate passes and explicit owner approval is given.

## Authoritative status update — 17 December 2026

This section supersedes the earlier ingress status above.

- PR #258 (WhatsApp Worker → Core 2.0 interpretation bridge) was merged into the feature-preserving integration branch. The full integration release PR #255 was then merged to `main` as commit `0effc0b607f974d033810be83a8a1bb586f81478`.
- The Worker's production natural-language classifier now defaults to `interpretWhatsAppWithCore` from `src/core/compatibility/whatsappIntentBridge.js`. That bridge calls Core's `interpretInboundMessage`, then adapts its validated intent, evidence and entities to the existing deterministic handler contract.
- Core 2.0 is the natural-language interpretation gate, not a replacement for the existing service execution layer. Deterministic handlers retain validation, authorization, approvals, state changes and external side effects. Do not route all services through the Core capability coordinator until each adapter is complete and parity-tested.
- Existing WhatsApp media preprocessing, sender fencing, idempotency, session/state continuity, recovery and the established service handlers remain in place. Food, payments/refunds, delivery, employment, heavyweights, NSFAS, Rule Books, Google and transport are preserved as execution paths.
- On the release head, GitHub Actions passed the full `npm test` suite (1,309 tests) and `npm run validate:migrations`. The Cloudflare Worker `wrangler deploy --dry-run` build also passed. The production deployment workflow remains push-to-main only and retains the production reviewer gate and encrypted D1 backup before migrations.
- These checks establish code/test/build readiness; they do not establish that production D1 migrations or the Worker deployment have completed. No live WhatsApp Core 2.0 production test is claimed here.


## Authoritative status update — 23 December 2026

This section supersedes older statements that the Worker has no Core bridge calls at all.

- `src/worker.js` imports `createWorkerCoreBridge` and invokes it in guarded/special paths: the Green-API approval-button handoff, the secure client-document relationship route, and the opt-in production/preview handoff.
- The bridge factory imports and instantiates `createCoreV2Runtime`; the WhatsApp bridge calls `runtime.coordinateInboundEnvelope()`. The source composition chain therefore exists.
- This is **not** universal Core ownership of WhatsApp ingress. The ordinary inbound path still retains the existing legacy session engine and deterministic service handlers. Core handoff remains conditional/opt-in, and the existing Worker AI front door remains in place.
- The production Wrangler configuration currently maps both `DB` and `CORE_DB` to the same D1 database ID. This is not isolation. The runtime requires `CORE_DB`, but a binding alias does not satisfy the separate-database requirement. Do not enable the production Core handoff or apply `migrations/core/` until Cloudflare provisions a genuinely separate D1 database.
- The dedicated Core migration chain already exists in `migrations/core/`; the root Worker migration chain is separate. The setup guide records the ordered Core chain and the required provisioning sequence.
- The architecture audit now follows the actual Worker → bridge factory → Core runtime → WhatsApp bridge → inbound coordinator composition chain, reports database-isolation state, and treats a shared DB ID as a migration gate failure.
- Source changes and documentation are saved on `fix/whatsapp-greeting-capability-and-pending-owner`. No tests/builds were run for these latest edits. No migration, merge, or deployment occurred.

### Remaining source work before Cloudflare

1. Finish the Core-side typed legacy-state continuity and handover contracts without changing ownership of live Worker records.
2. Continue moving service capabilities behind explicit Core adapters, reusing existing deterministic service implementations and stores.
3. Preserve the single AI interpretation boundary, sender fencing, inbound deduplication, approval binding and fail-closed behavior.
4. Complete universal ingress cutover only after the adapter and state parity work is finished. Keep it disabled while the Core DB is shared.
5. Later, provision the separate D1 database, configure the real binding ID, apply only the dedicated Core migration chain, and verify the live D1 schema before requesting cutover approval.


## Cross-database handover schema gap closed — 23 December 2026

Inspection of the actual coordinator SQL found that `createCrossDatabaseLegacyHandover().commitCore()` writes to `core_v2_legacy_handover_receipts`, but that table was absent from the dedicated `migrations/core/` chain. Added `migrations/core/0023_core_v2_legacy_handover_receipts.sql` with:
- one receipt per Worker handover intent;
- actor/journey composite foreign key to `core_v2_journeys`;
- source version/hash and committed Core record hash;
- actor/time lookup index.

The isolated Core migration rehearsal now requires this table to exist and checks its foreign keys. This closes a real source/schema mismatch. It has not been run; no Cloudflare D1 schema has changed. The cross-database handover coordinator remains unused by live routing pending separate DB provisioning, recovery-runner verification and explicit cutover approval.


## Runtime database-isolation fail-closed guard — 23 December 2026

A second isolation gap was found: the runtime checked that `CORE_DB` existed and rejected a missing binding, but a binding aliasing the Worker's physical D1 database still satisfied that check. The source now also requires `CORE_DB_ISOLATION_CONFIRMED=true` before constructing Core stores.

This is an operator attestation, not automatic proof. It must remain unset until Cloudflare provisioning is complete and the two actual D1 database IDs have been checked and confirmed different. The static architecture audit now also requires the runtime guard. Core will not initialise merely because a same-database alias is present.

## Typed inbound adapter inventory — 23 December 2026

A fresh source trace of the current branch confirms the typed Core coordinator is reachable through the bridge, but modality coverage is not complete:

- **BUTTON:** Core runtime installs a deterministic router for the existing merchant approval, collection confirmation and task-approval button adapters. Unknown button IDs fail closed.
- **LOCATION:** The provider parser extracts coordinates and optional address, and the canonical envelope validates them. No Core LOCATION handler is registered by the Worker bridge factory.
- **AUDIO:** The existing Worker downloads/transcribes voice notes before the ordinary text interpretation path. The resulting transcript is text evidence; no Core AUDIO handler is registered.
- **DOCUMENT / IMAGE:** The Worker retains existing special handling, including secure client document intake and menu-photo extraction. No general Core DOCUMENT or IMAGE handler is registered.
- The typed coordinator requires both `handle()` and `reconcile()` for every registered modality. Missing adapters return `INBOUND_MODALITY_ADAPTER_UNAVAILABLE`; they do not silently fall back to legacy processing.

This is an adapter-coverage inventory, not permission to cut over. The existing Worker media handlers remain authoritative until each behavior has a deterministic Core adapter with equivalent identity, consent, ownership, storage, validation and recovery protections. Do not flatten media into text, copy provider download URLs into Core records, or duplicate the existing handlers. The next implementation step is to extract reusable, provider-neutral handler contracts around the existing Worker processing functions, then register them only when both handling and reconciliation are implemented.

## Existing document and image route boundaries — 23 December 2026

A source trace of the live Worker handlers confirms that these are not generic media processors that can safely be registered as Core modality adapters yet:

- **Secure client documents:** the existing route verifies an active professional-client relationship, resolves the unique engagement, and authorizes the document action before proceeding. It is a special Worker route, not a general document intake adapter. The bridge is currently constructed with empty `modalityAdapters`; it does not route the document through the typed coordinator.
- **Candidate CV uploads:** existing handling depends on the employment onboarding state, private CV storage, PDF signature validation, candidate identity registration and a pending-review status. Reusing it requires preserving that exact state and owner boundary; a generic DOCUMENT adapter cannot simply save a media reference.
- **Restaurant menu images:** `extractRestaurantMenuFromImage` downloads only from trusted Green-API hosts, enforces MIME and 5 MB limits, uses the configured vision model, and produces an unconfirmed text draft only during the active menu-items step. It is not a general image understanding or publishing capability.
- **Other images/documents:** the transport parser currently reduces several media events to descriptive text for the legacy chat path. That description is not an opaque durable media reference and must not be mistaken for a Core media payload.

Therefore no DOCUMENT or IMAGE adapter is registered. The safe next extraction boundary is the **media custody contract**: authenticated provider event identity, bounded download and MIME validation, private object storage, opaque object reference, owner/consent binding, and a deterministic reconciliation receipt. Existing domain workflows (client engagement, candidate CV, restaurant menu) must remain separate consumers of that shared custody contract. This avoids duplicating downloads/storage and prevents a generic media adapter from bypassing each workflow's approval rules.

No media is being copied, persisted, shared or reinterpreted by this documentation change. Legacy routes remain unchanged pending explicit Core cutover.

## Shared media custody foundation — 23 December 2026

Added `src/core/transport/mediaCustodyAdapter.js` as the provider-neutral DOCUMENT/IMAGE custody boundary. It requires:
- authenticated actor/provider/event identity matching the canonical envelope;
- an explicit workflow purpose and allowlisted private-vault category;
- a recorded, event-bound consent result (a boolean is not accepted);
- a provider-specific resolver that owns URL allowlisting, redirect rejection and bounded download;
- strict file type/name/size checks before storage (10 MB maximum; supported PDF, DOC/DOCX, TXT/MD, JPEG and PNG);
- a fresh sender-ownership fence immediately before the durable write;
- an idempotent private custody store keyed by provider + event + actor.

The adapter returns only the private store's item reference/metadata; it never returns provider URLs or public object URLs. Recovery looks up the original event binding and never blindly downloads or stores again after an uncertain write.

**Not yet wired or production-ready:** the repository's existing encrypted Vault store provides private encrypted file storage but does not yet expose atomic `putOnce` / `findBySourceEvent` operations. The provider media download adapters and workflow-specific consent/purpose resolvers also remain to be implemented. Therefore this adapter is intentionally not registered in Core runtime and no existing client-document, candidate-CV or menu-image route has been changed. The next implementation step is the idempotent custody index over the existing encrypted Vault, followed by provider resolvers and workflow-specific consumers.

### Media custody implementation update — 23 December 2026

The shared custody foundation has progressed beyond the initial contract:

- `src/vault/encryptedVaultStore.js` now supports optional source-event idempotency and encrypted custody metadata. Ordinary existing Vault writes retain their old SQL path and do not require migration 0093.
- `migrations/0093_mrai_vault_media_source_event.sql` adds a nullable, unique per-owner source-event key. Existing Vault rows remain valid. This migration is source only and has not been applied.
- `createVaultMediaCustodyStore()` in `src/core/transport/mediaCustodyAdapter.js` derives a keyed event identifier and binds each provider/event/actor to one encrypted Vault item. Replays return the same item; conflicting event reuse is rejected.
- `src/whatsapp/greenApiMediaReferenceRegistry.js` provides a request-scoped opaque Green-API media reference, trusted-host validation, redirect rejection and bounded 10 MB streaming. Raw download URLs stay in the request-local registry and do not enter Core envelopes or durable records.
- The custody adapter requires a verified sender fence before download and again before storage, explicit workflow purpose/category, event-bound consent evidence, strict file checks and lookup-only recovery after uncertain writes.

**Core typed-modality registration remains deliberately disabled.** The three existing Green-API workflows continue to use their established authorisation and domain logic, now sharing the same safe provider download boundary. The generic Core custody adapter still requires explicit event-bound purpose/consent providers and an ownership-fenced Vault store before it can be registered. Meta media needs its configured access token and inbound media mapping. No workflow was replaced, no approval rule was weakened, and the Core database-isolation gate remains unchanged. Do not apply migration 0093 or enable generic Core custody until those bindings are complete and the migration is reviewed.

### Shared media route consolidation and recovery hardening — 23 December 2026

The existing Green-API workflows now share the same bounded request-scoped downloader:
- Secure client engagement documents use `saveWhatsAppDocumentToVault()`, now backed by the shared resolver and bound to the inbound event ID.
- Candidate CV uploads use the shared resolver before the existing signature validation, private Vault/KV storage, extraction and candidate-confirmation workflow. The inbound event ID is passed through; a missing CV filename can be safely derived from the declared supported MIME type, while actual bytes still have to pass signature checks.
- Restaurant menu images use the shared resolver before the existing 5 MB image limit, MIME check and vision extraction. Extracted content remains an unconfirmed draft.

The Vault's source-event replay check now compares a SHA-256 digest of the actual bytes and the workflow/custody metadata, not merely filename and size. Reuse of one event key for different content or a different provider/workflow is rejected. Typed inbound recovery now catches adapter reconciliation exceptions and records a retry-safe recovery result rather than allowing the exception to escape the coordinator.

**Remaining activation requirements, not code to guess at:** Meta media needs the actual configured Graph API access token/version and a normalized Meta media event from the Worker. Core's generic DOCUMENT/IMAGE adapter needs an explicit event-bound consent provider, a verified workflow-purpose resolver and an ownership-fenced Vault store; it is not registered by default. The D1+R2 write is not a cross-service atomic transaction, so hard-crash orphan-object cleanup remains a separate storage-maintenance requirement. Migration 0093 remains unapplied. No tests/builds/deployments were run.


### Meta document/image intake wired to the existing secure engagement route — 23 December 2026

The Worker now normalizes Meta Cloud API `document` and `image` message objects into request-local media metadata (media ID, declared MIME type and safe filename) and sends them through the same existing relationship-checked professional engagement upload path as Green-API. The provider media ID is not copied into a Core record or treated as a public URL.

`saveWhatsAppDocumentToVault()` now selects the provider-specific resolver:
- Green-API continues to use its trusted-host URL resolver.
- Meta uses `createMetaMediaResolver()`, which resolves the media ID through Graph API, validates the returned HTTPS download host, rejects redirects, bounds download size/time, and keeps the access token and signed URL inside the adapter.
- Both paths still require the existing engagement relationship and `UPLOAD_DOCUMENTS` authorization before the Vault write, and the encrypted Vault checks actual file bytes/MIME before accepting the document.

Meta runtime configuration is intentionally explicit: `META_WHATSAPP_ACCESS_TOKEN` and `META_GRAPH_API_VERSION`. If either is absent or invalid, the upload fails closed and tells the sender that the file was not saved. No token or signed URL is logged or persisted.

This is source integration only. It does not enable the generic Core DOCUMENT/IMAGE modality adapter, does not change Core database isolation, and does not apply migration 0093. Meta upload behavior has not been runtime-tested; verify the Meta app permissions, configured token/version and a real signed webhook in a controlled preview before enabling this route in production. No tests, builds, deployments or migrations were run.


### Shared Core protocol-button ingress — 23 December 2026

The Worker now sends every recognised `core:v1:` structured button callback through the same authenticated Core bridge, rather than reserving the Core route for task-approval IDs alone. Core's deterministic button router remains the authority:
- merchant approval IDs go to the universal merchant approval adapter;
- merchant collection-confirmation IDs go to the collection adapter;
- task-approval IDs go to the approval adapter and still require the execution service;
- unknown or unregistered Core protocol IDs fail closed as unsupported.

This is not a generic approval shortcut. The opaque callback ID is resolved against the matching Core-owned pending record; ordinary text such as "yes" is not converted into a button event. The existing sender lock, Worker inbound claim, event identity and Core DB isolation checks remain in force. Meta button callbacks remain disabled on this path until the transport can provide a confirmed outbound receipt.

The general Core feature flag can enable registered Core protocol buttons; the dedicated approval flag remains sufficient for the task-approval path. This source change does not enable Core in Cloudflare or bypass the separate-database attestation. No tests/builds/deployments/migrations were run.


### Core ingress connection map after protocol-button integration — 23 December 2026

The Worker-to-Core source paths now have these explicit boundaries:

| Inbound type | Current source connection | Boundary |
|---|---|---|
| Free-form text | Existing Worker AI interpretation is validator-bound and handed to Core through `handleFrontDoor()` when the Core feature gate is enabled | One AI interpretation; Core validates and coordinates the result |
| Voice note | Existing Worker transcription produces text, then uses the same AI interpretation and Core text handoff | Transcript only; no separate AUDIO adapter is registered |
| Core protocol buttons | All `core:v1:` callbacks enter the Core typed BUTTON coordinator | Only registered deterministic IDs execute; unknown IDs fail closed |
| Professional client documents/images | Existing relationship- and permission-checked route records the Vault item through the Core professional-work record API | Existing secure engagement workflow only; not a generic Core media adapter |
| Other document/image workflows | Existing domain-specific Worker handlers remain in place | No generic Core adapter is registered |
| Location shares | Parsed and validated by the Worker, but not connected to a Core workflow | No active Core task/location evidence contract exists; do not fabricate one |

The source-level handoff is not a production cutover. Core remains disabled until the Worker and Core D1 IDs are verified as distinct and the operator isolation attestation is set in Cloudflare. The Worker feature flags must remain off until that gate is completed. Migration 0093 and the separate Core migration chain remain unapplied. No tests/builds/deployments were run.

## Marketplace Core integration

- Added `src/core/adapters/marketplacePreparationTaskAdapter.js` and registered it in the Core task and journey adapter maps.
- Canonical `SELL_ITEM` and `BUY_USED_ITEM` tasks now enter the same Core task/journey lifecycle as other Core capabilities; no Marketplace phrase parser or parallel session flow was added.
- The adapter captures item, condition, asking price or buyer budget, and suburb/town into the actor-owned Core task record, with durable journey checkpoints and reconciliation.
- Scope is explicitly preparation-only. It does **not** publish seller listings, perform live listing discovery, expose buyer/seller contact details, create enquiries or conversations, take payment, or arrange delivery.
- Existing `src/trust/p2pFeatures.js` uses in-memory trust/escrow state and is not a safe durable Marketplace transaction service. It is not wired into Core, and its escrow behaviour is not activated.
- The current branch contains no durable Marketplace listing/enquiry store or Marketplace-specific migration. Those are still required before real listing publication, discovery, and buyer-seller inbox/conversations can be connected.
- Retail shopping remains mapped to the existing `commerce.retail` capability; it is not folded into the second-hand Marketplace capability.
- No tests, builds, migrations, merges, or deployments were run as part of this source integration.


## Marketplace legacy execution retired — 23 December 2026

- Removed the legacy P2P/A2A commerce engine imports and instances from the WhatsApp session engine. Grounded `SELL_ITEM` and `BUY_USED_ITEM` requests now fail closed in that legacy path; they cannot create listings, searches, enquiries, negotiations or transactions there.
- Retired the legacy MCP Marketplace endpoint. `/api/v25/mcp/rpc` and `/api/v25/mcp/tools` now return HTTP 410 and cannot expose legacy offer registration, negotiation or checkout tools.
- The Core Marketplace preparation adapter remains the only active Marketplace task adapter. It stores seller/buyer preparation in Core task/journey records and does not publish listings or execute transactions.
- The old `P2PCommerceEngine`, `A2ACommerceEngine` and MCP adapter source files are retained temporarily as unreferenced legacy modules pending a complete repository-wide reference and test inventory; they are not imported by the Worker or WhatsApp session engine after this change.
- The old in-memory escrow implementation remains inactive and is not a payment provider or source of transaction truth. mrAI must never hold customer funds; any regulated custody/escrow must be performed by an appropriately licensed external provider.
- Source changes are saved on `fix/whatsapp-greeting-capability-and-pending-owner`. No tests, builds, migrations, merge or deployment were run. This is source-level retirement, not live WhatsApp verification.


## Durable Core Marketplace foundation — 23 December 2026

- Added dedicated Core migration `0024_core_v2_marketplace.sql` for seller listings, buyer search requests, enquiries and role-bound enquiry messages. It is part of the isolated `migrations/core/` chain only; it has not been applied to any database.
- Added `createD1MarketplaceStore()` with actor-owned seller draft and buyer-request persistence, published-listing search with locality/category/budget constraints and relevance ranking, single-enquiry-per-buyer/listing deduplication, buyer/seller membership checks for messages, idempotency keys, enquiry state transitions and seller listing withdrawal.
- Marketplace seller drafts and buyer requests are now written to the durable Core store by the existing Marketplace task adapter. Buyer preparation also searches currently published Core listings and attaches the grounded matching records to the prepared task.
- Publication is deliberately gated on a consumed, unexpired, task-bound Core approval whose action and target identify the exact listing and whose state version matches the draft. Seller contact consent is required separately. Search results do not disclose seller actor IDs or contact details.
- Core runtime now exposes actor-scoped Marketplace store operations for search, publication, withdrawal, enquiry creation, enquiry messaging, enquiry status and enquiry listing. These are runtime methods, not yet exposed as a complete WhatsApp-facing Marketplace journey.
- **Still not complete:** no registered provider/action UI currently issues the exact Marketplace publication approval; no WhatsApp-facing listing/enquiry workflow or notification delivery is connected; contact sharing remains disabled; no payment, escrow, sale settlement, collection or delivery is implemented. mrAI does not hold funds.
- The old P2P/A2A modules remain unreferenced legacy source pending repository-wide reference cleanup. The legacy WhatsApp and MCP execution routes remain retired.
- Source saved on `fix/whatsapp-greeting-capability-and-pending-owner`. No tests/builds, migration apply, merge or deployment performed. The shared physical Worker/Core D1 binding remains a hard activation blocker.


## Marketplace WhatsApp publication approval — 23 December 2026

- Added a listing-specific approval preparation method in Core. It binds a single-use approval to the seller actor, source task, exact listing ID, listing version, and SHA-256 payload/preview hashes. The approval expires after 15 minutes.
- Added a dedicated typed BUTTON adapter for `core:v1:marketplace-publish:`. It resolves the opaque button reference against the authenticated actor's Core approval record, consumes the exact binding once, and only then publishes the matching seller-owned listing.
- Registered the Marketplace approval button adapter in Core's typed inbound router. It does not use free-form text or generic YES as approval.
- Added a Green-API WhatsApp approval prompt showing the item, condition, asking price and location. The seller must press **Publish listing** to publish. The prompt explicitly states that contact details remain private and that no payment, sale, collection or delivery is started.
- Seller contact sharing is now explicitly **off** when a listing is published. Publication does not grant buyers access to the seller's phone number or personal contact details.
- The Worker now sends a publication confirmation after the Core approval button succeeds. The Worker sender-fence check is applied before that confirmation.
- The Core feature catalogue now reflects the publication approval capability and the dedicated Marketplace store/button adapter.
- **Still outstanding:** buyer-facing search result presentation and enquiry initiation/replies in WhatsApp; seller/buyer inbox notifications; withdrawal and sold-state interaction in WhatsApp; payment-provider handoff, settlement, collection and delivery. No money is held by mrAI.
- This remains source-level work only. The Core D1 migration has not been applied; the separate Core database binding is still required. No tests/builds, migrations, merge or deployment were run.


- Follow-up hardening: the pending publication approval reference is now bound onto the seller-owned draft with a version-checked update. Retries reuse the same pending/consumed approval, while an expired or revoked approval can be replaced without leaving the listing permanently blocked. Publication remains bound to the listing version and private-contact setting.


## Marketplace buyer discovery and seller enquiries — 23 December 2026

- Reused the existing Core Marketplace buyer request and published-listing search. Buyer search matches are now presented in WhatsApp with item, condition, asking price and locality; up to three results receive structured **Ask about 1/2/3** buttons.
- Added a dedicated authenticated Core typed-button adapter for enquiry initiation. The button carries only a published listing ID; buyer identity comes from the authenticated Core envelope. Self-enquiries and unavailable/expired listings remain rejected by the durable Marketplace store.
- Enquiries are persisted against the listing and both participant actor IDs. Buyer-facing projections do not expose the seller actor ID or phone number.
- A new enquiry triggers a durable Core response-outbox notification to the seller only when the seller has a recent, verified Green-API WhatsApp recipient. If that cannot be verified, the enquiry remains saved and no unverified number is contacted.
- The seller notification includes the listing title and buyer's initial enquiry message, but does not reveal the buyer's phone number. Buyer receives confirmation that their number was not shared.
- The notification uses the existing Core response outbox and its no-auto-replay treatment for uncertain sends.
- **Still outstanding:** conversational seller replies and buyer replies through the enquiry thread, inbox/listing management buttons, buyer search pagination, withdrawal/sold interactions, and verified sale/collection/delivery integrations. Payment and escrow remain disabled.
- Source only; no tests/builds, migrations, merge or deployment were run. Separate Core D1 provisioning is still a prerequisite for activation.


- Added participant-bound quick replies in both directions for an enquiry thread. Sellers can confirm availability, ask for an offer, or offer more details; buyers can confirm interest, ask about price, or acknowledge. Each button is checked against the authenticated actor's buyer/seller role and the open enquiry record before the message is persisted.
- Replies are delivered to the other participant through the existing durable response outbox. After a confirmed notification, mrAI sends that participant their own role-specific quick-reply buttons. Neither party's phone number is exposed.
- These are structured quick replies, not yet unrestricted free-form chat. The AI-gated natural-language reply experience remains a follow-up item.


- Added seller-only listing controls after publication: **Mark as sold** or **Withdraw listing**. Both are structured, authenticated WhatsApp buttons; Core checks listing ownership and only transitions a currently published listing. Sold/withdrawn listings disappear from published search. This records the seller's status declaration only; it does not verify payment or settle a sale.
- Buyer and seller can now exchange a limited set of role-bound quick replies through the enquiry thread, with durable outbox delivery and private phone numbers. Unrestricted natural-language replies and search pagination remain outstanding.
