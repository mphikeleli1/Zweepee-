# South African employment opportunity source strategy

Last reviewed: 14 December 2026

## Objective
Build a reliable national opportunity-discovery layer. Count only opportunities mrAI can lawfully access, refresh, deduplicate, attribute and route candidates to. Public visibility alone does not grant permission to automate collection or reuse content.

## Existing ingestion paths

| Source | Existing implementation | Current gate / limitation |
|---|---|---|
| DPSA Public Service Vacancy Circular | Official index discovery, annexure extraction and promotion | Weekly circular; PDF extraction and promotion must succeed |
| GovPosts | RSS collector stages entries as unverified | Hard-gated by `GOVPOSTS_COMMERCIAL_PERMISSION`; API documentation requires attribution and describes free use as non-commercial/public-interest |
| Adzuna ZA | API collector | Credentials and explicit commercial permission required |
| Lever | Public postings API | Only explicitly configured employer boards |
| Greenhouse | Public Job Board API | Only explicitly configured employer boards |

PR #201 makes structured collector failures and partial errors fail the durable scheduled task. PR #203 adds a protected source-health endpoint and stores an allowlisted per-run metric summary (fetched/stored/skipped/error counts and related feed counters) without persisting raw provider payloads or candidate data. A green scheduled task must not be mistaken for proof of active source coverage.

## Highest-priority expansion: SA Youth Partner Network

SA Youth is a major national opportunity network for young work-seekers. Its developer portal advertises APIs and webhooks for partners, including opportunity sharing, recruitment-process management and applicant transfer into partner pipelines.

- Developer portal: https://developers.sayouth.org.za/
- Partner onboarding: https://app.sayouth.co.za/
- Support: info@sayouth.co.za
- Candidate platform: https://sayouth.mobi/

### Confirmed
- There is a formal Partner Network integration route.
- The developer portal advertises APIs and webhooks.
- Harambee describes SA Youth as a free platform for young people aged 18–34, with work, learning, volunteer and work-experience opportunities.
- Partners can use the network to publish opportunities and manage recruitment workflows.

### Must be confirmed with the partner team
The public API documentation requires partner access and was not readable without it during this review. Do not assume mrAI can read/search the whole opportunity catalogue. Confirm:

1. Can an approved partner search/read active opportunities, or only publish opportunities and retrieve applicants for its own listings?
2. Which fields are available: title, description, employer, location, eligibility, closing date, source URL, status and updated timestamp?
3. Are pagination, incremental updates, webhooks, withdrawal/expiry notices and stable IDs supported?
4. May mrAI display, cache, rank and link candidates to the SA Youth application journey?
5. Must candidates also register directly with SA Youth? How do consent and account linking work?
6. What are the partner approval, rate-limit, attribution, retention and commercial-use conditions?

### Integration boundary
Start with read-only opportunity discovery and a candidate-controlled application handoff. Do not send candidate CVs, profiles or personal data to SA Youth merely to discover opportunities. Any future write operation or candidate-data transfer requires a separate, explicit candidate approval and a partner-approved API contract.

SA Youth is youth-focused (18–34). It cannot be the only source or exclude candidates aged 35+.

## ESSA: important, but not a public feed

Official portal: https://essa.labour.gov.za/EssaOnline/WebBeans/

The public ESSA landing page says individuals must register and log in before searching its employment database. It also describes employer/organisation registration and matching. It is not a public vacancy feed mrAI can simply ingest.

The South African Government identifies ESSA as part of the National Pathway Management Network. A government speech described work to link ESSA and SA Youth through APIs. Confirm current partner availability and scope directly with the Department of Employment and Labour/Harambee.

Do not automate candidate logins, collect ESSA passwords or scrape authenticated search results. Pursue an approved institutional integration.

## Other official sources to assess

| Source | What is visible | Safe next step |
|---|---|---|
| Gov.za Government Jobs directory | Official directory of national department vacancy pages and links to DPSA, Vuk'uzenzele, ESSA and youth pathways | Maintain as a source-discovery directory; it is not itself a distinct vacancy feed |
| DFFE eRecruitment | Public vacancy listing and detail pages; applications require portal sign-in | Review robots/terms and obtain permission before automated collection |
| Home Affairs eRecruitment | Official dedicated online recruitment portal | Confirm public listing access, terms and permitted automated use |
| Department of Employment and Labour vacancies | Public vacancy listing | Department says vacancies are also in DPSA circular; deduplicate and do not count as net-new |
| Provincial departments, municipalities and public entities | Separate official vacancy pages and recruitment systems | Add one adapter at a time after access/permission review |

## Private-sector coverage
- Keep Lever and Greenhouse limited to explicitly configured public employer boards.
- Adzuna requires the permission and credentials already enforced by code.
- Do not scrape PNet, Careers24, CareerJunction, LinkedIn or other boards without an approved API, licence or written permission.
- Prioritise direct employer feeds and formal platform partnerships over brittle scraping.

## Coverage measurement required before launch

Every source must have an honest state:
- `ACTIVE`: recent successful fetch, including a valid empty result.
- `FAILED`: request, parse, provider, credential or partial-feed failure.
- `BLOCKED_PERMISSION`: permission/licensing unresolved.
- `NOT_CONFIGURED`: provider exists but boards, search terms or credentials are absent.
- `STALE`: last successful fetch exceeds the source freshness window.

Report per source: last attempt/success; fetched, parsed, stored, rejected, duplicate and expired counts; partial errors/reason codes; freshness distribution; vacancy counts by province, role family and employment type; and proportion with valid original advert/application URL and closing date.

Never count a source as active because its scheduled function returned without throwing. Never count staged/unverified listings as verified vacancies.

## Immediate sequence
1. Keep PR #201's honest scheduled-feed failure handling.
2. Obtain SA Youth Partner Network access and confirm read/search permissions and schema.
3. Confirm ESSA–SA Youth integration status and approved partner route.
4. Review DFFE and Home Affairs public portals for robots/terms and written permission.
5. Expand one approved source at a time with fixture tests, deduplication, expiry handling and truthful source-health metrics.
6. Measure coverage by role, geography, age group and opportunity type before launch.

## Reference sources
- DPSA: https://www.dpsa.gov.za/newsroom/psvc/
- Government Jobs directory: https://www.gov.za/about-government/government-jobs
- ESSA: https://essa.labour.gov.za/EssaOnline/WebBeans/
- SA Youth Developer Portal: https://developers.sayouth.org.za/
- Harambee work seekers: https://www.harambee.co.za/work-seekers/
- GovPosts API docs: https://govposts.co.za/developers/docs
- GovPosts developer overview: https://govposts.co.za/developers
- DFFE eRecruitment: https://erecruitment.environment.gov.za/Vacancy?search=&type=
- Department of Employment and Labour vacancies: https://www.labour.gov.za/Vacancies/Pages/Vacancies-List.aspx
