# KrosAI outbound phone calling

## Current scope

mrAI can prepare an outbound call request in WhatsApp, show the destination and purpose, and require the account owner to type `YES`. Approval is single-use, expires after 10 minutes, and cannot be supplied by voice note. Only then does the Worker submit the call to KrosAI.

The current command format is:

`call 0821234567 about confirming my appointment`

mrAI asks for approval first. Reply `YES` to submit the call request or `NO` to cancel.

## Worker configuration

Configure these environment values on the deployed Cloudflare Worker:

- `KROS_API_KEY`: KrosAI API key with permission to create calls. Store as a secret.
- `KROSAI_FROM_NUMBER`: KrosAI-provisioned outbound caller ID in E.164 format, for example `+27110000000`.
- `KROSAI_AGENT_ID`: the configured KrosAI voice-agent ID.

Do not put the API key in source control or WhatsApp messages.

## Provider response semantics

A successful API response with a call ID means KrosAI accepted the request. It does not prove the recipient answered or that a conversation took place. mrAI reports only the provider's acceptance reference.

If the Worker is not configured, the call is not placed. The approval is consumed; the user must issue a new call request after configuration.

## Verification before enabling live calls

1. Configure and verify the KrosAI agent's identity, voice, language, and call instructions.
2. Confirm the outbound number is authorised for the intended destination.
3. Add the three Worker environment values.
4. Test with a consenting phone number and confirm the provider call record.
5. Confirm the agent does not invent facts, availability, prices, or commitments.

Each typed approval receives a unique action ID stored in D1 before KrosAI is contacted. The action can be claimed only once. A network timeout, provider 5xx, missing call reference, or failure to persist the provider reference is recorded as `UNCERTAIN`; the same approval cannot be replayed. These cases require provider-side reconciliation before a new call is requested. The D1 migration `0026_outbound_call_action_ledger.sql` must be applied before enabling this path. This ledger prevents mrAI from resubmitting the same approved action; it does not claim provider-level idempotency because KrosAI idempotency support has not been verified.
