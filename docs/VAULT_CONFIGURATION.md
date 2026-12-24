# Vault configuration

The clean Worker uses one actor-scoped encrypted Vault for complete interpreted task context (intent, entities, missing-information fields and clarification text), action-plan payloads and verified provider receipts. Raw WhatsApp audio, image and document bytes are processed in memory and are not persisted by the modality handlers.

Required Cloudflare bindings/secrets:
- `DB`: the clean rebuild D1 database, with the Vault schema migration applied.
- `VAULT_BUCKET`: an R2 bucket binding used only for encrypted objects.
- `VAULT_KEYRING_JSON`: a secret containing a JSON object whose keys are integer key versions and whose values are base64-encoded key material.
- `VAULT_KEY_VERSION`: the integer version used for new objects. Keep older versions in the keyring while objects encrypted with them remain.

Example shape only (not a usable key):
```json
{"1":"BASE64_ENCODED_RANDOM_KEY_MATERIAL"}
```

Never put real key material in source control, chat, logs or D1. Generate and configure it through Cloudflare secrets. Key rotation increments `VAULT_KEY_VERSION` while retaining older versions for decryption.

Fail-closed behaviour:
- If the Vault is not configured, free-form requests are blocked before interpretation. No task context is written to plaintext D1.
- Action plans and provider receipts cannot be stored or completed without the Vault.
- There is no plaintext fallback for any user-derived interpretation context.

This configuration has not been applied to a Cloudflare environment and has not been tested against Cloudflare R2/D1 in this rebuild.
