# mrAI Employment — vacancy-source coverage audit

**Audit date:** 14 December 2026  
**Scope:** Phase 1 candidate vacancy discovery. This is a source and permission audit, not a claim that every source is configured or live.

## Current implementation

| Source | Current integration | Gate / limitation |
|---|---|---|
| Adzuna South Africa | API collector; five rotating candidate-role queries plus configured search terms | Requires API credentials and explicit commercial-use permission. Provider results are limited to the source query and freshness window. |
| Lever | Public job-board collector | Only explicitly configured `LEVER_JOB_SITES` are read. Submission requires separate employer-authorised ATS credentials; otherwise the candidate receives the original application link. |
| Greenhouse | Read-only public Job Board API collector added in this PR | Only explicitly configured `GREENHOUSE_JOB_BOARDS` are read. Public API access is not treated as blanket redistribution permission; configure only after the board's terms or written permission allow mrAI to display its listings. |
| GovPosts | RSS collector for all-province jobs and circulars | Disabled unless `GOVPOSTS_COMMERCIAL_PERMISSION=true`. GovPosts describes its free RSS/widget offer as non-commercial and public-interest use; commercial use needs confirmation. |
| Official DPSA / gov.za | Official circular/annexure discovery and bounded PDF text extraction | The official site publishes the Public Service Vacancy Circular weekly (except December) with national and provincial vacancy documents. The latest circular is No. 44 dated 4 December 2026; DPSA's 2027 schedule says the first 2027 circular is due 15 January 2027. Public-service applications require the Z83 form and CV, with additional documents where the advert asks for them; applications go to the department named in the advert. Use the original department advert and closing date as authoritative evidence. |

The exact Cloudflare runtime values for Adzuna credentials/permission, Lever board slugs and Greenhouse board tokens were not verifiable from repository configuration. Do not assume these feeds are active merely because their collectors exist.

## Strong broader-coverage candidates

### Headcount Labs — promising, but written clarification required

Its South Africa page reported **25,813 open jobs, 806 employers and 50 hiring platforms** on 13 December 2026. Its API supports country filtering (`country=ZA`), currentness and stale filters, source/application links, timestamps, and an incremental changes feed. It advertises 100,000 free record deliveries per organisation per UTC month, then US$0.01 per 1,000 additional records.

Official references:
- https://headcountlabs.com/countries/south-africa/
- https://headcountlabs.com/docs/jobs/
- https://headcountlabs.com/docs/fields/
- https://headcountlabs.com/docs/ingestion-strategy/
- https://headcountlabs.com/docs/rate-limits/

**Do not integrate until the intended mrAI use is confirmed with the provider.** Its data licence is ODbL 1.0 / DbCL 1.0: public use requires attribution and a public derivative database must be shared under ODbL. Employer job-description text and personal details in postings are not licensed by Headcount Labs. Its terms also restrict using its data as a factor in deciding an individual's eligibility for employment. We need written clarification that candidate-side job discovery/recommendation is permitted, and a clear approach to job-description text, attribution and any share-alike consequences.

References:
- https://headcountlabs.com/license/
- https://headcountlabs.com/terms/

### Techmap / JobDataFeeds — second provider to evaluate

Its South Africa page reports roughly 42,100 new postings per month across job boards, ATS career pages and aggregators. It lists a daily data feed at US$39/month and an API at US$1 per 1,000 jobs. However, the website terms say purchased API/data rights are governed by separate RapidAPI, AWS Data Exchange or signed agreements. Review the actual subscriber agreement and redistribution rights before using it.

References:
- https://jobdatafeeds.com/data/countries/za
- https://jobdatafeeds.com/terms

## Market benchmark

SPANi describes a multi-source approach using employer ATS feeds, government vacancy sources and South African job sites. It retains original links, deduplicates to the most official source, applies expiry and scam checks, and respects robots.txt and request limits. This is a useful quality benchmark, not permission to copy its data.

Official government references:
- https://www.dpsa.gov.za/newsroom/psvc/
- https://www.gov.za/nso/government-jobs-week
- https://www.gov.za/services/services-residents/world-work/looking-employment/employment-public-service

Reference: https://spani.co.za/methodology

## Next work

