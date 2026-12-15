# Production deployment safeguards

The production workflow is deliberately fail-closed.

## One-time GitHub setup

1. Open **Settings → Environments → production**.
2. Add at least one **Required reviewer** and save the environment.
3. Open **Settings → Secrets and variables → Actions → New repository secret**.
4. Add `D1_BACKUP_ENCRYPTION_KEY`. Generate a 32-byte key encoded as base64, for example with `openssl rand -base64 32`. Keep the value in a password manager; do not commit it or paste it into chat.
5. Confirm the existing `CLOUDFLARE_API_TOKEN` and Google connector secrets are present.

The production jobs check that the `production` environment has a required-reviewers protection rule before they use the Cloudflare token. They stop before migrations or secret changes if that protection is missing.

To restore a stored backup, download the encrypted artifact and decrypt it locally (never in CI): `D1_BACKUP_ENCRYPTION_KEY='<saved base64 key>' node scripts/decrypt-d1-backup.mjs mrai-d1-backup.sql.enc restored.sql`. The output file is created with owner-only permissions and will not overwrite an existing file.

## Normal deployment

A push to `main` runs tests and a Worker dry-run first. The production job then waits for environment approval, exports the remote D1 database, encrypts the export with AES-256-GCM, stores the encrypted artifact, applies migrations, and deploys the Worker. A failed export, encryption, or artifact upload stops the job before migrations.

## Secret rotation

Manual dispatch of **Deploy mrAI to Cloudflare** does not rotate encryption keys by default. Existing live `GOOGLE_TOKEN_ENCRYPTION_KEY` and `EXECUTION_DATA_ENCRYPTION_KEY` secrets are preserved. Select `rotate_keys=true` only after an explicit rotation and re-encryption plan is ready: replacing either key without re-encrypting the data protected by it can make existing Google tokens or execution records unreadable. Both replacement GitHub secrets must be ready.
