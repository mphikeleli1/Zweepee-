# Food preparation delay-extension audit

## Finding

The restaurant owner can call `reportPreparationDelay(ownerPhone, orderId, additionalMinutes)` for a paid, split-verified order while `prep_status` is `PREPARING`, `DELAYED`, or `OVERDUE`. Each accepted call sets both `prep_deadline_at` and `prep_revised_deadline_at` to the current time plus the requested 5–120 minutes.

The update does not check whether a delay was already granted, compare against a cumulative extension limit, or enforce a maximum preparation age. Because `DELAYED` and `OVERDUE` remain eligible, repeated owner requests can keep moving the active deadline forward. The scheduled 20/30/40/45-minute escalation stages use that mutable deadline, so repeated extensions can defer escalation and the unresolved state indefinitely.

## Existing safeguards

- Only the registered owner of an active restaurant can submit the delay.
- The order must be paid and its Paystack split verified.
- Only active preparation states are eligible.
- A courier booking ID must not already exist.
- Each individual extension is bounded to 5–120 minutes.
- A delay does not itself cancel an order, issue a refund, or dispatch a courier.

## Risk

The per-request limit is not a cumulative limit. A customer can be left waiting substantially longer than the advertised preparation target while the system continues to treat the order as within its revised SLA. This undermines the preparation escalation and customer-protection process.

## Recommended product decision

Define an explicit preparation-extension policy before changing runtime behavior. Recommended safe default for owner review:

1. Permit at most one owner-requested extension per order.
2. Cap that extension at 30 minutes (or another explicit product-approved maximum).
3. Preserve the original preparation deadline and record the extension separately for audit.
4. Never reset or suppress the escalation clock beyond the approved extension.
5. After the final deadline, enter the existing unresolved/support path; do not automatically cancel or refund.
6. Add tests for repeated extension attempts, maximum extension, owner authorization, and deadline/escalation boundaries.

No runtime code, customer refund rights, payment behavior, or courier behavior is changed by this audit note. The proposed limits are recommendations only and require product-owner approval.
