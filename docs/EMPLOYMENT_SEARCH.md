# Employment search capability

## Scope

The first end-to-end capability is employment search, beginning with drone-specialist roles. The universal interpretation gateway extracts a canonical `entities.role` and `entities.location`; if either is missing, it asks a focused question before the search adapter is called.

The search adapter is read-only. It does not create an action plan, request approval, submit an application or change an external record. Its returned listings and source-check evidence are retained in the same task's encrypted Vault context, so the next WhatsApp reply can select an exact result without starting a parallel journey. A selected vacancy ID is resolved only against those stored results; invented IDs are rejected. Search results are shown only when returned by a configured employer feed. An empty result is not represented as proof that no jobs exist elsewhere.

## Direct source adapters

The first connector supports public employer feeds:

- Greenhouse Job Board API: `GET https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs?content=true`. Public job listings do not require authentication. See [Greenhouse Job Board API](https://docs.greenhouse.io/job-board).
- Lever Postings API: `GET https://api.lever.co/v0/postings/{site}?mode=json&limit=100`. See [Lever Postings API](https://github.com/lever/postings-api).

The adapter validates source identifiers, HTTPS job links and expected provider domains. It filters returned records against the requested role and location, limits result count, records source-check time, and reports feed failures. It does not scrape private portals, bypass access controls or invent vacancy details.

## Configuration and readiness

Migration 0015 seeds `EMPLOYMENT / SEARCH / sa-job-board-search` as `NOT_CONFIGURED` with `execution_mode=READ_ONLY`. Its `metadata_json` must be configured with an explicit source list, for example:

```json
{
  "sources": [
    {"type":"GREENHOUSE","boardToken":"employer-board-token","company":"Employer Name"},
    {"type":"LEVER","site":"employer-site","company":"Employer Name"}
  ]
}
```

Do not mark the capability `VERIFIED` until each configured employer feed has been checked and its source identity, listing fields and job URLs have been confirmed. The adapter is registered in code, but no employer source list is configured yet; therefore the capability remains unavailable for live searches. The first employer-source increment must configure and verify real public feeds before any vacancy is shown.

## Applications

Application submission is a separate consequential action. Greenhouse's public Job Board API requires an employer-issued API key for POST application submission; Lever's Postings API also requires an employer-generated Postings API key. These are employer integration credentials, not candidate credentials. mrAI must not invent or reuse a generic key. Until an employer authorizes the integration, the provider remains PREPARATION_ONLY and the user can continue through the employer's official application page. It must use a verified direct employer integration or permitted official application workflow, prepare the exact application snapshot, obtain explicit action-specific approval, submit once, reconcile uncertain outcomes and return a verified provider receipt. No application submission adapter is included in this search-only increment.
