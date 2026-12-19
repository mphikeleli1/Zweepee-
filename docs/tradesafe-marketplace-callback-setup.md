# TradeSafe marketplace callback setup

mrAI reconciles every callback against a fresh TradeSafe transaction query. The callback body is only a notification; it is not treated as proof that funds cleared or were released.

## Configure the callback URL

Set the TradeSafe API Callback URL to:

`https://<your-mrai-worker-host>/api/v1/marketplace/tradesafe/callback/<your-webhook-secret>`

Use a long random secret of at least 32 characters. Set the same value as the Cloudflare Worker secret binding:

`TRADESAFE_WEBHOOK_SECRET`

Do not commit the secret to this repository, put it in a query string, or share it in support tickets. The callback endpoint accepts the documented inline path secret and an optional `x-tradesafe-webhook-secret` header. Query-string secrets are deliberately rejected.

TradeSafe documents the inline path and query-string options in its callback security guide. mrAI uses the path option to avoid query-string leakage.

## What mrAI does with a callback

1. Checks the callback secret.
2. Fetches the transaction directly from TradeSafe, including its transaction state, allocations and deposit processing flags.
3. Uses TradeSafe's fetched state—not the callback's claimed state—to update the local transaction.
4. Books the already-approved courier delivery only after TradeSafe confirms `FUNDS_RECEIVED`.
5. Does not call TradeSafe's timed `allocationInTransit` or `allocationCompleteDelivery` operations. The buyer's explicit acceptance or dispute is handled separately.

A callback that cannot be reconciled returns a retryable HTTP error. Do not treat a browser payment-success redirect or a buyer's screenshot as proof of cleared escrow funds.

## Important deployment check

The Worker must have `TRADESAFE_WEBHOOK_SECRET`, `TRADESAFE_CLIENT_ID`, `TRADESAFE_CLIENT_SECRET`, `TRADESAFE_ENV`, `DB`, and `EXECUTION_DATA_ENCRYPTION_KEY` configured. Configure the matching callback URL in the TradeSafe application settings for the relevant environment. Confirm the callback URL and secret with TradeSafe before enabling live marketplace payments.
