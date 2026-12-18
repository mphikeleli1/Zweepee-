# mrAI whole-assistant domain status and build plan

**Status:** Repository source-truth snapshot for the `core2-final-selection-contract-ci` branch. This is an implementation map, not a claim that every listed service is live. Re-check it as code, provider contracts and deployments change.

## Product rule

mrAI is one WhatsApp-native personal assistant, not a collection of disconnected chatbots. The user states an outcome in ordinary language. One universal interpretation and routing layer identifies the request, its context and any multiple tasks. Specialist capabilities handle the work behind the scenes. The user should not need to learn internal departments, install an app for ordinary use, or repeat profile information already known and authorised.

The same person may use mrAI for food, travel, public services, employment, personal administration, professional work and business operations. Context is shared only where relevant and permitted; confidential workspaces remain separated.

## Product map

| Domain | What the user should be able to ask | Current repository evidence / honest status | Build requirement |
|---|---|---|---|
| Food and restaurants | "Get me KFC"; order from a chain or local restaurant | Food ordering and payment/courier safety machinery exists. Public restaurant discovery and read-only catalogue paths exist. The source docs explicitly say automatic checkout, payment and order-status tracking for public click-and-collect are disabled. Live end-to-end restaurant/courier/Paystack production verification is not established. **Not yet a verified KFC end-to-end ordering service.** | Verify official branch/menu/price, exact basket and total, approval, human/provider checkout, order reference, payment and fulfilment. Test KFC separately and then generalise to merchants. |
| Retail and groceries | Find and order groceries, pharmacy items, gifts and other goods | Broad merchant discovery/category contract exists. The general aggregator's order method says retailer ordering is not connected. Public click-and-collect is discovery/catalogue-first. **Discovery is ahead of ordering.** | Real stock/price and provider checkout/fulfilment adapters; age/prescription restrictions remain with authorised merchants. |
| Flights | Find flights and book tickets | Flight adapter has a clear fail-closed contract: no live access unless an approved client and credentials are supplied. Ticketing requires live offer, passenger details, approval and payment evidence. Existing audit says travel provider methods are not live on inspected evidence. Deprecated Duffel facade contains synthetic hold/confirmation values and must not be trusted as proof. **No verified live flight booking.** | Contracted provider, real fare/availability, fare rules, hold, payment, ticket/PNR confirmation and status retrieval. Remove or quarantine any synthetic success-shaped paths. |
| Bus and coach tickets | Find routes, compare and book bus tickets | No verified bus inventory, ticketing provider or end-to-end booking evidence was established in this source review. **Not verified / build required.** | Identify lawful provider access, live route/seat/fare data, booking and ticket verification. |
| Car rental | Rent a car at a destination or locally | Travel audit groups car hire with travel and says it is not live on inspected evidence. Dispute scenarios and labels are not booking integrations. **Not verified / build required.** | Provider access, live vehicle/price/availability, deposit and insurance terms, driver eligibility, exact approval, booking voucher and cancellation workflow. |
| Accommodation | Find hotels, guesthouses and short stays | Accommodation domain and feature entries exist; heavyweight audit says travel inventory is not live. **Preparation/discovery foundations, not verified booking.** | Live availability and total price, terms, provider booking and confirmation. |
| Passenger transport | Arrange rides/transfers | Existing transport declarations and scenarios do not prove a passenger ride-booking connection. Prior Uber work is exploratory; no verified booking integration. **Not verified live booking.** | Official account-linked provider access and exact user approval; no fabricated dispatch, voucher or driver status. |
| Jobs and CVs | Build a CV, find suitable work and apply | Candidate/CV/vacancy modules and GovPosts feed exist; some external feeds depend on credentials and commercial permission; employer submission adapters are not universal. **Partly implemented; coverage and live applications vary by source.** | Finish journey switching, broaden permitted source coverage, preserve candidate-declared truth, add application receipts only where adapters verify them. Keep free. |
| Public services | SASSA, SRD, NSFAS, Home Affairs, UIF, municipalities and housing help | Multiple guides, scenarios and preparation paths exist. Heavyweight audit identifies municipal gateway declarations as gaps and many government tasks as preparation/guidance rather than verified official submission/status. **Mixed by service; never imply universal live access.** | Service-by-service official-source verification, accurate free/paid boundary, provider receipt and status evidence. Keep officially free assistance free. |
| Tenders and opportunities | Find tenders, contracts, funding and suitable opportunities | Tender source URL and preparation/guidance exist; no verified general ingestion/alert feed was established by the audit. **No complete live Pulse tender feed.** | Lawful source registry, reliable ingestion, deduplication, closing-date checks, evidence-backed matching, alerts and user watch controls. |
| Personal administration | Manage calendar, documents, reminders, appointments and follow-ups | Passport, onboarding, reminders, Google Workspace and execution foundations exist but are not a complete unified personal operating system. **Foundations exist; unified experience incomplete.** | Durable user-controlled profile/memory, scoped connections, cross-domain task continuity and reliable WhatsApp journeys. |
| Professional work | "Help me do my work" as an employed or independent professional | 47 professional profiles and 50 adaptive depth packs are taxonomy/planning foundations, not proof of 97 operational products. **Planning depth exists; action coverage varies.** | Build practical role-specific daily workflows on deterministic shared capabilities; protect employer/client IP and confidential records. |
| Run a practice/business | "Run my engineering practice/accounting practice/etc." | Legacy business profiles, quotes, invoices, customer and ledger flows exist. Core migration is incomplete; business adapter is not yet a complete Core execution path. **Some real legacy operations; not a full practice OS.** | Preserve legacy functions while migrating with state continuity, approvals, storage parity and tests. |
| Projects and teams | Plan projects, tasks, meetings, deliverables and reporting | Project foundations and reminders exist; Core runtime and production WhatsApp parity remain incomplete. **Partial foundations.** | Durable cross-domain projects, resource capacity, team permissions, document control and tested recovery. |
| Commerce and marketplaces | Discover providers, request quotes, book, pay and track | Several registries, adapters and scenario handlers exist, but source audits identify sample outputs and unconnected provider declarations. **Must verify each provider and operation separately.** | Maintain provider-by-provider capability and contract register; never treat a name in code as a connected service. |

