# Activity filters and guided token fallback

The shared customer experience now offers a dedicated natural-language filter in Activity on both `/banking/transactions` and `/app/transactions`. It defaults to the labelled sample statement. Customers can explicitly switch to their own approval cases. Search never prepares, approves, cancels or sends a payment.

## Read-only filter boundary

`shared/activity-filter.ts` is a pure deterministic parser. The input limit is 500 characters. It consumes the entire supported grammar and returns either explicit constraints or a clarification. The browser applies those constraints only to bootstrap sample rows or the existing authenticated `banking.cases` read. There is no new endpoint, database query language, model call or workflow mutation.

Supported examples include “Show debits over ₦10,000”, “Show debits over ₦10,000 at Shoprite”, “On 7 December 2026”, “amount between NGN 100 and NGN 200”, and “Show cases status confirmed”. Separate clauses use AND. The amount and date range grammar consumes its own internal AND. Names use `at`/`merchant` for samples and `to`/`beneficiary` for cases. Names are case-insensitive literal substrings; quote names containing reserved action/filter words or AND/OR.

NGN amounts use exact BigInt minor units. The amount is the positive principal magnitude, excluding fees. Above/below comparisons are strict; exact and ordered-between comparisons are inclusive. Foreign currencies, malformed grouping, negative amounts, excessive precision and k/m suffixes require clarification. Dates accept ISO calendar dates or a day with a full English month and explicit year. Date ranges are inclusive. Ambiguous and relative dates require clarification. Case dates use `createdAt` in Africa/Lagos rather than last update or the device timezone.

Sample statuses are only marked for review or unmarked. A review flag is not a fraud finding. Approval cases use their exact workflow statuses with bounded aliases; credits, merchant filters and sample review flags do not silently apply to cases. Contradictory constraints and mixed-action/OR instructions are rejected. Compatible amount/date constraints intersect, with the effective constraints displayed in the summary.

The UI distinguishes loading, read error, clarification, no match and loaded results. It shows the source, applied constraints, result count and Clear filter control. Case coverage is the customer's latest 50 cases by last update, not full account history. Cases remain separate from statement transactions.

The general assistant routes recognised transaction-search language to an Activity guidance card before payment keywords. Even a mixed search/send request does not produce a transfer draft. The customer opens Activity and explicitly enters a filter; no assistant query is silently applied.

## Five-step authorisation guidance

Review, choose credential, authorise, confirm and outcome are numbered. Hardware and enrolled mobile software-signing instructions identify the actual active challenge separately from a selected replacement. Reopened cases initialise selection from their current attempt rather than always choosing hardware.

Fallback remains explicit: select an eligible enrolled credential, request a replacement to supersede the old challenge, follow the new signing instructions, then separately confirm. A login authenticator remains disabled. A same-method replacement is offered only after challenge expiry. Case deadlines and visible failure/replacement budgets gate controls, with clear recovery guidance when exhausted. The server retains authority over account-wide budgets, CAS versions, challenge generation, accepted evidence and stable execution identity. This UI does not reset or override those controls.

The existing critical-mutation cancellation, monotonic cache update and authoritative invalidation remain intact. New step content replaces old controls immediately. Enter transitions use opacity/transform for 180 ms and honour reduced motion. Keyboard-triggered steps are instant. Completed commands focus the new step heading and announce the current step/active method; countdowns do not spam a live region. When expiry removes a focused control, focus moves to the expiry heading without extending the deadline. Decorative step numbers are hidden from the heading name.

## Verification and rollout

The combined branch has 261 passing tests across nine files. Filter tests cover amount/date boundaries, Lagos midnight, literal names, compatible/contradictory constraints, statuses, source incompatibility, whole-input rejection and immutable rows. Signing tests cover actual mobile selection, eligible defaults, OTP rejection, expiry, budgets and honest step states. Routing tests establish that mixed search/payment instructions, including newline and CRLF variants from independent review, stay read-only. Existing durable workflow/audit/transport tests remain intact.

`scripts/smoke-banking-ux.py` uses an existing active owner's private short-lived SDK session against localhost. It tests actual SQL-backed case reads and signing transitions. It verifies zero workflow commands during sample/case/assistant search, result counts, dates, review flags, no matches, errors and explicit read retry, both fallback directions, mobile reopening, three-switch exhaustion, double-click replacement, keyboard focus, reduced motion, 390 px overflow, focused-control expiry and lost-response/reload/reconciliation. The expiry regression fast-forwards only the browser clock; SQL times and authority stay unchanged. Never commit the session file. The original `scripts/smoke-banking.py` remains a baseline customer/operations smoke.

The platform dependency audit remains clean at every severity. TypeScript, production build and the byte-for-byte independent pinned ML contract are release checks. No dependency, SQL migration or ML repository/runtime change is introduced by this UX PR. Production stays disconnected; credential proofs and settlement remain explicitly labelled simulations.

Review order is the existing customer-experience organisation PR #14, the [security PR #15](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/15), then this UX branch. Security is mirrored as [personal PR #5](https://github.com/MistaRichMan/smartbankai/pull/5). The UX PR is stacked on `manus/platform-dependency-security` to isolate its delta. After each predecessor lands, retarget the successor to main and rerun checks. Infinity AI remains authoritative. Manus does not merge main or close Dependabot alerts. Default-branch alerts require merge and rescan.

UX delivery is [organisation PR #16](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/16), mirrored as [personal PR #6](https://github.com/MistaRichMan/smartbankai/pull/6). The tested combined source passed the full SQL-backed browser regression, including multiline search and focused-control expiry, before delivery.
