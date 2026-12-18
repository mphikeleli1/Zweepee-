> **Portfolio decision correction — 18 December 2026:** This benchmark remains useful evidence about incumbent strengths and mrAI's verified implementation gaps. Its statement that no new vertical expansion is approved is superseded by [the authoritative WhatsApp-first Product Constitution](MRAI_PRODUCT_CONSTITUTION_WHATSAPP_FIRST.md). Keep all opportunities with a credible fighting chance; benchmark, differentiate, partner and sequence them. Do not discard a viable opportunity solely because an incumbent is ahead. WhatsApp is the primary customer home, while the whole connected ecosystem is a potential advantage that must be validated.

# mrAI Competitive Benchmark Matrix — 18 December 2026

Status: initial evidence-led desk benchmark. Not a claim of hands-on product trials, customer validation, or production readiness.
Branch: core2-final-selection-contract-ci
PR: #296 (draft, open, unmerged)

## Executive decision

mrAI is not currently positioned to beat the leading general-purpose work platforms, specialist vertical systems, established accounting products, or the strongest South African WhatsApp business platforms on feature depth.

The opportunity is narrower: make a complete, locally relevant job-to-outcome workflow dramatically easier to start and reliably finish through ordinary conversation. That is a hypothesis, not a proven advantage.

**No new vertical expansion is approved by this benchmark.** First prove one workflow with real South African customers, compare it directly with what they use today, and measure completion, time, error rate, adoption and willingness to pay.

This is a desk review of public product material and source-level mrAI audits. It is not a substitute for buying/trialling competitor products, interviewing users, or checking live provider contracts and APIs.

## 1. Competitive benchmark

| mrAI area | Strong incumbent benchmark | What the incumbent already does well | mrAI's verified position in the repository | Decision |
|---|---|---|---|---|
| WhatsApp business operations | Convoo; broader platforms such as respond.io | South African WhatsApp shared inbox, AI replies, team handoff, CRM, bookings, automation, catalogue/inventory, quotes, invoices, payments, finance and project/task features | Existing business profiles, quote/invoice and ledger flows exist in the legacy session engine; Core back-office adapter is read-only. mrAI does not yet have a complete Core write path or proven end-to-end business operating suite | Do not compete on "WhatsApp + AI + CRM". Find a vertical outcome Convoo does not complete better, or do not enter |
| General project/work management | monday.com, Asana, ClickUp | AI-assisted plan generation, agents, dependencies, workload views, cross-project reporting, automation, docs/chat, integrations and portfolio visibility | Typed project kernel and some persistence, schedule, budget, evidence and resource foundations exist on a development PR. It is not wired as the production project runtime; resource allocation is project-local; schedule uses elapsed calendar days | Do not build a weaker generic project manager. Keep reusable foundations; benchmark any specific niche workflow first |
| Enterprise portfolio/resource planning | Planview; Certinia | Demand intake, skills/availability matching, cross-project capacity, utilization, scenario planning, staffing, project financials, time capture, billing and forecasting | No shared organisation-wide resource pool, full capacity calendar, staffing scenario engine, professional-services financial lifecycle or verified cross-project workload view | Partner/integrate if a customer needs these capabilities. Do not claim parity |
| Construction and infrastructure | Procore; Autodesk Construction Cloud / Forma | Drawings and revisions, RFIs, submittals, field workflows, model/document coordination, quality, cost and construction-specific collaboration | Project records and evidence/procurement foundations exist; no complete construction execution suite, production file/evidence lifecycle or specialist CAD/BIM model workflow | Never market generic project tasks as construction management. Integrate specialist systems; build only a narrow workflow after contractor validation |
| Accounting and finance | Sage Accounting; Xero | Bank feeds, reconciliation, invoicing, VAT workflows, bills, expenses, inventory options, payroll integrations, reporting, accountant collaboration and mature financial controls | Business quote/invoice records and payment-related workflows exist, but no complete general ledger, bank reconciliation, VAT/tax engine, payroll or accounting-grade close process | Do not replace accounting software. Build operational preparation and workflow around it; integrate/export to the customer's accounting system |
| GIS and field geography | Esri ArcGIS Online / Enterprise | 2D/3D mapping, spatial analysis, authoritative layers, field collection, offline editing/synchronisation, enterprise sharing, data management and governance | Provider registry/discovery and map-related foundations are not a GIS platform or validated spatial analysis engine | Integrate with GIS systems. Build only simple field capture/work coordination that does not pretend to be professional GIS |
| Research and laboratory operations | Benchling | Structured electronic lab notebook, experiment records, linked samples/results, schemas, collaborative editing, access controls, SOPs, audit-ready records and LIMS integrations | Professional depth packs and research planning structures are proposals; no validated ELN, LIMS, sample management or regulated research record system | Do not build a laboratory platform from templates. Partner with established scientific systems; only coordinate approved administrative workflows |
| Professional services | Certinia Professional Services Cloud | Connects sales, estimating, staffing, delivery, time/expense, billing and service financials; AI agents use operational data | 47 profiles/50 depth packs are taxonomy and planning proposals, not 47 operational professional products. Shared organisation authority and domain-specific end-to-end execution remain incomplete | Pause catalogue expansion. Select one narrow practice workflow with a domain expert and test against the incumbent actually used |
| Customer relationship management | Salesforce and established SMB CRMs | Mature customer records, pipelines, permissions, automation, reporting, ecosystem and integrations | Customer/ledger records exist in legacy back office; no unified, organisation-scoped CRM with complete lifecycle and production Core migration | Do not build a generic CRM. Only build a specialised customer workflow if evidence shows a material local gap |
| Employment and CVs | PNet, LinkedIn Jobs and established job boards | Existing vacancy inventory, alerts, candidate profiles, employer/recruiter networks and application workflows | Candidate CV and onboarding foundations exist; job matching/application paths have source-specific limitations and must be measured. mrAI does not own a comprehensive, licensed, verified vacancy inventory | Keep Phase 1 focused on CV quality and candidate experience. Secure lawful, reliable vacancy sources before claiming superior matching or coverage |
| Food ordering and delivery | Uber Eats, Mr D and direct merchant channels | Large merchant networks, live menus, ordering, payments, courier dispatch, customer support and fulfilment operations | A deterministic single-restaurant order/payment/refund pipeline exists. Generic click-and-collect adapters are discovery/preparation only; national chain menus and fulfilment are not universally connected | Keep merchant capability states separate. Win only where a real merchant/provider relationship and reliable fulfilment exist |
| Passenger transport | Uber, Bolt and inDrive | Rider identity, live products/fare estimates, dispatch, driver location and trip support | No passenger ride booking integration is implemented. Uber test-app creation is not API approval or public booking access | Do not claim ride booking. Proceed only with written provider approval, scopes and end-to-end confirmation |
| South African public services | Official department portals and authorised channels | Authoritative applications, identity checks, eligibility decisions, submission receipts and status records | Several guided Rule Books and preparation workflows exist; only five Rule Book modules are registered. Many public-service destinations are navigation/preparation only, not official submission or status integration | Differentiate through clear guidance and document preparation, but never imply government authority or successful filing without an authorised channel and receipt |
| Google Workspace | Google Gmail, Drive, Docs and Calendar | Authoritative mail, files, documents and calendars with mature permissions, sharing, search, history and APIs | OAuth integration exists, but source audit identified over-broad bundled requested scopes, insufficient validation of actual granted scopes, and a Docs create/insert verification gap | Fix least-privilege consent and provider outcome verification before expanding Workspace writes |

