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

The Core task migration intentionally does not include the `ALTER TABLE whatsapp_inbound_events` statement from Worker migration 0057. That Worker-side event table belongs to the existing `DB` binding.

## Deployment prerequisites

- Provision a separate Core D1 database.
- Add its actual binding and database ID as `CORE_DB` in the Cloudflare Worker configuration/environment.
- Apply the Core migration directory to that database, not to the production Worker DB.
- Verify the Core tables and `PRAGMA foreign_key_check` before enabling Core WhatsApp traffic.
- Keep the Worker D1 migration chain and Core D1 migration chain separate.
- Do not merge, migrate or deploy without explicit approval.

The current repository `wrangler.json` does not declare a `CORE_DB` binding. The binding cannot be completed in source without the actual provisioned database ID. Until provisioned and configured, Core 2.0 and the professional features that depend on it are not live.
