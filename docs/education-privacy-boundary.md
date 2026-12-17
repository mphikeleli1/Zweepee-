# WhatsApp inbound privacy boundary

Inbound messages may contain personal details, children's information, addresses, coordinates, or account data.

## Recovery payloads
- New normalized inbound recovery payloads are encrypted with AES-GCM before they are written to D1.
- The key is supplied only as the Cloudflare Worker secret `INBOUND_DATA_ENCRYPTION_KEY`.
- The key must contain at least 32 characters. It must never be committed to Git, written to logs, or pasted into source code.
- Scheduled recovery decrypts payloads only in memory. If an encrypted payload cannot be decrypted, recovery fails closed and does not replay it.
- Migration `0064_encrypt_whatsapp_inbound_payloads.sql` clears historical plaintext recovery payloads.

## Required production setup
**Do not deploy this change until the secret is configured in the Cloudflare Worker production environment.**

Generate a random secret locally (for example, with a password manager or a cryptographically secure generator), then add it in Cloudflare:
Workers & Pages → mr-everything → Settings → Variables and Secrets → Add → Secret → name it `INBOUND_DATA_ENCRYPTION_KEY`.

Use the same secret for every deployment and scheduled recovery run. Back it up in the organisation's approved secret manager. Rotating it requires a planned re-encryption migration; replacing it casually makes existing encrypted recovery payloads unreadable.

## AI diagnostic history
The seven-day AI interpretation log now retains only intent labels, confidence, language and generic status. It does not retain the raw message, extracted entities, candidate details, addresses, coordinates, or task summaries.

## Remaining work before education is enabled
- Add encrypted, education-specific conversation state; do not store child/guardian details in generic session, Core journey, approval, or AI diagnostic records.
- Bind profile ownership to the authenticated WhatsApp sender and test cross-owner and cross-child isolation.
- Connect the education handler only after the encrypted store, approval lifecycle and provider capability checks pass.
- Do not store identity-document binaries until an encrypted object-storage path, access controls and retention policy are implemented.