1. Verify which Adzuna credentials/permissions and Lever board slugs are actually configured in Cloudflare; do not expose secrets in logs or PRs.
2. Obtain written permission for any commercial reuse that is not already covered by source terms.
3. Ask Headcount Labs to clarify candidate-side matching/recommendations and job-description rights; compare with Techmap's actual subscription licence.
4. Expand direct employer feeds only through documented public APIs and approved board lists (Greenhouse is now supported; SmartRecruiters and other ATS sources remain candidates for later adapters).
5. Expand DPSA source coverage beyond the latest five circulars and monitor amendments/withdrawals so previously promoted posts can be closed or corrected promptly.
6. Measure coverage and quality by unique active jobs, province, role family, source freshness, duplicates, original-link validity and application availability. Do not claim comprehensive South African coverage until those measurements support it.

**Non-negotiable:** no restricted scraping, no invented vacancy details, no stale or unverified job presented as current, and no application submission without the existing vacancy-specific candidate approval controls.


## Z83 application preparation (implemented in this PR)

For public-service vacancy packs, mrAI now links the official editable Z83 form effective 1 January 2021 and adds a candidate confirmation step before the pack can pass completeness review.

Privacy boundary:
- mrAI does not ask candidates to send identity/passport numbers, race, gender, disability, criminal-history or other sensitive declarations in WhatsApp.
- Candidates complete those declarations directly in the official Z83 form.
- The candidate must confirm that the form has been completed, checked, signed and dated before the application pack can pass review.
- This confirmation is candidate-reported; it is not proof that a form was uploaded or received by the department.
- The original advert remains authoritative for the department, destination, reference number, closing date and any extra attachments.
- The candidate still separately approves the exact application. For external-only departments, they must submit the Z83, CV and advert-required documents through the destination in the advert.

Official editable Z83:
https://www.dpsa.gov.za/dpsa2g/documents/vacancies/editable%20Approved%20New%20Z83%20form%20Gazetted%206%20Nov%202020.pdf

Official instructions:
https://www.dpsa.gov.za/newsroom/psvc/
https://www.gov.za/services/services-residents/world-work/looking-employment/employment-public-service

**Official DPSA document discovery (added in this PR):** a scheduled, read-only collector now follows the official PSVC index, discovers the latest five circular pages, and records official full-circular and department/province annexure PDF URLs in `SESSIONS_KV`. It only accepts HTTPS PDFs hosted on `www.dpsa.gov.za` under the official vacancies document path. Records retain circular number/year, posting date, department/province label, original PDF URL and circular page URL. The index is refreshed by the existing scheduled Worker; discovered documents expire from the index after 180 days.

**Important boundary:** the PDF text-extraction stage is implemented. Extracted annexures are split into individual post drafts with deterministic capture of post title/code, reference number, employer, centre, salary, closing date, requirements, duties, enquiry and application instructions/email, plus the original source excerpt, section-header evidence, official PDF URL and an HTTPS application portal URL when one is explicitly present in the advert. Candidate packs show both the source PDF and the extracted portal link. Department-section boundaries prevent one department's shared application instructions or closing date from being attached to the previous department's post. SAST deadlines in both `at 16:00` and `@ 15h45` formats are converted to UTC for expiry checks. Drafts are stored separately in KV with `PENDING_VALIDATION` or `INCOMPLETE_SOURCE_EXTRACTION`; they cannot enter candidate matching in that state. A deterministic promotion gate now checks that the PDF URL is on the official DPSA host/path, title/reference/location/application instructions appear in the extracted post evidence, the department appears in the annexure header, the closing date is still in the future, and an email or explicit physical/online application destination is present. Only passing drafts are inserted once into `employment_vacancies` as active/source-verified records, with the original PDF URL, exact reference, salary, expiry and full requirements/duties/application instructions retained. Expired or incomplete drafts are not promoted. Candidate packs now show the original advert PDF and the exact application instructions extracted from it, and explicitly say mrAI has not emailed or submitted anything.

**Remaining gaps:** this pipeline has not yet been proven against a representative sample of real DPSA annexures across departments and provinces. PDF text extraction can vary by layout and scan quality; drafts with missing or ambiguous fields remain pending and are not offered. The promotion gate also needs operational monitoring for amendments, withdrawals, duplicate posts across circulars and broken original PDF links. Closing dates are interpreted as South African Standard Time (UTC+2) before expiry checks. The current implementation is not a claim of comprehensive DPSA coverage.
