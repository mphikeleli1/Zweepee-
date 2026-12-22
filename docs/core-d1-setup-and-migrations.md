# Core D1 setup and migration target

Core 2.0 deliberately requires a separately provisioned D1 binding named `CORE_DB`. It must not fall back to the Worker `DB` binding.

## Separate migration chain

The Worker D1 migration chain in `migrations/` is not the Core D1 migration chain. Apply the files in `migrations/core/` to the separately created Core D1 database, in filename order:

1. `0001_core_v2_journeys.sql`
2. `0002_core_v2_approvals.sql`
3. `0003_core_v2_tasks.sql`
4. `0004_core_v2_inbound_events.sql`
5. `0005_core_v2_inbound_event_payload.sql`
6. `0006_mrai_professional_profiles.sql`
7. `0007_mrai_professional_reminder_outbox.sql`
8. `0008_core_trades_providers.sql`
9. `0009_core_trades_provider_verification_audit.sql`
10. `0010_core_trades_provider_verification_expiry.sql`
11. `0011_core_trades_provider_authority_credentials.sql`
12. `0012_core_trades_provider_consent_audit.sql`
13. `0013_core_trades_provider_evidence_responses.sql`
14. `0014_core_trades_jobs.sql`
15. `0015_core_trades_provider_selection.sql`
16. `0015_core_trades_quotes_and_lifecycle.sql`
17. `0016_core_trades_appointments.sql`
18. `0017_core_trades_job_work_events.sql`
19. `0018_core_trades_job_variations.sql`
20. `0019_core_trades_appointment_cancellations.sql`
21. `0020_core_trades_verification_provenance.sql`
22. `0021_core_trades_job_cancellations.sql`
23. `0022_core_trades_verified_scopes.sql`

The two `0015` files are distinct ordered migrations: provider selection creates the shared lifecycle ledger first; the quote migration then creates the quote table. The quote migration must not recreate or alter the lifecycle ledger.

The Trades workflow uses the existing Professional Work OS records for crew, procurement, customer billing, labour, expenses and handover. It does not create duplicate operational stores.

The Core task migration intentionally does not include the `ALTER TABLE whatsapp_inbound_events` statement from Worker migration 0057. That Worker-side event table belongs to the existing `DB` binding.

## Deployment prerequisites

- Provision a separate Core D1 database.
- Add its actual binding and database ID as `CORE_DB` in the Cloudflare Worker configuration/environment.
- Apply the Core migration directory to that database, not to the production Worker DB.
- Verify the Core tables and `PRAGMA foreign_key_check` before enabling Core WhatsApp traffic.
- Keep the Worker D1 migration chain and Core D1 migration chain separate.
- Do not merge, migrate or deploy without explicit approval.

## Current repository configuration (inspected 23 December 2026)

The current `wrangler.json` declares both `DB` and `CORE_DB`, but both point to the same D1 database:

- `DB`: `myai-v25-db` / `2cdfc577-13bd-4997-94ff-84ebdfed07dc`
- `CORE_DB`: `myai-v25-db` / `2cdfc577-13bd-4997-94ff-84ebdfed07dc`

This is **not database isolation**. The Core runtime correctly refuses to treat `DB` as an acceptable fallback, but the present Wrangler alias would still expose the same underlying database through both names. Do not enable Core traffic or apply the Core migration chain while these IDs match.

Cloudflare provisioning is intentionally a later manual step. Once the separate D1 database exists, update only the `CORE_DB` binding with its real database name and ID. Keep `DB` unchanged. Then apply the ordered `migrations/core/` chain to the new database and verify its schema and foreign keys. Do not point the root `migrations/` chain at the new Core database.

The source-level architecture audit now reports the database-isolation state as one of `CORE_DB_NOT_CONFIGURED`, `CORE_DB_ALIASES_WORKER_DB`, or `SEPARATE_DATABASES_CONFIGURED`. This is a static configuration check, not proof of Cloudflare's deployed bindings. Until a distinct database is provisioned, configured and verified, Core 2.0 remains **not ready for production cutover**.


## Repository migration rehearsal

`scripts/validate-migrations.sh` now replays the Worker migration chain against one disposable SQLite database and the isolated `migrations/core/` chain against a second, independent disposable database. It checks the required Core tables and runs `PRAGMA foreign_key_check` on both. This is a repository-level SQLite rehearsal only; it does not apply migrations to Cloudflare D1 or prove the deployed D1 ledger/schema.


## Runtime isolation attestation — 23 December 2026

Core runtime now fails closed unless `CORE_DB_ISOLATION_CONFIRMED=true` is present. A D1 binding named `CORE_DB` is not proof that it points to a different physical database: the current checked-in Worker configuration aliases it to the Worker `DB` database.

Do not set this variable now. Set it only after Cloudflare provisioning is complete and the actual Worker and Core D1 database IDs have been independently checked and confirmed different. Keep it absent or false until then. The source guard supplements, but does not replace, the architecture audit of the binding IDs.
