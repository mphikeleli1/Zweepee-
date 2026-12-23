# mrAI data migration and cutover plan

**Status:** Design only. No production access or migration authorised.

## Principles

- Preserve user-owned records, application history, consent evidence, payment/settlement records, audit history and Vault custody metadata.
- Do not preserve defective orchestration authority.
- Never dual-write task transitions to two systems.
- New development and preview resources must be isolated from production.
- All exports and imports must be actor-scoped, repeatable and verifiable.
- Raw credentials and plaintext documents must never be exported into ordinary logs or task payloads.

## Inventory classes

Each legacy dataset must be classified before migration:
1. authoritative current state;
2. historical immutable evidence;
3. derived/cache data that can be regenerated;
4. duplicate/conflicting records;
5. expired or legally deletable data;
6. corrupt/unverifiable records requiring quarantine.

## Required mapping

For every source table or object, document:
- source binding and table/object;
- primary and ownership keys;
- destination entity/table;
- transformation and schema version;
- encryption and key-version requirements;
- provenance fields;
- deduplication key;
- expected row counts and aggregate hashes;
- handling of invalid or conflicting records.

## Safe sequence

1. Read-only inventory of production schemas and object metadata.
2. Read-only export to an access-controlled staging area.
3. Deterministic mapping and validation tooling.
4. Import dry-run into isolated development/preview databases and object storage.
5. Compare counts, actor ownership, hashes, foreign keys, task histories, consent/approval bindings and Vault references.
6. Exercise rollback and restore from backup.
7. Obtain written founder approval for a production migration window.
8. Perform a controlled migration with an immutable run manifest.
9. Verify post-migration invariants before traffic changes.
10. Obtain separate approval for traffic cutover.
11. Retain rollback capability until the agreed observation period passes.

## Cutover constraints

- Existing production remains authoritative until the new system passes preview acceptance and migration reconciliation.
- The new system must not accept live user traffic against production data before cutover approval.
- No simultaneous task ownership. A single explicit cutover point determines which system can create/update/execute tasks.
- Provider credentials and webhook secrets are provisioned independently for each environment.
- Rollback must restore routing and preserve events received during the cutover window for replay/reconciliation.

## Required sign-off evidence

- Source-to-destination mapping complete.
- No unexplained missing or duplicate critical records.
- Actor isolation checks pass.
- Vault object hashes and metadata reconcile.
- Consent and approval history remains verifiable.
- Payment and settlement history reconciles.
- All migration and rollback tests pass.
- Operational owner confirms backups and rollback procedure.
- Founder explicitly approves production migration and, separately, traffic cutover.
