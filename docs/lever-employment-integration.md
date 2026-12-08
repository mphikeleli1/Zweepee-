# Lever employment application integration

mrAI can submit applications directly to a Lever-hosted recruitment system when the employer has authorised the integration and supplied an API key.

## Worker configuration

Set the Cloudflare Worker secret:

- `LEVER_API_KEY`: API key issued by the employer's Lever account administrator. Treat it as a privileged secret; never put it in WhatsApp, source control, vacancy records, or logs.

This initial connector supports one employer-authorised Lever account per Worker deployment. A multi-employer OAuth/token vault is a separate integration step.

## Vacancy metadata

A vacancy can use the Lever adapter only when its `raw_json` contains the following verified metadata:

```json
{
  "lever": {
    "provider": "LEVER",
    "postingId": "the-employer-issued-posting-uid",
    "jobUrl": "https://jobs.lever.co/employer/posting-uid"
  }
}
```

The vacancy must also have `source_verified = 1`, be active, and not be expired. The adapter checks the employer's live application form before submitting.

## Candidate profile

The existing employment journey supplies the candidate's name, phone, and saved onboarding profile. The profile must contain a valid `email`. Required employer form answers must be supplied under `leverAnswers` (or `applicationAnswers`), keyed by Lever field ID or field name. Optional personal-information fields can be supplied under `leverPersonalInformation`; optional URL fields under `leverUrls`.

A previously uploaded Lever resume URI can be supplied as `leverResumeUri`. The adapter does not fabricate a CV file or invent answers. If the employer requires information that is missing, it stops and reports the missing fields instead of submitting an incomplete application.

## Submission and evidence

- The existing candidate mandate and individual WhatsApp application approval remain mandatory.
- Only published or unlisted Lever postings can be submitted through the endpoint.
- A Lever HTTP 201 response with an application ID is recorded as submitted.
- Lever's documented apply endpoint does not describe an idempotency-key facility. If the network outcome is ambiguous, mrAI marks the application `SUBMISSION_UNCERTAIN` and does not retry automatically, preventing duplicate applications.
- This connector does not imply that every South African employer uses Lever. Other employers require their own authorised ATS connector or the secure external portal handoff.

Official API documentation: https://hire.lever.co/developer/documentation


## Private CV upload through WhatsApp

After completing a job-seeker profile, a candidate can send a PDF, DOC or DOCX document directly in the WhatsApp chat. The webhook accepts only HTTPS media links from the configured Green-API media hosts, validates the file signature, and limits the upload to 10 MB.

The CV is stored as base64 in the existing private Cloudflare KV namespace under a key containing a SHA-256 hash of the WhatsApp number, not the number itself. The stored object expires automatically after 90 days. Replacing or deleting a CV removes the previous KV value. No public download URL is created.

When a Lever application form requires a resume/CV file field, the adapter reads the private KV value, uploads it to Lever's temporary `POST /v1/uploads` endpoint, then includes the returned URI in the application payload. Lever's upload URI expires after 24 hours, so the upload is performed immediately before the application. If a required file or answer is missing, submission stops.

No CV is shared with an employer until the candidate has approved that specific application. A successful KV save only confirms private storage; it is not an application submission. Candidates can send `DELETE MY CV` in WhatsApp to remove their stored CV.

## Discovering live employer vacancies

Set the Worker variable `LEVER_JOB_SITES` to a comma-separated list of public Lever site slugs. Use `site-slug:Employer Name` so the company name shown to candidates is explicit, for example:

```text
exampleco:Example Company,anotherco:Another Company
```

The scheduled Worker reads each configured public board from Lever's public Postings API and stores the returned published postings as source-verified vacancies. It retains the posting UID, official hosted job URL and application URL. Only ZAR salary ranges are converted to Rand values; other currencies are not mislabelled as Rand.

This feed does not require an employer API key to read public jobs. Actual in-WhatsApp submission still requires a separate employer-issued Lever API key with permission to retrieve application questions, upload files and apply to postings. Without that key, the candidate receives the official application link and mrAI does not claim submission.

The public feed is opt-in by site slug: mrAI does not crawl or invent employer site names. Official reference: https://github.com/lever/postings-api
