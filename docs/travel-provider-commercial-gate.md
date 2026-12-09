# Travel provider commercial gate — bootstrap phase

## Non-negotiable rule

mrAI must be able to launch and process its first genuine booking without material upfront capital or financial exposure.

A provider is not approved for production until all mandatory conditions below are confirmed in writing.

## Mandatory commercial conditions

1. No setup, onboarding, integration, licence, or mandatory training fees.
2. No compulsory monthly subscription or minimum monthly spend.
3. No minimum booking volume or look-to-book commitment that creates a fixed liability.
4. No deposit, prepaid wallet, prefunding, credit guarantee, or financial security funded by mrAI.
5. No requirement for mrAI to hold, receive, or temporarily custody passenger airfare.
6. No requirement for mrAI to hold its own IATA accreditation, where the provider can issue tickets under its own or its ticketing partner's arrangements.
7. Production costs must be variable and transaction-linked, preferably charged only on a successfully ticketed booking.
8. Free sandbox and API documentation must be available before any paid integration work.
9. Failed, duplicate, timed-out, or unconfirmed transactions must not create duplicate charges or bookings.
10. Provider must supply verifiable booking references, ticket documents, status retrieval, and support escalation.

A provider that fails any mandatory condition is not approved for mrAI's bootstrap launch. Do not waive a condition merely because a provider has broad airline coverage.

## Customer payment rule

Preferred flow: passenger pays the airline, provider, or its approved payment processor directly. mrAI must not receive or hold airfare.

If a provider proposes a Merchant of Record or payment-facilitator arrangement, obtain written confirmation of:
- who is the legal merchant and receives the passenger's funds;
- who handles payment disputes, chargebacks, refunds, and statutory obligations;
- whether mrAI ever receives or controls the funds;
- whether mrAI needs a deposit, reserve, guarantee, or prefunded balance;
- when and how any commission is paid to mrAI.

No payment flow is approved based on marketing language alone.

## Aeronology — current assessment

Aeronology remains the preferred first provider to investigate because of its South African presence, multi-source GDS/NDC/LCC platform, ticketing capability, and historical public statements describing a pay-as-you-use/no-setup-cost model for its advisor platform.

However, those historical statements do not prove that the current South African offer includes direct API access for a WhatsApp technology platform on the same terms.

The following are **unconfirmed** and must not be represented as available:
- direct production API access for mrAI;
- free sandbox and API documentation for this use case;
- zero setup/integration fees and zero monthly minimums under the current South African agreement;
- no deposit, wallet, credit guarantee, or minimum volume;
- ticketing under Aeronology's own/partner accreditation without mrAI's own IATA accreditation;
- passenger-direct payment without mrAI custody;
- commission or revenue-share terms;
- automated check-in API or integrated check-in partner.

## Written questions for Aeronology

1. Can mrAI contract as a WhatsApp technology platform/API partner, rather than as a conventional travel agency or individual advisor?
2. Is direct API access available, and can you provide API documentation and a free sandbox before any commercial commitment?
3. Are there any setup, onboarding, integration, licence, training, monthly, minimum-spend, minimum-volume, or look-to-book fees?
4. Is any deposit, prepaid wallet, prefunding, credit facility, bank guarantee, or other financial security required from mrAI?
5. Can bookings be ticketed under Aeronology's or its ticketing partner's accreditation without mrAI holding its own IATA accreditation?
6. Can the passenger pay Aeronology, the airline, or an approved payment processor directly, with no airfare passing through mrAI?
7. Who is merchant of record, who carries payment and chargeback obligations, and what liabilities remain with mrAI?
8. What transaction fees apply, and are they payable only after successful ticket issuance? Are commissions/rebates available to mrAI?
9. Which South African and regional airlines are actually searchable, bookable, and ticketable through the proposed API, including Airlink?
10. Can the API retrieve PNR/order references, e-ticket numbers/documents, booking status, and flight status?
11. Does Aeronology offer automated airline check-in, boarding-pass retrieval/delivery, or a preferred API partner? If not, can an external check-in provider be integrated?
12. Can the agreement and API access be terminated without penalties, minimum-term liability, or outstanding financial commitments beyond completed transactions?

## Approval rule

Do not implement live provider calls, enable booking, or describe Aeronology as integrated until:
- written answers satisfy every mandatory commercial condition;
- the API contract and sandbox are received;
- real sandbox search, repricing, booking, ticketing, retrieval, and failure/idempotency tests pass;
- payment flow and responsibility are documented;
- production credentials and commercial permission are granted.

Until then, the existing Aeronology adapter must remain fail-closed. No mock inventory, credentials, booking confirmations, or assumed prices.
