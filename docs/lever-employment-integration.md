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
