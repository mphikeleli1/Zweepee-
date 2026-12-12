# Verified replacement-delivery payment can become stranded when quote expires before booking

## Finding

A recovery payment can be correctly verified while its approved courier quote is still valid, but the booking worker may not claim the booking before that quote expires.

The payment settlement path in `markFoodDeliveryRecoveryPaymentVerified()` sets the offer to `PAYMENT_VERIFIED` only when both the provider's paid timestamp and the current processing time are before `quote_expires_at`. In that case the payment is durably marked VERIFIED and the offer becomes PAYMENT_VERIFIED.

The scheduled booking candidate query in `listFoodDeliveryRecoveryBookings()` requires all of the following:
- offer state PAYMENT_VERIFIED and payment state VERIFIED;
- `quote_expires_at > now`;
- original order paid and split VERIFIED;
- restaurant preparation READY;
- no courier booking ID and parent courier state REJECTED.

The atomic `claimFoodDeliveryRecoveryBooking()` repeats the `quote_expires_at > now` condition. This is correct for preventing an expired quote from being submitted to Picup.

However, when the quote expires after payment verification but before the next successful scheduled booking claim, the offer no longer appears in the booking candidate query and cannot pass the claim. The expiry worker `expireFoodDeliveryRecoveryOffers()` only expires offers in PENDING_APPROVAL; it does not transition PAYMENT_VERIFIED offers. The payment remains VERIFIED and the offer remains PAYMENT_VERIFIED, while the parent order remains courier REJECTED. No booking is attempted, and this path does not queue the recovery-payment failure notices.

## Customer/business impact

The customer can be charged the separate replacement-delivery fee and have that payment verified, yet receive no courier booking and no timely failure notice because the quote expired during the scheduling gap. The payment/offer can remain stranded in PAYMENT_VERIFIED indefinitely. This is distinct from the already documented case where the payment webhook itself is processed after quote expiry and marks the offer UNCERTAIN.

## Recommended correction

Add an explicit, atomic post-payment expiry transition for `PAYMENT_VERIFIED` offers whose quote has expired and which have no booking claim or booking ID. It must:
- preserve the verified payment evidence;
- mark the offer/order as a distinct expired-after-payment reconciliation state;
- queue customer and restaurant notices explaining that payment was verified but the quote expired before booking, with no courier dispatched and no further charge;
- surface the payment in the authenticated operations reconciliation queue;
- provide an evidence-backed resolution path (new customer-approved quote or controlled refund under an explicitly approved policy).

Never book against the expired quote, silently reset the offer to unpaid, or automatically create another charge/refund. Retain the atomic booking claim and ensure the expiry transition cannot race with a booking already claimed as BOOKING_PROCESSING.

## Evidence reviewed

- `src/commerce/restaurantMenus.js`: `markFoodDeliveryRecoveryPaymentVerified()` chooses PAYMENT_VERIFIED only if paidAt and current time precede quote expiry.
- `listFoodDeliveryRecoveryBookings()` and `claimFoodDeliveryRecoveryBooking()` both require the quote to remain unexpired.
- `expireFoodDeliveryRecoveryOffers()` only selects PENDING_APPROVAL offers.
- `src/worker.js`: scheduled recovery booking loop processes only `listFoodDeliveryRecoveryBookings()` results.

## Scope

Documentation-only audit finding. No runtime code, payment, refund, courier, customer messaging, or dispatch behavior changed. Draft for review; not merged or deployed.
