# WhatsApp action approval Flow

The action approval Flow is separate from the PIN Flow. Configure a published WhatsApp Flow ID in `WHATSAPP_ACTION_APPROVAL_FLOW_ID`.

Required Flow behaviour:
- Receive the supplied `flow_token` unchanged.
- Show a clear confirmation screen with two required choices: `APPROVE` and `DECLINE`.
- Submit the selected value as `decision` in the Flow response JSON.
- Do not add free-text approval, generic YES, or default-approve behaviour.
- The Core binds the token to actor, WhatsApp identity, task, plan, action, target, payload hash, state version and expiry.
- Approval and consent rows are committed in one D1 batch only if the identity still has an authenticated session and the task/plan remain unchanged.
- A declined, expired, replayed, mismatched or stale Flow response cannot execute.

The provider adapter must return a human-readable `summary` during preparation. mrAI sends that summary before opening the Flow. No provider side effect occurs during preparation or Flow display.
