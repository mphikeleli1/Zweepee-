# mrAI Personal Vault

## What is included

The Vault has two protected parts:

- **Private documents:** CVs, qualifications, proof of address and other supported documents. File contents and descriptive details are encrypted before storage.
- **Personal records:** user-approved activity notes such as rent, purchases, bills, income and airtime. Each entry is encrypted and carries an evidence label.

The WhatsApp session routes personal Vault requests through mrAI’s universal intent interpreter before deterministic PIN, consent and record checks. The interpreter identifies the request; it cannot unlock the Vault, approve a deletion, or write a record. The WhatsApp session handles the currently supported Vault operations only after that validated intent. Account erasure also removes the new Vault records, PIN verifier and consent settings when the configured Vault storage is available.

## PIN protection

- Six digits, stored only as a salted PBKDF2-HMAC-SHA256 verifier.
- The owner key is the same keyed pseudonym used by the encrypted document Vault.
- Five failed attempts trigger a 15-minute lock.
- PIN setup and unlock happen on a same-origin HTTPS page opened from WhatsApp; the PIN is never sent as a WhatsApp message.
- The page uses a short-lived, one-use token. The token is consumed on the first submission and is not retained in the WhatsApp session.
- A successful PIN check opens the records for five minutes.
- The PIN is a local Vault gate, not identity proof and not permission to share documents.
- Do not reuse a banking PIN.

## WhatsApp commands

- `my records` — set up or enter the PIN, then view saved activity records.
- `turn on my memory` — explicitly enable personal memory and activity recording.
- `record rent R8500` or `record purchase R120` — save an entry as **USER REPORTED**. It is not proof of payment.
- `my financial history` — totals across the latest 200 records, separated by evidence label. Older records are not included in these totals. It is not a credit score.
- `correct record RECORD_ID description corrected details` — correct an entry without silently changing its evidence label.
- `export my records` — return a text export of up to the latest 200 entries in WhatsApp.
- `stop remembering me` — pause future activity recording; existing entries remain.
- `delete all my records` — request deletion, followed by exact confirmation.
- `CANCEL` — cancel a pending PIN or records-deletion step.

## Evidence rules

Every activity entry is one of:
- **USER_REPORTED:** the user told mrAI; no outside proof is implied.
- **PROVIDER_CONFIRMED:** a connected provider returned a verified confirmation.
- **INFERRED:** a system estimate, never proof of a payment or transaction.

This branch only accepts user-entered activity and labels it USER_REPORTED. It does not create provider-confirmed events or infer financial behaviour. It does not calculate a credit score, lending decision or repayment recommendation.

## Storage and privacy

- Dedicated `VAULT_DATA_ENCRYPTION_KEY` is required; never commit or paste it into chat.
- R2 file bytes and D1 record payloads are encrypted with AES-GCM.
- D1 stores keyed owner pseudonyms rather than raw WhatsApp IDs for new Vault tables.
- Record creation requires explicit memory and economic-record consent.
- Users can pause recording without deleting existing records, correct their own entries, export their records, or delete them.
- Account erasure removes the user's encrypted Vault documents, PIN verifier, consent settings and personal activity records when the Vault secret and R2 binding are configured.
- External records held by WhatsApp, employers, banks, payment providers or other parties are outside mrAI's control.

## Required before production use

1. Apply migrations `0064_mrai_user_vault.sql`, `0065_mrai_vault_pin.sql`, `0066_mrai_personal_records.sql` and `0067_mrai_vault_pin_challenges.sql`.
2. Provision the private R2 bucket and bind it as `MRAI_VAULT_BUCKET`.
3. Provision a strong dedicated `VAULT_DATA_ENCRYPTION_KEY` Worker secret.
4. Connect document upload and download to authenticated WhatsApp actions; this branch does not silently migrate existing CVs or legacy files.
5. Run the full test suite and Worker dry-run build before merge or deployment.
6. Add operational backup, key rotation, malware scanning and orphan cleanup before broad document rollout.
