# Core 2.0 capability and ingress parity audit

Audit branch: `core2-final-selection-contract-ci`
Audit basis: repository source at the current Core 2.0 integration head.

## Findings

### Intent and capability coverage

- The canonical interpretation schema contains 39 intents.
- The deterministic intent-to-capability registry maps all 39 intents to 23 capability domains.
- The runtime has four built-in capability adapter registrations:
  - `employment.candidate` → employment task adapter
  - `employment.cv` → employment task adapter
  - `commerce.food` → public click-and-collect discovery adapter
  - `commerce.retail` → public click-and-collect discovery adapter
- Therefore, 4 of 23 capability domains have a built-in adapter registration. The remaining 19 are not executable through the Core task/journey dispatcher unless an explicit adapter is supplied.
- The four built-in registrations are not evidence that every feature within those domains is production-complete. Food and retail adapters currently cover public discovery/preparation, not the full legacy ordering, delivery, payment and fulfilment lifecycle. Employment entry points do not establish parity for every CV, vacancy, application-lodging or employer-related subfeature.
- Runtime availability is derived from the adapter's exact `supportedIntents` allowlist. Domains without a registered adapter are marked `DISABLED`; a catalogue entry alone never makes a capability executable.

The 23 capability domains are:

- `business.administration`
- `business.registration`
- `clarification`
- `commerce.delivery`
- `commerce.food`
- `commerce.marketplace`
- `commerce.retail`
- `commerce.trades`
- `conversation`
- `education.applications`
- `employment.candidate`
- `employment.cv`
- `payments`
- `privacy.account_management`
- `productivity.work_assistant`
- `profile.personal_details`
- `services.health_navigation`
- `services.insurance_navigation`
- `services.legal_navigation`
- `services.sa_administration`
- `transport.ground`
- `travel.booking`
- `trust.disputes`

### Typed inbound modalities

- The Core typed inbound coordinator supports contracts for `BUTTON`, `LOCATION`, `AUDIO`, `DOCUMENT` and `IMAGE`.
- The runtime accepts explicitly supplied modality adapters, but does not register built-in modality adapters by default.
- Consequently, the typed Core coordinator fails closed with `INBOUND_MODALITY_ADAPTER_UNAVAILABLE` for these modalities until a deterministic adapter is supplied and tested.
- Production media preprocessing and provider-specific handling must be preserved and moved behind reviewed Core-owned boundaries before typed ingress cutover. Do not treat the typed envelope schema as proof that those modalities are already wired.

### Production ingress and execution

- The production Worker uses `interpretWhatsAppWithCore` as its natural-language interpretation bridge. Core validates intent, evidence and entities before the existing deterministic handler contract receives them.
- The Worker does not instantiate `createCoreV2Runtime` or route all production service execution through the Core task/capability dispatcher.
- Existing deterministic service handlers and their state, provider integrations, recovery, approvals and side-effect controls remain in place. This preserves service behaviour during migration, but it means Core 2.0 is not yet the sole production orchestration/runtime gate.
- The legacy handler layer must be migrated service-family by service-family. Do not remove or bypass it until the corresponding Core adapter has passed feature parity, state continuity, approval, replay, recovery and interruption tests.

## Release decision

**Not ready for Core-only production cutover.** The interpretation bridge is in production; full Core runtime adoption and capability parity are not.

Required next work:
1. Implement real deterministic adapters for the 19 uncovered capability domains, grouping related legacy handlers only where their state and authorization boundaries are compatible.
2. Complete end-to-end parity for the four existing adapter registrations, especially food ordering/delivery/payment and the full employment journey.
3. Implement and test modality adapters for buttons, locations, audio, documents and images while retaining provider event identity, sender fencing, idempotency and recovery.
4. Reconcile legacy KV, D1, Durable Object, queue and provider state before ownership changes.
5. Wire the authenticated production Worker to Core runtime only after every preserved feature has a tested adapter and no legacy orchestration fallback remains.
6. Keep production deployment blocked until migration rehearsal, Worker dry-run, live ingress tests and explicit owner approval all pass.

No adapter in this audit is a placeholder or a success-only shim. A capability is counted as covered only when a real deterministic adapter is registered.
