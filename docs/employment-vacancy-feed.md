# mrAI employment vacancy feeds

## Live Adzuna South Africa feed

The scheduled Worker refreshes vacancy sources every six hours. The Adzuna adapter is deliberately disabled until both API credentials and explicit commercial-use permission are configured.

### Required Worker secrets

Set these as Cloudflare Worker secrets (never commit the values):

- `ADZUNA_APP_ID`
- `ADZUNA_APP_KEY`

Using Wrangler:

```sh
npx wrangler secret put ADZUNA_APP_ID
npx wrangler secret put ADZUNA_APP_KEY
```

### Required Worker variables

Set `ADZUNA_COMMERCIAL_PERMISSION=true` only after mrAI has obtained written permission or a licence that permits its intended commercial use and display of Adzuna listings. Do not set this merely because API credentials exist.

Optional:

- `ADZUNA_SEARCH_TERMS`: comma-separated search terms. Defaults to `jobs`; maximum five terms per scheduled refresh.

Configure variables in the Cloudflare Worker settings or Wrangler environment. Do not place API keys in `wrangler.json`, source files, logs, or WhatsApp messages.

### Data and execution safeguards

- Only provider-returned listings with an ID, employer, title, location, and HTTPS application URL are stored.
- Listings retain Adzuna as their source, are marked source-verified, and expire 30 days after the provider's posting date.
- Duplicate listings across search terms are ignored within each refresh.
- Matching and approval re-check listing status, source verification, and expiry.
- Every application requires the candidate's individual WhatsApp approval.
- The approval message opens the employer/provider application page. mrAI does not claim it submitted the application.
- A candidate can reply `APPLIED MR-...` after completing the external form. This records the candidate's report, not employer-confirmed receipt.
- Automatic application submission remains disabled until a specific employer/ATS adapter is connected, tested, and approved.

## Launch checklist

1. Obtain and configure Adzuna API credentials.
2. Confirm commercial-use and display permission for mrAI's exact use case.
3. Set `ADZUNA_COMMERCIAL_PERMISSION=true`.
4. Confirm scheduled refresh logs show successful collection.
5. Verify a sample listing's employer, title, location, URL, source, and expiry before enabling job-seeker promotion.
