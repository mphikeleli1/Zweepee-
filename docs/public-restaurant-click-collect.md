# Universal South African business click-and-collect execution

## Product rule

mrAI uses a business's existing public customer ordering channel as a customer. Business-specific API credentials, commercial integrations and partnerships are not part of this design. A chain or branch is usable only when its public customer-facing collection channel can be verified.

The discovery model is open-world, not registry-limited. It covers national and regional chains plus independents: pharmacies, health and beauty shops, flower shops, pet stores, supermarkets, grocery shops, hardware stores, electronics retailers, clothing shops, home and garden stores, sports shops, bookshops, cafés, restaurants, takeaways, bakeries and specialist retailers of any kind. Priority discovery targets now explicitly include the major QSR and restaurant groups (KFC, McDonald's, Steers, Nando's, Debonairs Pizza, Burger King, Hungry Lion, Chicken Licken, Fishaways, Ocean Basket, Spur, Roman's Pizza, Pizza Hut, Panarottis, RocoMamas, Wimpy, Galito's, Pedros, Mochachos, Barcelos, Simply Asia and Kauai), grocery groups (Shoprite, Checkers, Pick n Pay, Woolworths, SPAR, Boxer, Food Lover's Market and Makro), pharmacy groups (Dis-Chem, Clicks and Medirite), and major general retailers (Game, Builders Warehouse, Cashbuild, PEP, Ackermans, Mr Price, Jet, Truworths, Edgars, The Foschini Group, Incredible Connection, HiFi Corp, Takealot, Decathlon, @Home, Baby City and Toys R Us). These are search priorities only—not a claim of a working integration, partnership, live catalogue or order capability. These are discovery candidates only: the live browser must verify each brand's actual public customer ordering domain and branch-level collection capability. A registry entry is not a claim that every branch supports online collection.

## Category-agnostic coverage

The universal discovery request advertises pharmacy, health and beauty, flowers, pet supplies, groceries, hardware, electronics, clothing, home and garden, sports, books and stationery, food and beverage, and general retail. Examples include Dis-Chem, Clicks, florists and pet shops. These are search targets, not claims that every branch supports collection. The live public customer channel must verify the actual branch, stock, price and `CLICK_AND_COLLECT` fulfilment before mrAI offers an order.

## Runtime boundary

The Worker has a Cloudflare Browser Run binding named `BROWSER`. The bridge in `src/commerce/cloudflareBrowserRun.js` uses that binding directly for open-world discovery and does not require a separate browser server or retailer credentials. Important distinction: the fixed-brand `PublicClickCollectAdapter` currently has no native Browser Run bridge; its discovery and checkout calls still use the separately operated `CLICK_COLLECT_AUTOMATION_URL` / `CLICK_COLLECT_AUTOMATION_TOKEN` runner. The open-world adapter prefers native Browser Run when configured and otherwise falls back to that legacy runner. Do not describe fixed-brand ordering as using native Browser Run until that adapter is deliberately migrated and tested.

This is an mrAI-controlled customer-side browser, not a retailer integration. It must use public customer-facing pages only; it must not call private retailer APIs, bypass access controls, evade CAPTCHAs, or impersonate another person. Discovery search results remain untrusted and require customer selection. Retailer catalogue navigation is disabled fail-closed in the native Browser Run path. Hostname guardrails and in-page request checks do not prove DNS-answer pinning or prevent DNS rebinding to private/reserved IPs. The bridge returns `RETAILER_BROWSING_DISABLED_UNTIL_DNS_IP_EGRESS_VERIFIED` without acquiring a browser session. Re-enable only after an independently enforced egress boundary blocks private, loopback, link-local, reserved and metadata IP ranges after DNS resolution, including redirects and subresources, with integration tests proving enforcement. If a site requires login/OTP/CAPTCHA or blocks automation, hand off to the customer rather than bypassing the control.

## Request contract

Requests use the `mrai.public-click-collect.v1` contract. Brand-specific requests include `brandId`, `brandName` and `allowedHosts`; open-world requests include `businessType:'ANY'` and `supportedCategories`.

Operations:

- `discover`: inputs `area`, optional `branchQuery`; output `{ ok:true, channelUrl, branch, channelType }`.
- `catalog`: fixed-brand adapters may call the separately operated `CLICK_COLLECT_AUTOMATION_URL` only when both its URL and bearer token are configured. The native Cloudflare Browser Run catalogue path remains disabled until DNS/IP egress enforcement is independently verified. The automation response must include `currency:'ZAR'`, a fresh `checkedAt`, and `items:[{id,name,priceCents,available}]`; only explicitly available items with positive integer prices are exposed. Open-world catalogue calls use the same external automation service; Browser Run currently returns candidate links only.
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

The legacy food-chain registry plus universal open-world retail adapter, WhatsApp business-search command, business-identity/channel verification contract, response validation and category tests are in the repository. Fixed-brand discovery and catalogue retrieval are executable only through the separately operated `CLICK_COLLECT_AUTOMATION_URL` service when both its URL and token are configured; this repository does not contain that service, and production configuration has not been verified. The WhatsApp KFC path therefore remains unavailable until that service is deployed and configured. The native Cloudflare Browser Run binding is configured for public search discovery only and returns candidate links for human selection; it does not verify a selected business/branch end-to-end. Native retailer catalogue navigation remains disabled fail-closed until DNS/IP egress enforcement is independently proven. Automatic checkout submission and status tracking remain disabled. This is not live ordering yet.



## Cost controls

The native Browser Run bridge reuses the existing `CATALOG_CACHE_KV` binding. Successful public discovery results are cached for 10 minutes by normalized query and area; validated catalogue results are cached for 60 seconds by verified host and exact customer-facing URL. Cache keys use SHA-256 so unrelated businesses or queries cannot collide into the same cache entry. Only successful, filtered results are cached. Cache read/write failures fall through to the normal live lookup and never block the customer.

A cache hit avoids acquiring a browser session. A cache miss is bounded by a 20-second Browser Run script timeout, and every acquired session is closed in a `finally` block. The short catalogue TTL is intentional: prices and availability must remain fresh, and the existing five-minute catalogue freshness check remains authoritative before checkout. No cache is used to confirm an order, payment, courier booking, or order status.

## Cloudflare Browser Run bridge

The universal adapter can use the Worker's native `BROWSER` binding through `src/commerce/cloudflareBrowserRun.js`; no separate browser server or Browser Run API token is needed. The Worker config enables the binding and uses a current compatibility date. The bridge searches public web results and returns candidate links for customer selection. Search results are never treated as proof of identity or availability. Retailer catalogue navigation is disabled fail-closed: hostname allowlists alone do not prove DNS-answer pinning or safe public-IP egress. `catalog()` returns `RETAILER_BROWSING_DISABLED_UNTIL_DNS_IP_EGRESS_VERIFIED` without acquiring a browser session. Re-enable only after independent network-level enforcement and integration tests cover DNS rebinding, private/reserved IPs, redirects and subresources. Automatic checkout submission and order-status tracking remain disabled in code: both fixed-brand and open-world `placeOrder()` return `HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED` without contacting the automation runner. Re-enable only after customer-facing checkout behavior, persistent approval bound to the exact basket and total, payment handoff, idempotent submission and reconciliation, and durable order evidence have been tested end to end. Login, OTP, CAPTCHA, or other human gates must be handed back to the customer; they are never bypassed.

Browser Run Free-plan limits currently include 10 browser minutes per day. The bridge closes every acquired browser session after each discovery/catalogue task to avoid idle browser time. See Cloudflare's official [Browser Run custom scripts](https://developers.cloudflare.com/browser-run/script/) and [pricing](https://developers.cloudflare.com/browser-run/pricing/) documentation.
