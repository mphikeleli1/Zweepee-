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

The current repository `wrangler.json` does not declare a `CORE_DB` binding. The binding cannot be completed in source without the actual provisioned database ID. Until provisioned and configured, Core 2.0 and the professional features that depend on it are not live.
