# Universal South African business click-and-collect execution

## Product rule

mrAI uses a business's existing public customer ordering channel as a customer. Business-specific API credentials, commercial integrations and partnerships are not part of this design. A chain or branch is usable only when its public customer-facing collection channel can be verified.

The discovery model is open-world, not registry-limited. It covers national and regional chains plus independents: pharmacies, health and beauty shops, flower shops, pet stores, supermarkets, grocery shops, hardware stores, electronics retailers, clothing shops, home and garden stores, sports shops, bookshops, cafés, restaurants, takeaways, bakeries and specialist retailers of any kind. Priority discovery targets now explicitly include the major QSR and restaurant groups (KFC, McDonald's, Steers, Nando's, Debonairs Pizza, Burger King, Hungry Lion, Chicken Licken, Fishaways, Ocean Basket, Spur, Roman's Pizza, Pizza Hut, Panarottis, RocoMamas, Wimpy, Galito's, Pedros, Mochachos, Barcelos, Simply Asia and Kauai), grocery groups (Shoprite, Checkers, Pick n Pay, Woolworths, SPAR, Boxer, Food Lover's Market and Makro), pharmacy groups (Dis-Chem, Clicks and Medirite), and major general retailers (Game, Builders Warehouse, Cashbuild, PEP, Ackermans, Mr Price, Jet, Truworths, Edgars, The Foschini Group, Incredible Connection, HiFi Corp, Takealot, Decathlon, @Home, Baby City and Toys R Us). These are search priorities only—not a claim of a working integration, partnership, live catalogue or order capability. These are discovery candidates only: the live browser must verify each brand's actual public customer ordering domain and branch-level collection capability. A registry entry is not a claim that every branch supports online collection.

## Category-agnostic coverage

The universal discovery request advertises pharmacy, health and beauty, flowers, pet supplies, groceries, hardware, electronics, clothing, home and garden, sports, books and stationery, food and beverage, and general retail. Examples include Dis-Chem, Clicks, florists and pet shops. These are search targets, not claims that every branch supports collection. The live public customer channel must verify the actual branch, stock, price and `CLICK_AND_COLLECT` fulfilment before mrAI offers an order.

## Runtime boundary

The Worker has a Cloudflare Browser Run binding named `BROWSER`. The current bridge in `src/commerce/cloudflareBrowserRun.js` uses that binding directly; it does not require a separate browser server or retailer credentials. The older `CLICK_COLLECT_AUTOMATION_URL` and `CLICK_COLLECT_AUTOMATION_TOKEN` contract remains as a fallback for a separately operated browser runner, but it is not the active native-browser path.

This is an mrAI-controlled customer-side browser, not a retailer integration. It must use public customer-facing pages only; it must not call private retailer APIs, bypass access controls, evade CAPTCHAs, or impersonate another person. Discovery search results remain untrusted and require customer selection. Catalogue navigation is restricted by Browser Run hostname guardrails to the verified business host and subdomains, with an in-page request check as defence in depth. If a site redirects to another provider domain, requires a login/OTP/CAPTCHA, or blocks automation, the operation must stop and hand off to the customer rather than bypass the control.

## Request contract

Requests use the `mrai.public-click-collect.v1` contract. Brand-specific requests include `brandId`, `brandName` and `allowedHosts`; open-world requests include `businessType:'ANY'` and `supportedCategories`.

Operations:

- `discover`: inputs `area`, optional `branchQuery`; output `{ ok:true, channelUrl, branch, channelType }`.
- `catalog`: inputs `channelUrl`; output `{ ok:true, checkedAt, items:[{id,name,priceCents,available}] }`.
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

The legacy food-chain registry plus universal open-world retail adapter, WhatsApp business-search command, business-identity/channel verification contract, response validation and category tests are in the repository. The native Cloudflare Browser Run binding is configured and the bridge can now read limited live structured product data (JSON-LD Product offers) from a previously verified public HTTPS channel. Discovery still returns candidate links for human selection; it does not yet verify a selected business/branch end-to-end. Product extraction does not yet cover ordinary JavaScript-rendered menus or site-specific modifiers. Automatic checkout submission and status tracking remain deliberately disabled in the native bridge. This is not live ordering yet.



## Cost controls

The native Browser Run bridge reuses the existing `CATALOG_CACHE_KV` binding. Successful public discovery results are cached for 10 minutes by normalized query and area; validated catalogue results are cached for 60 seconds by verified host and exact customer-facing URL. Cache keys use SHA-256 so unrelated businesses or queries cannot collide into the same cache entry. Only successful, filtered results are cached. Cache read/write failures fall through to the normal live lookup and never block the customer.

A cache hit avoids acquiring a browser session. A cache miss is bounded by a 20-second Browser Run script timeout, and every acquired session is closed in a `finally` block. The short catalogue TTL is intentional: prices and availability must remain fresh, and the existing five-minute catalogue freshness check remains authoritative before checkout. No cache is used to confirm an order, payment, courier booking, or order status.

## Cloudflare Browser Run bridge

The universal adapter can use the Worker's native `BROWSER` binding through `src/commerce/cloudflareBrowserRun.js`; no separate browser server or Browser Run API token is needed. The Worker config enables the binding and uses a current compatibility date. The bridge searches public web results and returns candidate links for customer selection. Search results are never treated as proof of identity or availability. Once a public channel has been independently verified, the bridge can read its live structured catalogue under a Cloudflare-enforced hostname allowlist. Discovery still requires customer selection/verification where the business identity and branch cannot be proven automatically.

The Browser Run catalogue reader now navigates only to the verified business host (and its subdomains), with Cloudflare Browser Run hostname guardrails applied before network access. It currently accepts only JSON-LD Product offers with ZAR pricing and explicit in-stock availability. This deliberately under-returns rather than inventing stock or prices. Automatic checkout submission and order-status tracking remain disabled in the Browser Run bridge until customer-facing checkout behavior, customer approval persistence, payment handoff, idempotent submission, and durable order evidence have been tested. A page that hides its menu in an unsupported format will return no catalogue rather than guessed products. Login, OTP, CAPTCHA, or other human gates must be handed back to the customer; they are never bypassed.

Browser Run Free-plan limits currently include 10 browser minutes per day. The bridge closes every acquired browser session after each discovery/catalogue task to avoid idle browser time. See Cloudflare's official [Browser Run custom scripts](https://developers.cloudflare.com/browser-run/script/) and [pricing](https://developers.cloudflare.com/browser-run/pricing/) documentation.
