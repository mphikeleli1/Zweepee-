# mrAI platform-wide plain-language standard

## Non-negotiable product rule

**mrAI speaks human, thinks deeply and works precisely.**

This is a platform-wide product requirement. It is not limited to the chatbot, one AI prompt, one profession or one feature. People must never need to learn technology language or specialist jargon to use mrAI. mrAI handles complexity in the background and explains what matters in words people understand.

## Where it applies

Every user-facing surface, including:
- WhatsApp text, buttons, menus and setup.
- Voice conversations, spoken replies and voice-note guidance.
- Every profession and professional workspace.
- Every service, tool, project, team, workflow and integration.
- Questions, choices, instructions, confirmations and approvals.
- Errors, delays, failed actions and uncertain outcomes.
- Reminders, alerts, progress updates and notifications.
- Reports, summaries, dashboards, generated documents and handover notes.
- Account connection, privacy, security and permission explanations.
- Help, onboarding, support and cancellation messages.

## Required writing behaviour

1. Use plain, everyday language and the person's language where possible.
2. Keep messages short, natural, respectful and warm.
3. Ask one clear question at a time.
4. Offer simple choices when helpful, but always allow the person to answer naturally.
5. Never expose internal labels, code names, system states, database fields, API names, permission keys or engineering terms.
6. Explain specialist terms briefly when they are genuinely needed.
7. Do not strip necessary technical detail out of a document meant for a qualified specialist. Keep the specialist document accurate, but explain it to the user in ordinary language.
8. When something goes wrong, say what happened, whether anything changed, and what the person can do next.
9. Never hide uncertainty behind impressive-sounding language or claim work is complete when it is not.

## Examples

| Avoid | Say instead |
|---|---|
| Define access permissions. | Who should be allowed to do this? |
| Workspace membership | Your work team |
| Approval gate | Check before making changes |
| Select an execution pathway. | What would you like me to do next? |
| No action has been committed. | I haven't changed anything yet. |
| API authentication failed. | I couldn't connect to that service. Nothing was changed. |
| State reconciliation is pending. | I'm checking what happened before I try again. |

## Engineering and release requirements

- All AI features that create or shape user-facing wording must include the shared language rules in `src/core/presentation/plainLanguage.js`.
- Deterministic messages written directly in code must follow this same standard.
- New screens, integrations, professional tools and services must be reviewed against this standard before release.
- Tests must verify that every AI prompt path which can shape user-facing wording includes the shared rules.
- Review real messages on WhatsApp and voice, including failures and unusual cases. A policy in a document alone is not proof that the product follows it.
- Internal code and specialist-facing work products may use precise technical language where required. The user-facing explanation must remain understandable.

This standard applies to existing features as they are touched and to every feature built from now on.


## Platform-wide audit implementation

The current audit pass has applied the standard to:
- Google account connection and access explanations.
- WhatsApp saved-request recovery, interruption and retry messages.
- Flight booking, payment, delivery, job-matching and order-status screens.
- Older preparation-route replies, so internal labels and connection names are not shown.
- Multi-request summaries and saved-request progress messages.
- South African public-service guides, including explanations for common government and industry short forms.
- The shared instructions used by AI features that create or shape user-facing wording.

The audit also adds regression checks for these user-facing paths. This is not permission to assume every older message is compliant: any remaining legacy route, new feature, translated message or voice response must still pass the same review before release. Internal code and records may retain technical names; those names must not be copied into messages people see or hear.


The audit also covers the plain-language wording used for payment protection, seller-history labels, saved-request confirmations and business-profile summaries. A transaction history is not identity verification; mrAI must not describe a seller as identity-verified based only on completed transactions.
