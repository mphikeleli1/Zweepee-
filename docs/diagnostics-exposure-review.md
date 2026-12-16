# Production diagnostics exposure review

**Repository visibility:** GitHub reports this repository as public.

## Historical findings

The following historical workflow revisions and runs were checked:

- At commit `ea8c8ee52a35dc8c55c5bc556ae56912bb57732f`, the Cloudflare diagnostics workflow could run on `push` to `main` and on `workflow_run`. Its D1 diagnostic step decrypted stored execution records and printed fields including file identifiers, file names, and Drive links. The push run `48735109176` completed that diagnostic step successfully.
- The same workflow revision captured raw `wrangler tail` JSON into a `worker-tail.jsonl` artifact on a `workflow_run`. Run `48735178050` completed and uploaded that artifact. The artifact is no longer listed in the run's current artifact inventory; its configured retention was two days.
- At commit `930a6c908c362aef868a0ac81dc435a2d2f2f170`, the Google OAuth diagnostics workflow could run on `push` to `main` and printed raw log entries matching the Google OAuth prefix. Push run `48356953796` completed successfully.

Because the repository was public, the historical workflow logs and any retained artifacts may have been accessible to people with public repository read access while they existed. The workflow code establishes a potential exposure; it does **not** establish that anyone downloaded, viewed, or misused the information. No evidence of third-party access was found in the workflow/run metadata reviewed. The historical raw log contents were not copied into this review. The historical Actions run logs themselves were still retrievable during this review and were not deleted. GitHub's default workflow-log retention is 90 days, but repository settings can shorten or extend retention.

## Current safeguards

- Both diagnostics workflows are manual-dispatch only.
- OAuth diagnostics require the protected `production` environment and its required-reviewer rule.
- OAuth tail output is reduced to event counts, outcome states, exception types, and allowlisted error codes.
- Raw log lines, URLs, file identifiers, file names, and Drive links are not printed or uploaded as artifacts.
- CI does not decrypt execution records or Google token data.

## Recommended incident follow-up

Review repository and organization audit logs for historical artifact downloads and workflow-log access if those records are available. If any sensitive token, credential, or link was present in historical output, rotate the affected credential or revoke the affected access. Do not rotate the application encryption keys casually: first prepare a data re-encryption plan so existing encrypted records remain readable.