## 2. What the research changes

### A. WhatsApp is a channel, not a moat

Convoo already sells a South African WhatsApp-first business workspace with shared inbox, AI, automation, CRM, bookings, catalogues, inventory, quotes, invoices, payments, finance and project features. mrAI cannot win merely by being conversational or WhatsApp-native.

The only credible distinction would be deeper completion of a specific local workflow, stronger reliability, simpler onboarding, better follow-through, or a distribution advantage demonstrated with customers.

### B. Specialist incumbents must be treated seriously

Planview and Certinia are far beyond project-local assignments. Procore and Autodesk are far beyond generic project tasks. Sage and Xero are far beyond a quote/invoice ledger. ArcGIS is far beyond a map. Benchling is far beyond a research template.

Building a thin imitation in these categories would waste time and damage trust. Use the incumbent as the system of record where it is stronger; build the missing workflow layer only when a real customer needs it.

### C. South African SMME needs point to basics before AI novelty

The 2026 Shoprite/Sedfa SMME report says formal financial systems correlate with stronger competitiveness; more than a quarter of surveyed businesses still lacked formal financial tools. Among non-users, demand is more immediate for accounting, inventory and customer-management systems than for advanced AI agents or ERP.

This is a useful market signal, not proof that mrAI should build accounting software. It argues for practical outcomes and simple adoption, while integrating mature accounting systems rather than recreating them.

### D. Breadth is currently a liability

The 59-feature catalogue, 24 capability domains, 47 professional profiles and 50 depth packs are not evidence of market leadership. They increase maintenance, security, support and quality obligations. Only actual adapter coverage, verified external actions, complete workflows and customer outcomes count.

## 3. Potential beachhead to test — not yet approved

One candidate worth testing is the end-to-end workflow for a small South African field-service or trade business:

1. A customer asks for help through WhatsApp.
2. The business captures the enquiry and site details.
3. mrAI prepares a quote using the business's approved rates and materials.
4. The owner reviews and approves the exact quote.
5. On acceptance, mrAI schedules the job and assigns a team member.
6. The team records arrival, work performed, materials used and customer sign-off.
7. mrAI prepares the invoice and sends it through the approved channel.
8. Payment is confirmed from authoritative evidence or the accounting/payment system.
9. The customer receives a clear completion record and the owner sees job profitability inputs.

