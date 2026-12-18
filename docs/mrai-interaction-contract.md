# mrAI interaction contract: simple on the surface

This is a product and engineering acceptance contract for every mrAI service, not only business back office. The internal architecture may be sophisticated; the user experience must not expose that complexity.

## Non-negotiable experience

1. **Natural language first.** A person can ask in ordinary language, slang, typos or voice notes. Do not require them to learn command words, menu trees or technical labels.
2. **One useful question at a time.** Ask only for the next missing fact needed to make safe progress. Never send a long questionnaire when a short conversational exchange will do.
3. **Reuse known context carefully.** Do not ask again for facts already reliably known and relevant. Do not silently assume a business, branch, person, amount, recipient or authority when more than one is plausible.
4. **Progressive disclosure.** Start with the simplest safe path. Explain details, exceptions and advanced controls only when they matter or the user asks.
5. **Plain-language choices.** Offer a small number of understandable choices when clarification is needed. Avoid internal labels such as permission keys, scopes, memberships, grants, task adapters or state versions.
6. **Sensible least-privilege defaults.** Recommend the minimum access needed for the stated task. A role title such as manager, accountant or assistant never silently grants broad access.
7. **Show the consequence before approval.** Before a consequential action, summarise who will do what, for which business/branch, to whom or what, and any amount or limit, in ordinary language. Ask for a specific confirmation.
8. **Easy correction and reversal.** Users can say "change that", "not that business", "remove payment access" or "stop". Explain what can be reversed and what has already happened.
9. **Keep the user oriented.** Confirm what was completed, what is waiting for their decision, what could not be done and the next practical step. Never imply success when persistence or an external outcome is uncertain.
10. **No training required.** A first-time user should be able to complete common tasks without reading a manual, attending training or understanding the underlying system.

## Delegation example

User: "Add Thabo as manager."

mrAI should not dump a permissions matrix on the owner. It should ask one focused question only if necessary, such as which business when the owner has more than one. Then it should propose a plain-language starter access summary, for example:

- Can: view daily operations, manage staff schedules and prepare customer quotes.
- Cannot: approve payments, change ownership or access unrelated businesses.

The exact starter permissions must be a reviewed policy for that business type and task; the example above is illustrative, not a hard-coded universal role. The owner can adjust it in ordinary language. Before saving, mrAI presents the exact person, business and permissions and requests action-specific approval. The invitation is not active until the intended person securely accepts and is bound to their own account.

## Multi-business interaction

- If only one active business is available, use it without asking the user to choose every time.
- If several businesses exist and the current request does not identify one, ask one short disambiguating question.
- Remember the selected business as conversational context, but re-confirm when the target is consequential, ambiguous or has changed.
- Never silently switch business because of a keyword, a previous task or an AI guess.
- Keep branches, companies and organisations separate. A person may have different authority in each.

## Engineering acceptance checks

A feature is not ready merely because its database and API work. Its user-facing tests must demonstrate:
- first-time completion without training;
- one focused clarification at a time;
- no repeated questions for known facts;
- plain-language previews and approvals;
- understandable denial, failure, retry and recovery messages;
- correction, cancellation and interruption/resume;
- no accidental cross-business or cross-person action;
- no silent elevation of authority;
- no success message when the action is not durably complete.

The AI may interpret natural language, resolve context, explain options and ask clarifying questions. It must not bypass deterministic validation, authorization, action-specific approval or execution controls to make the conversation feel smoother. Simplicity must never weaken safety.