## Important source findings

### Food and KFC

- `docs/public-restaurant-click-collect.md` describes broad chain and open-world merchant discovery, including KFC, but explicitly says priority targets are not proof of live integration, partnership, catalogue or ordering.
- The same document says checkout submission, payment and order-status tracking remain disabled; `placeOrder()` returns `HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED`.
- `docs/food-delivery-transaction-safety.md` describes strong safeguards for the separate food order/payment/courier path: exact customer approval, signed Paystack webhook checks, durable idempotency, quarantine and reconciliation. It also says there is no live end-to-end production test against Paystack, restaurant accounts, courier APIs or WhatsApp.
- The food safety document states courier margin is tiered: 10% below a R100 goods subtotal and 20% at or above R100. Do not silently substitute an older blanket 20% rule; confirm the intended commercial policy before changing pricing.
- Result: preserve the strong transaction safeguards, but do not tell customers that KFC or every restaurant can currently be ordered end-to-end.

### Flights, buses and car rentals

- `src/commerce/aeronologyAdapter.js` fails closed until approved Aeronology credentials and a real client are configured. Its contract validates live offers and requires approval/payment evidence before ticket issuance.
- `src/commerce/consortiumFlight.js` is a facade over that adapter.
- `src/commerce/duffelFlight.js` is marked deprecated/delegated but still contains synthetic hold and success-shaped booking methods. This is a dangerous source of false confidence and should be removed, quarantined or rewritten to fail closed with tests.
- `docs/heavyweight-destination-audit.md` says flights, hotels, car hire and check-in are not live on the audited evidence and calls for contracted access, real search/pricing/availability, booking confirmation, cancellation/refund and ticket/PNR verification.
- The source review did not establish a real bus-ticket provider or verified bus booking flow. Bus tickets must be tracked as an explicit product capability, not assumed covered by generic transport intent.

### Whole-platform foundation

- Core interpretation and multi-task contracts exist, but the Worker still has legacy orchestration and the Core runtime has not completed production cutover. The open PR #296 itself says it is not the production cutover.
- The feature catalogue and professional taxonomy describe planned/candidate capabilities; they do not prove a provider is connected or a service is usable by a customer.
- A source file, adapter name, destination entry, test fixture or provider logo is not proof of live service. Production claims require a deployed end-to-end workflow and verified external evidence.

## Recommended build order

