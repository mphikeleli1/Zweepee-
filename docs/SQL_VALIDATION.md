# Local SQLite validation

Validation date: 2026-12-24.

Executed the clean rebuild's 11 ordered SQL migrations against a fresh in-memory SQLite database using Python's built-in sqlite3 module.

Results:
- All 11 migrations applied without SQL errors.
- All expected Core tables were created.
- PRAGMA foreign_key_check returned no rows.
- Exact approval + matching consent produced one execution attempt.
- Replaying the same approval with a different idempotency key produced zero new attempts.
- A missing-consent case produced zero approval consumption, zero task transition and zero execution attempts; the task remained READY_FOR_VALIDATION.
- Verified completion updated the attempt, inserted one receipt and transitioned the matching active-plan task to COMPLETED.
- An inbound duplicate could not claim an active lease; an expired lease could be reclaimed; a processed event could not be replayed.

Migration 0012 was subsequently applied in isolation against minimal parent-table fixtures; a challenge row inserted successfully and PRAGMA foreign_key_check returned no violations. This does not mean the complete 12-migration chain has been rerun.

Scope and limits:
- This validates SQLite schema and SQL statement semantics in a local test database.
- It does not validate Cloudflare D1's batch/transaction behaviour, Workers runtime limits, webhook delivery, WhatsApp Flow configuration, AI model output, provider APIs or end-to-end user journeys.
- No production or preview database was touched.
