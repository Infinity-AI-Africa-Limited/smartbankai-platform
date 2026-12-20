# SmartBank AI: the banking experience to build

SmartBank AI should let a customer describe a goal, inspect a clear task card and make the final decision. The approved dark analytics back office should remain an analytics workspace. The customer and operations portals serve different jobs; they should share trustworthy data and controls, not the same screen layout.

Prepared for Richard by Manus AI · 20 December 2026.

## What the LinkedIn reference actually shows

The reference keeps balances, familiar shortcuts, saved recipients and recent transactions visible. A command such as “Send 500 to Ahmed for the rent” becomes a transfer card. The card exposes the recipient, source account, arrival information, fee and note. An explicit “Hold to send” control precedes its Sent state. The relevant pattern is goal → structured proposal → deliberate confirmation, rather than an empty chatbot replacing banking. Timestamped frames were inspected at 1, 6, 11, 16, 21 and 26 seconds. [1]

SmartBank AI should adopt that clarity without copying an animation's settlement promise. A customer must choose the correct Ada when saved names are ambiguous. The server must supply the trusted review. Bank confirmation—not assistant text, elapsed time or an animation—determines the result.

## Global practice, adapted to Nigeria

Bank of America's Erica sits inside an existing banking app, provides account and transaction help, and offers access to specialists. Its first-party FAQ describes bounded NLP and predefined responses rather than a generative model. This supports a hybrid experience: conversational preparation alongside predictable banking navigation. [2]

Kuda's Nigerian transfer instructions retain explicit beneficiary account/bank entry, amount, narration and transaction authentication. SmartBank AI should keep an equally recognizable conventional route. Saved-recipient selection is a useful shortcut, but it must not be presented as live account-name enquiry or new-beneficiary verification. [3]

The CBN's 2019 Consumer Protection Regulations require clear information and electronic-payment fee disclosure before completion, including an accept/decline choice. They also address complaint channels, acknowledgement references and escalation. The interface should expose the amount, fees, total and recipient before authorisation, with help consistently available. Bank compliance must confirm current applicability, bank-specific charges, contacts and complaint timelines before launch. The product must not invent these values. [4]

WCAG 2.2 AA is the accessibility engineering target. Its financial error-prevention requirement supports review, correction and confirmation. Visible keyboard focus, consistent help, accessible authentication and sufficient control targets matter across all channels. A 44 CSS-pixel touch target is the product target; WCAG AA's minimum target criterion is 24 CSS pixels, subject to its exceptions. A full conformance audit remains a release gate. [5]

## Customer mobile web and retail web

The home screen retains SmartBank AI's navy/mint visual direction. Mobile gives sample balances and privacy controls a compact, early position. The request composer accepts text or optional disclosed browser speech. Suggestions fill an editable draft instead of submitting it unexpectedly. Visible Send money, Find a transaction, Bills & payments and Get help shortcuts retain direct routes. Unconnected capabilities are labelled before the customer invests effort.

A response appears immediately after the request area, ahead of spending exploration. Transfer candidates show full saved names, banks and masked account endings. The customer prepares a review; no assistant response authorises a payment. Pending preparation and assistant work must not replace one another. Earlier conversation context is bounded, text-only and held in screen memory, with an explicit clear action. It is not a durable chat service or payment history.

Spending remains available, including the approved exact debit chart, interactive category details and CSV/PDF exports. Advanced filters move behind a native disclosure to reduce mobile density. Connection warnings stay visible; the longer technical explanation is optional. Offline drafts remain editable, but no financial command is queued for reconnect.

Hardware and eligible enrolled software-token journeys remain supported through the existing review flow. Deadlines, method-switch budgets, server versions, idempotency and unknown-outcome reconciliation are unchanged. A lost response must direct the customer to the existing case, never a new send attempt.

## The back office Richard approved

Keep the dark sidebar, metric cards, transaction charts, revenue chart and agent grid. Do not replace them with a technical capability inventory. Improve their meaning: distinguish fetched records, generated samples and unavailable health; preserve genuine zeroes; avoid invented trends and unconditional operational claims.

Each independently fetched section needs loading, empty, failed-read and retained-data states. Refresh must call the real read procedures. Mobile navigation should use a focus-trapped drawer with Escape, an explicit close control and focus restoration. Desktop collapse remains separate. Active routes, icon labels, skip links and narrow-screen wrapping improve usability without changing the composition.

## Production integration and release boundary

One existing React/tRPC backend continues to support `/banking/*`, `/app/*`, platform administration and tenant operations. `/app/*` is mobile web, not a newly built native iOS/Android application. This increment does not activate the ML repository, core banking, real signing or payment adapters. Production remains disconnected by policy.

The original laptop hardening branch `fix/ml-contract-aml-alignment` is preserved at `a343abe`. It diverges from the approved UX checkpoint. Its tenant-isolation, AML contract, minimized-audit and migration work must be reconciled in a separate reviewed integration track; replacing its files wholesale would also discard newer customer functionality. Keep the current pinned ML baseline unchanged in this UX work.

Bank launch still requires bank-owned identity and mandate directories, current balances and recipient-name enquiry, fee/limit policy, enrolled transaction-signature verification, authoritative payment status and reconciliation, support routing, witnessed audit delivery, private infrastructure, supported-device/accessibility testing and bank UAT. Connecting a model is not a substitute for these controls.

The final reviewed candidate passed application TypeScript, 964 tests and production builds. Actual browser checks passed at desktop, 390-pixel and 320-pixel widths, including draft-first requests, pending/late-response guards, offline no-replay behavior, balance privacy, mobile navigation focus and failed-sign-out screen closure. The accompanying engineering handoff separates these synthetic-transport UI checks from SQL and bank-integration tests that still must run. Work is reviewed through separate customer, back-office and isolated build-chain security PRs; neither main branch is merged by Manus.

## References

[1]: https://www.linkedin.com/posts/umararshad056_this-is-how-i-see-the-future-of-bank-and-activity-7508124556730068993-nq1O "Umar Arshad banking interaction reference"
[2]: https://promotions.bankofamerica.com/digitalbanking/mobilebanking/erica "Bank of America Erica first-party product and FAQ"
[3]: https://help.kuda.com/en/articles/8954179-send-money-to-a-nigerian-account "Kuda Nigerian bank transfer instructions"
[4]: https://www.cbn.gov.ng/Out/2019/CCD/CBN%20Consumer%20Protection%20Regulations.pdf "CBN Consumer Protection Regulations 2019"
[5]: https://www.w3.org/TR/WCAG22/ "W3C Web Content Accessibility Guidelines 2.2"
