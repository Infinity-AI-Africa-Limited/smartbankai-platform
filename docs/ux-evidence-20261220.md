# SmartBank AI UX source evidence — 20 December 2026

## User direction
Retain version 0d65ac00's mobile/retail and dark analytical back-office visual direction. Improve rather than replace it with the later inventory-style portal. Target production-quality UX and explicit integration seams. Preserve human authority and the existing ML baseline.

## LinkedIn reference
Original URL: https://lnkd.in/p/dfYz5zw3
Resolved post: https://www.linkedin.com/posts/umararshad056_this-is-how-i-see-the-future-of-bank-and-activity-7508124556730068993-nq1O
Author: Umar Arshad. The post advocates voice/command interaction instead of repetitive bank/wallet forms. Public video is 30 seconds. Browser page and public text accessed; close visual review in progress. The end frame reads: “Write what happens next. The next banking app will not have forms.” Comments discuss mistyped recipients, the need for a clear confirmation moment, and visible options. These are design inspiration and user opinions, not evidence that every customer prefers chat or a regulatory standard.

## Accessibility
Normative source: https://www.w3.org/TR/WCAG22/
Use WCAG 2.2 AA as the engineering target, not a conformance certification. Financial data error prevention (3.3.4) supports a review/correct/confirm stage. Consistent help (3.2.6), accessible authentication (3.3.8), focus not obscured (2.4.11), and target size minimum (2.5.8) affect all journeys. AA minimum target size is 24 CSS px subject to exceptions; choose >=44px touch controls as a product design target (44px enhanced criterion is AAA). Keep keyboard access, focus indicators, readable contrast, reduced motion and non-color-only statuses. Native app guidance: https://www.w3.org/TR/wcag2mobile-22/ (not yet fetched; do not cite as reviewed).

## Nigerian banking disclosures and complaints
Source: https://www.cbn.gov.ng/Out/2019/CCD/CBN%20Consumer%20Protection%20Regulations.pdf
Fetched the official PDF. Sections 4.1.1–4.1.9 require clear legible simple English, durable documentation, accurate information, explained terms and disclosed fees. Section 5.1.6 requires applicable electronic payment fees and the option to accept or decline before consummation; notice of possible third-party charges. Section 5.1.7 says not to impose a channel. Sections 6.1–6.3 require accessible complaint channels, acknowledgments with unique references, resolution information and escalation. No invented provider contacts, bank licence claims or turnaround guarantees should be added. Regulatory applicability/current amendments must be confirmed by bank compliance before deployment; this build is not a legal compliance opinion.

## Established global conversational banking
Source: https://promotions.bankofamerica.com/digitalbanking/mobilebanking/erica
Fetched first-party Erica page. Assistant is embedded in the existing mobile app, supports account information, transaction search, category spending and recurring charges, and connects to financial specialists. Standard mobile confirmations and transaction history remain available. FAQ explicitly states Erica uses bounded NLP/predefined answers, not generative AI/LLMs. User has to be authenticated. Design implication: an assistant complements predictable banking navigation and human support; an unbounded LLM is not a prerequisite for good conversational UX. Do not copy US-specific Zelle mechanics or claim comparable deployment scale.

## Nigerian transfer journey
Source: https://help.kuda.com/en/articles/8954179-send-money-to-a-nigerian-account
Fetched first-party help, dated 5 August 2026. Journey: Send → To Bank → beneficiary account → bank → amount → narration → confirmation with transaction PIN/fingerprint/Face ID → Done. Design implication: retain a deterministic conventional transfer route alongside natural-language preparation; clearly expose recipient/bank/amount and final authentication. Do not copy provider-specific transfer allowances or promise unsupported biometric signing.

## Implementation rules from evidence
Conversation-first, never conversation-only. Typed requests produce structured, editable proposals and never send money. Use progressive disclosure and single-purpose cards. Always present recipient identity, source, amount, fee/total and status before approval. A timeout is unknown until the existing status lookup resolves it. Show sample/unavailable/stale data accurately without replacing useful dashboard layouts with technical inventories. Localize NGN formatting, Nigerian bank/account conventions and plain English; support future language packs without claiming unvalidated language support. Voice must be opt-in, reviewable and stop on navigation; retain text alternatives. No fake charts, zero-as-unknown, manufactured approvals or automatic offline replay.

## Timestamped reference review completed
The public video was downloaded through the browser and inspected through Video Editor at 1, 6, 11, 16, 21 and 26 seconds. At 1s it contrasts a conventional beneficiary-selection form. At 6s the dark mobile home retains balance, shortcuts, payees and recent activity around a command field. At 11s a typed transfer request begins to resolve. At 16s the UI shows a structured beneficiary/source/arrival/fee/note card and “Hold to send”; full recipient, bank/source and fee context are visible before confirmation. At 21s a Sent state appears. At 26s the closing title appears. This is a concept animation, not proof of payment rails, identity verification or production controls. Adopt the intent-to-card interaction and persistent conventional navigation. Do not copy its instant-sent promise or use a hold gesture as a substitute for the existing independent review/authorisation/execution gates.
