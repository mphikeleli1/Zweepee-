# Universal South African business click-and-collect execution

## Product rule

mrAI uses a business's existing public customer ordering channel as a customer. Business-specific API credentials, commercial integrations and partnerships are not part of this design. A chain or branch is usable only when its public customer-facing collection channel can be verified.

The discovery model is open-world, not registry-limited. It covers national and regional chains plus independents: pharmacies, health and beauty shops, flower shops, pet stores, supermarkets, grocery shops, hardware stores, electronics retailers, clothing shops, home and garden stores, sports shops, bookshops, cafés, restaurants, takeaways, bakeries and specialist retailers of any kind. Priority discovery targets now explicitly include the major QSR and restaurant groups (KFC, McDonald's, Steers, Nando's, Debonairs Pizza, Burger King, Hungry Lion, Chicken Licken, Fishaways, Ocean Basket, Spur, Roman's Pizza, Pizza Hut, Panarottis, RocoMamas, Wimpy, Galito's, Pedros, Mochachos, Barcelos, Simply Asia and Kauai), grocery groups (Shoprite, Checkers, Pick n Pay, Woolworths, SPAR, Boxer, Food Lover's Market and Makro), pharmacy groups (Dis-Chem, Clicks and Medirite), and major general retailers (Game, Builders Warehouse, Cashbuild, PEP, Ackermans, Mr Price, Jet, Truworths, Edgars, The Foschini Group, Incredible Connection, HiFi Corp, Takealot, Decathlon, @Home, Baby City and Toys R Us). These are search priorities only—not a claim of a working integration, partnership, live catalogue or order capability. These are discovery candidates only: the live browser must verify each brand's actual public customer ordering domain and branch-level collection capability. A registry entry is not a claim that every branch supports online collection.

## Category-agnostic coverage

The universal discovery request is open-world. Its category hints cover food and groceries, pharmacies, health and beauty, flowers and gifts, liquor and alcohol, pet supplies, hardware and building, electronics, clothing and footwear, home and garden, sports, books and stationery, baby and children, automotive, furniture and appliances, general retail and other categories. The hints are not an allowlist: a new or unlisted merchant category remains eligible when business identity, the public ordering channel and branch-level `CLICK_AND_COLLECT` capability are independently verified. Examples include restaurants, pharmacies, florists, liquor stores and specialist retailers. For age-restricted or otherwise regulated goods, the customer must complete the merchant's own age, prescription or eligibility checks; mrAI must not bypass or impersonate those checks. These are discovery targets, not claims that every branch supports collection. The live public customer channel must verify the actual branch, stock, price and `CLICK_AND_COLLECT` fulfilment before mrAI offers an order.

## Runtime boundary

The Worker has a Cloudflare Browser Run binding named `BROWSER`. The bridge in `src/commerce/cloudflareBrowserRun.js` uses that binding directly for public search discovery and guarded, read-only catalogue extraction; no separate browser server or retailer credentials are required for those browser steps. Fixed-brand discovery still uses the separately operated `CLICK_COLLECT_AUTOMATION_URL` / `CLICK_COLLECT_AUTOMATION_TOKEN` runner because native search results require customer selection and do not establish a verified branch. The legacy runner remains a catalogue fallback when Browser Run is not configured. Checkout and payment are not enabled.

This is an mrAI-controlled customer-side browser, not a retailer integration. It must use public customer-facing pages only; it must not call private retailer APIs, bypass access controls, evade CAPTCHAs, or impersonate another person. Discovery search results remain untrusted and require customer selection. Browser-derived branch evidence must come from the same HTTPS public host (or its subdomain), identify the exact branch name and address from public structured LocalBusiness/Store data, and carry explicit evidence that the requested business name was visible on the ordering page. A selected search-result URL or a generated evidence label alone is never proof of business identity or branch collection capability. Read-only catalogue navigation uses Cloudflare Browser Run session guardrails, which restrict HTTP and HTTPS requests to the verified business hostname and its subdomains. The page is opened only after URL, registrable-domain and business-host checks; the final URL is checked again after redirects. These hostname guardrails are a network-enforced boundary, but Cloudflare's documentation does not claim DNS-answer pinning or explicit private-IP filtering. The implementation therefore never accepts a user-supplied arbitrary URL: fixed brands are constrained to their configured official host allowlists, while open-world businesses require a separately verified business identity and registrable domain. Any redirect outside that domain, missing business identity on the page, missing visible collection signal, or unverified product price causes the catalogue read to fail closed. This is read-only browsing; it does not submit checkout or payment. If a site requires login/OTP/CAPTCHA or blocks automation, hand off to the customer rather than bypassing the control.

## Request contract

Requests use the `mrai.public-click-collect.v1` contract. Brand-specific requests include `brandId`, `brandName` and `allowedHosts`; open-world requests include `businessType:'ANY'` and `supportedCategories`.

Operations:

- `discover`: inputs `area`, optional `branchQuery`; output `{ ok:true, channelUrl, branch, channelType }`.
- `catalog`: fixed-brand and open-world adapters prefer native Cloudflare Browser Run. Each session is restricted with `allowedDomains` to the verified host and its subdomains; redirects outside that host are rejected. The page must visibly identify the business and click-and-collect fulfilment. Product data is extracted only from structured Product/MenuItem data with ZAR prices and explicit in-stock availability. Results must include a fresh `checkedAt`; only explicitly available items with positive integer prices are exposed. The legacy automation endpoint remains a fallback only when Browser Run is not configured.
- `place_order`: inputs verified `channelUrl`, `items`, `customerApprovalId`, `customer`, `fulfilment:'CLICK_AND_COLLECT'`, and `idempotencyKey`; output must include an actual `orderReference`, accepted/submitted status, and durable `evidenceId`. A collection code and receipt URL are returned only if the business actually supplies them.
- `status`: inputs `channelUrl`, `orderReference`; output must include status and evidenceId.

For `discover_any`, inputs include a free-text business/product query, area, requested fulfilment and supported retail categories. Success requires explicit `fulfilment:'CLICK_AND_COLLECT'`. A successful response must include `businessVerified:true`, a real `businessName`, `channelUrl`, `verifiedHost`, and `identityEvidenceId`. The channel URL host must equal or be a subdomain of `verifiedHost`. This supports independent business domains and shared ordering platforms, provided the worker proves the page belongs to the identified business. The browser worker must return `{ok:false,code}` on failure. It must not return success for a basket, a payment page, a click event, or an unaccepted order. It must preserve screenshots/receipt evidence securely and return only an evidence identifier to mrAI.

## Safety and customer journey

1. Discover a chain branch or independent business. Verify its identity from reliable public business evidence, then verify that the customer ordering page belongs to that business (including a genuine shared-platform merchant page).
2. Read live branch-specific catalogue and prices. Never substitute stored sample prices.
3. Present the complete basket and total to the customer.
4. Obtain explicit customer approval before placing the order.
5. Submit the collection order and require a real order reference plus evidence.
6. Arrange a courier only after the retailer order and payment conditions are genuinely satisfied.
7. Persist the order reference, collection code, evidence identifier and subsequent status.

If login, OTP, CAPTCHA, unavailable collection, inaccessible checkout, or another human-only challenge appears, pause and request the customer's help or report that branch as unsupported. Never claim the order was placed.

## Current implementation status

The legacy food-chain registry and universal open-world retail adapter, business-identity/channel verification contract, response validation and category tests are in the repository. Open-world discovery explicitly treats category hints as non-restrictive and covers pharmacies, florists, liquor retailers and new/unlisted categories; this is still a discovery contract, not proof of live merchant coverage. Fixed-brand discovery still requires the configured discovery runner because the native search path returns candidate links for human selection rather than verifying a selected branch. Catalogue reads use native Browser Run when configured, with hostname guardrails, post-navigation redirect validation, visible business/collection checks, and structured ZAR/in-stock product extraction; the external automation endpoint is retained as a fallback when Browser Run is unavailable. Core 2.0 now registers a deterministic task adapter for open-world merchant discovery under the food and retail capability domains. It collects missing merchant/area inputs through durable one-question-at-a-time journeys, presents candidate public channels for customer selection, verifies the exact selected candidate, and attempts a read-only live catalogue fetch. Only fresh, normalised ZAR items with explicit availability are retained (capped at 100 items); if catalogue retrieval fails, the verified channel is retained with an explicit unavailable-catalogue status. This adapter still does not provide basket building, exact-basket approval, checkout submission, payment, or order reconciliation. The production Worker still uses the legacy inbound/session orchestration and does not yet route WhatsApp events through Core 2.0. Production deployment and live WhatsApp verification have not been performed. Automatic checkout submission, payment and order-status tracking remain disabled. This is not end-to-end live ordering yet.



## Cost controls

The native Browser Run bridge reuses the existing `CATALOG_CACHE_KV` binding. Successful public discovery results are cached for 10 minutes by normalized query and area; validated catalogue results are cached for 60 seconds by verified host and exact customer-facing URL. Cache keys use SHA-256 so unrelated businesses or queries cannot collide into the same cache entry. Only successful, filtered results are cached. Cache read/write failures fall through to the normal live lookup and never block the customer.

A cache hit avoids acquiring a browser session. A cache miss is bounded by a 20-second Browser Run script timeout, and every acquired session is closed in a `finally` block. The short catalogue TTL is intentional: prices and availability must remain fresh, and the existing five-minute catalogue freshness check remains authoritative before checkout. No cache is used to confirm an order, payment, courier booking, or order status.

## Cloudflare Browser Run bridge

The universal adapter uses the Worker's native `BROWSER` binding through `src/commerce/cloudflareBrowserRun.js`; no separate browser server or Browser Run API token is needed. The bridge searches public web results and returns candidate links for customer selection. Search results are never treated as proof of identity or availability. Catalogue reads are now read-only Browser Run sessions constrained by Cloudflare hostname guardrails to the verified business domain and its subdomains. The script checks the final URL after navigation, requires visible business identity and click-and-collect signals, and extracts only structured ZAR products with explicit in-stock availability. Cloudflare documents hostname guardrails but does not claim DNS-answer pinning; the implementation does not represent them as IP-level pinning. Automatic checkout submission and order-status tracking remain disabled in code: both fixed-brand and open-world `placeOrder()` return `HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED` without contacting the automation runner. Re-enable only after customer-facing checkout behavior, persistent approval bound to the exact basket and total, payment handoff, idempotent submission and reconciliation, and durable order evidence have been tested end to end. Login, OTP, CAPTCHA, or other human gates must be handed back to the customer; they are never bypassed.

Browser Run Free-plan limits currently include 10 browser minutes per day. The bridge closes every acquired browser session after each discovery/catalogue task to avoid idle browser time. See Cloudflare's official [Browser Run custom scripts](https://developers.cloudflare.com/browser-run/script/) and [pricing](https://developers.cloudflare.com/browser-run/pricing/) documentation.

## Customer-controlled sensitive-step handoff

The Browser Run bridge exposes a guarded Live View handoff for any verified
open-world merchant customer ordering page, not only a named restaurant chain. It is
intended for steps the customer must personally complete, including retailer login,
OTP, CAPTCHA, address/payment entry, age checks, prescription/eligibility checks and
final retailer approval. It does not bypass those controls and does not submit an order.

The handoff returns an internal Browser Run session ID and a short-lived Live View
URL. The caller must persist the session ID against the authenticated user's active
journey (never in a shared/global session), send the Live View URL only to that
same authenticated customer, and never log or expose either value to an AI model or
another user. Live View URLs are bearer credentials. The browser session expires
after ten minutes; the link expires after five minutes. If the handoff cannot be
bound to the correct authenticated customer, do not issue the link.

After the customer completes the retailer's sensitive steps, mrAI must still obtain
and verify authoritative retailer order confirmation before claiming that an order
was placed. A successful Live View handoff is not an order confirmation.

## Customer collection versus home delivery

The universal merchant order lifecycle now distinguishes two fulfilment modes. `CLICK_AND_COLLECT` records the verified merchant collection branch and does not require a delivery address, courier quote, courier booking or courier tracking. `DELIVERY` requires a destination address and a current, provider-backed courier quote; only this mode can enter courier booking and delivery tracking. Both modes retain the same customer approval, verified payment and merchant acceptance gates. Existing persisted orders created with a courier quote are migrated as `DELIVERY` records so their history is preserved. The Core migration is source-only until separately authorised and applied.

## Customer order approval and collection handover

Before checkout proceeds, the customer receives an order-bound approval prompt containing the merchant/branch, basket, fulfilment method, collection or delivery address, item subtotal, courier charge where applicable, and total. Approval is an authenticated one-shot WhatsApp button and does not itself charge the customer or submit the order. Collection orders show no courier charge or booking requirement.

After verified payment and merchant acceptance, a collection order becomes `READY_FOR_COLLECTION`. The customer can then use an authenticated order-bound WhatsApp button to confirm that the goods were collected. This records `CUSTOMER_CONFIRMED` and completes the order. It is explicitly customer-reported evidence, not a merchant scan, independent proof of identity at the counter, or proof of item condition. The confirmation is idempotent and bound to the customer-owned order. Migration `0008_core_v2_merchant_collection_handover.sql` is source-only until separately authorised and applied.

## Exact branch verification gate

A merchant-level match is not enough to offer a collection point. Discovery must now return a separately verified branch identity, branch name, full collection address, and branch evidence tied to the selected public customer channel. The browser path accepts branch details only when it finds structured public `LocalBusiness`/store location data whose address matches the requested area, alongside visible merchant identity and collection capability. The catalogue is refreshed against that same branch and address before items are offered. If the page or automation provider cannot prove the exact branch/address, the journey stops with `EXACT_MERCHANT_BRANCH_NOT_VERIFIED`; it must not substitute a nearby branch or guess an address. This deliberately means some merchants will remain unavailable until their public pages or connected discovery provider expose adequate branch evidence.
