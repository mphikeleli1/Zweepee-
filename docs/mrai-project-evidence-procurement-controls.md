# Project evidence and procurement controls

Status: implemented as provider-neutral domain commands and tests on the Core 2.0 development branch. This is not a production procurement service or document-management integration.

## Evidence register

`EVIDENCE_REGISTER` records an opaque storage reference, SHA-256 digest, title, evidence kind, classification and optional linked work item. The command stores metadata in the encrypted project aggregate.

The command does not upload, download, share, scan, sign, certify or independently verify a file. The digest is supplied by the trusted caller and must be computed against the actual stored bytes by a future storage adapter. Storage access must separately enforce project membership, classification and retention rules. Public URLs are rejected as storage references.

## Procurement lifecycle foundation

- `PROCUREMENT_REQUEST_CREATE` creates a draft requirement, quantity, specification, optional budget-line link and required-by date.
- `PROCUREMENT_BID_RECORD` records a supplier reference, amount, currency and mandatory registered evidence reference.
- `PROCUREMENT_AWARD_PROPOSE` creates a proposal only after the application supplies a valid action-specific approval verifier for `project.procurement.award`.

No command contacts suppliers, issues an RFQ, evaluates statutory tender compliance, signs a contract, creates a purchase order, commits funds, pays a supplier or confirms delivery. Those require separately authorised adapters, verified identities, policy checks, one-time approvals and reconciliation.

## Authority and compatibility

Each command maps to a distinct project permission. Existing project records receive empty defaults for the newly introduced collections, so older encrypted aggregates remain readable. The D1 application service does not yet supply the approval verifier or provision these new operational grants; award proposals and unauthorised writes therefore fail closed until those controls are integrated.

## Next engineering gates

1. Add secure R2 evidence storage with content hashing, malware scanning, immutable version references and scoped reads.
2. Add workspace membership and classification-aware access checks for evidence retrieval and sharing.
3. Integrate the approval ledger with actor, workspace, project, action, supplier, amount, currency, quote version, expiry and one-time consumption.
4. Add deterministic procurement policies: competition thresholds, conflict declarations, supplier onboarding and audit requirements, configured by jurisdiction and organisation.
5. Add supplier communication adapters only after explicit per-channel permission and send approval.
6. Add purchase-order, delivery, invoice and accounting reconciliation as separate state machines; never infer payment or receipt from a user message.

This increment is a safe domain foundation, not a claim that procurement or document management is live.