1. **Protect the front door:** finish the universal WhatsApp intent gate, fresh-request switching, multi-intent handling, one-question-at-a-time clarification and cross-journey state ownership. A new KFC request must never continue a CV interview; a flight request must not advance an unrelated project task.
2. **Create the capability truth register:** for every service and provider, record supported operations, source/contract, credentials/permissions, test evidence, production status, owner, failure path and next blocker.
3. **Complete one transactional commerce vertical end to end:** choose KFC as a named proving case. Verify branch, menu, price, basket, approval, checkout, payment, order reference, courier/collection and recovery. Then generalise to other restaurants and retailers.
4. **Build the travel booking foundation once:** common journey and booking record, then separate provider adapters for flights, bus/coach, car hire and accommodation. Search and pricing first; booking only after real provider contracts and verification. Do not build fake generic providers.
5. **Unify personal profile and memory:** versioned, durable, provenance-aware and user-controlled, with separate personal, business and professional workspaces.
6. **Build Pulse across life and work:** start with one reliable opportunity source and one user segment; then add tenders, jobs, funding, travel, deadlines and relevant records only as sources are verified.
7. **Deliver professional daily work:** ship shared document, meeting, task, project and reporting actions that employed professionals can use without owning a business; then deepen specialist workflows.
8. **Migrate business/practice and project functions safely:** do not disable working legacy services until Core parity, continuity, permissions, replay, approvals and recovery are proven.
9. **Benchmark real users and incumbents:** compare complete tasks, quality, time, price, provider coverage, reliability and willingness to pay. Keep services where mrAI can offer a defensible user benefit; partner where that is better than rebuilding.

## Mandatory capability status labels

Every customer-facing service and internal dashboard must use one of these honest states:

- **Planned** — documented, no working code.
- **Built** — code exists.
- **Tested** — relevant automated tests pass.
- **Connected** — required provider/account credentials and permissions are active.
- **End-to-end verified** — real provider workflow completed and result independently checked.
- **Production proven** — deployed, monitored and used successfully with safe recovery.

Never use "available", "bookable", "live", "partnered" or "confirmed" based only on code presence, a mock, a declared provider, a search result or an unverified user journey.

## Non-negotiable experience and safety rules

- WhatsApp remains the primary doorway. Do not require another app for ordinary use.
- Customer-facing language is short, plain and jargon-free.
- Users choose what profile data and accounts to connect; permissions are specific and optional.
- AI interprets, extracts and plans. Deterministic code validates and executes.
- Consequential actions require exact, one-time approval bound to the user, account, provider, item/booking, amount, destination and final payload.
- Never treat silence or a generic YES as approval for another action.
- Never invent stock, prices, routes, fares, tickets, bookings, deadlines, eligibility, provider relationships or completion.
- Provider timeouts remain uncertain until reconciled; do not blindly retry a booking or payment.
- Keep official free public services and employment assistance free. Separate official charges, provider costs and mrAI fees transparently.
- Protect personal, family, employer, client, patient and business information by purpose and workspace.


## Serving the person and every organisation they belong to

The same person may use mrAI as a private personal assistant, an employee, a professional, a business owner, a team member, a manager or an authorised representative of an organisation. These are connected roles, not separate bots or unrelated customer accounts.

The target product must support separately permissioned workspaces for:
- Personal life and family administration.
- Employment and daily work, where employer policy permits.
- Independent professional practice.
- A business the user owns or is authorised to run.
- Teams, projects, departments and shared work.
- Companies, institutions, non-profits, associations, clubs and public organisations.

**Current repository truth:** existing professional, business, project and team foundations are partial. This audit does not establish a complete multi-organisation workspace, membership, role/permission, invitation, offboarding or organisation-level approval system. Do not present that capability as live until it is implemented and tested.

### Required organisation and workspace foundation

1. One user identity may hold multiple roles and memberships without merging their records.
2. Each workspace has an owner, organisation identity where applicable, membership list, role grants, data boundaries and audit history.
3. Personal, employer, client, business and organisation records are isolated by default; sharing requires a specific permission and purpose.
4. Organisation membership and authority must be verified before access or action. Employment or association alone grants no administrative authority.
5. Support invitation, acceptance, role assignment, delegation, approval, suspension, exit and access revocation.
6. Enforce least-privilege access for each record and action, including connected accounts and external providers.
7. Consequential actions record who requested, approved and executed them, in which workspace, for which organisation/account/resource and with what verified result.
8. Keep personal approvals distinct from organisation approvals. An action may require both, depending on who owns the account, funds and records.
9. Test cross-user, cross-workspace and cross-organisation isolation, including revoked users, shared links, background jobs and notification delivery.
10. WhatsApp remains the common front door. The user should not need to know the internal workspace model; mrAI resolves the right scope or asks one short clarification.

### Additional build priority

Add the multi-workspace and organisation permission foundation to the canonical profile and memory stage, before expanding team execution. Do not bolt organisation access onto a single flat user profile or assume that a connected WhatsApp number proves authority to act for an employer or organisation.