Why test it: it joins customer communication, quoting, scheduling, field evidence, stock/materials, invoicing and follow-up into one outcome. It may expose a gap between WhatsApp inbox tools and accounting systems.

Why it is not yet a decision: Convoo already advertises bookings, quotes/invoices, inventory and project features; Jobber and other field-service products may be stronger; mrAI has not validated demand, workflow fit, APIs, willingness to pay or a measurable advantage. A hands-on comparison and customer interviews must decide.

## 4. Required proof before selecting a beachhead

For each candidate workflow, complete all of the following:

1. Interview at least 10 target businesses in the same segment. Observe their actual current process; do not rely on general opinions.
2. Record the exact incumbent products, spreadsheets, WhatsApp groups, paper records and manual handoffs they use.
3. Trial at least the two strongest relevant products using the same realistic test scenario.
4. Record setup time, time to complete, errors, missing steps, recovery from interruptions, reporting quality and total monthly cost.
5. Test the same scenario in mrAI using a controlled test workspace and synthetic data.
6. Measure successful end-to-end completion, not just successful intent classification or a green test suite.
7. Confirm what customers would pay and what support/onboarding would cost.
8. Verify all required APIs, commercial permissions, data protection obligations and provider dependencies.
9. Have a domain practitioner review the workflow and its failure modes.
10. Proceed only if mrAI wins on a meaningful customer outcome without weakening security or reliability.

Suggested initial quality gates (to be validated and adjusted with the design partners):
- zero unauthorised consequential actions in the test set;
- zero false claims of external submission, payment, booking or completion;
- at least 99% correct task ownership on the defined regression set;
- at least 95% successful completion of the agreed happy-path workflow;
- every failed/uncertain provider action is visible, recoverable and never blindly duplicated;
- ordinary users complete core tasks without learning internal terminology;
- a measurable reduction in customer time, missed handoffs or administrative cost versus the incumbent workflow.

These are proposed release gates, not current mrAI performance claims.

## 5. Platform-wide decisions

- Freeze new breadth-only profiles, provider names and generic feature additions.
- Preserve existing services; do not silently remove food, employment, government guidance, travel, business back office or other existing value.
- Keep specialist systems as systems of record where they are stronger.
- Require a capability evidence ladder: researched → designed → connected → read-tested → write-tested → production-supported.
- Require each feature to name its authoritative data owner, actor/organisation scope, approval policy, idempotency/recovery behaviour and proof of completion.
- Keep the universal AI interpretation and deterministic execution boundary, but measure its real routing accuracy and production coverage. Architecture alone is not a moat.
- No integration is described as live because a provider appears in a registry.
- No design document, passing test, or successful dry-run build is represented as customer validation or production deployment.

## 6. Repository and release risk

At this review, PR #296 is still a draft, open and unmerged. It is 1,005 commits ahead of main, 4 commits behind, and changes 179 files. The latest head has passing Tests and Cloudflare Worker dry-run workflows, but the PR is not mergeable.

This is too large a change set to treat as a routine release. Before any merge, split or otherwise review the work in coherent, independently testable slices; reconcile the four commits behind main; inspect security-sensitive changes; and run current-head checks after the final reconciliation. Do not deploy this PR as a single unreviewed leap.

## 7. Sources reviewed

- monday.com AI project management: https://monday.com/departments/pmo
- monday.com AI workspace: https://monday.com/w/ai-info
- Planview project portfolio management: https://www.planview.com/products-solutions/solutions/project-portfolio-management/
- Asana agentic work management: https://asana.com/
- ClickUp project management: https://clickup.com/teams/project-management
- Procore platform: https://www.procore.com/platform
- Autodesk Construction Cloud / Forma: https://construction.autodesk.com/
- Certinia Professional Services Cloud: https://www.certinia.com/solutions/professional-services-cloud/
- Certinia resource management: https://www.certinia.com/solutions/professional-services-cloud/resource-management/
- Benchling Notebook: https://www.benchling.com/notebook
- Benchling Workflows: https://www.benchling.com/workflows
- ArcGIS Online: https://www.esri.com/en-us/arcgis/products/arcgis-online/overview
- Sage Accounting South Africa: https://www.sage.com/en-za/sage-business-cloud/accounting/
- Xero South Africa features: https://www.xero.com/za/accounting-software/all-features/
- Convoo South Africa: https://convoo.co.za/
- Convoo pricing: https://convoo.co.za/pricing
- Shoprite/Sedfa, The State of the SMME in South Africa 2026: https://www.sedfa.org.za/media/fxedbnlq/shoprite-state-of-the-smme-in-south-africa-2026.pdf
- PNet jobseeker FAQs: https://www.pnet.co.za/blog/jobseeker-faqs-2026/

## Final rule

**We do not enter a category because we can build a prototype. We enter only when we can prove that customers are better off using mrAI than the best practical alternative.**
