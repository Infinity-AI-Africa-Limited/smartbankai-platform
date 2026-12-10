# Customer offline states, keyword navigation and dashboard spending

SmartBank AI now distinguishes browser connectivity from disconnected live bank and ML integrations. The customer web and mobile-web routes use the same implementation. Sample accounts, explanations and spending remain labelled demonstrations; disconnected mode never substitutes zero balances or a fabricated live chart.

## Review scope

Branch: `manus/customer-offline-search-donut`, stacked on `manus/spending-refinements-pdf` at `d2f2720df13c6bff11fb95e272ff95bbf5e70f73`. The Infinity AI organisation platform repository is authoritative; the MistaRichMan platform repository is its mirror. Neither main is merged. The ML repository/runtime and deferred private-staging activation checklist remain unchanged.

## Shared read-only view

`useActivityViewState` keeps source, applied natural-language constraints, date/category refinements, keyword and sort in the mounted customer session. No search or transaction snapshot is persisted to browser storage. Navigating between home and Activity within the same web/mobile route family preserves the view. Reloading or leaving the route family resets it.

Quick keyword search is a bounded, case-insensitive NFC literal substring. Sample search covers merchant/description and category; case search covers beneficiary and the existing customer-visible status label. It cannot interpret instructions, actions or regex syntax. It intersects the applied natural-language search and inclusive date/exact category refinements with AND. Unapplied natural-language drafts do not affect results.

Original, newest/oldest date and highest/lowest amount orders are available. Amount order compares exact nonnegative BigInt NGN principal, includes credit magnitudes, and excludes fees. Equal keys preserve source order. Sample date order uses validated civil statement dates; case date order uses creation instants, not last update or execution time. Case search still covers only the authenticated user's latest 50 cases by last update.

The visible list, counts, spending bar chart, local CSV and local PDF use the selected ordered rows. PDF constraints include the keyword and sort; a change to either invalidates an in-flight lazy PDF snapshot. Export bounds, Unicode handling, formula neutralisation and Blob cleanup remain intact.

## Dashboard donut

The main dashboard adds quick keyword/sort controls, an exact category selector, reset and a link to the advanced Activity filters. Its donut receives the same filtered sample rows as recent activity. The donut includes every matching sample debit; recent activity shows at most three matching entries. A dashboard answer does not hide the donut.

`SpendingDonut` reuses the exact debit-category summary. BigInt cumulative ratios map to bounded SVG coordinates on a complete ring; money never passes through floating-point arithmetic. One positive category fills the ring. Zero spending, credit-only and no-match views have explicit empty copy. Approval cases cannot appear as bank spending. The semantic legend table supplies category, exact NGN principal and percentage independently of colour; the decorative SVG is hidden from assistive technology. There is no chart animation.

## Availability and offline transport

The status region separates live bank and ML configuration from the browser's online signal. Being online does not imply a connected bank. Read failures use fixed customer-safe copy rather than raw backend messages; session/access errors remain distinct. Manual refresh checks read-only status, never reconnects a bank or resends a payment.

Loaded samples remain locally browsable offline, including keyword, sorting and category refinements. An unread paused case query is unavailable, not an empty history. Loaded cases and reviews are labelled last-loaded/unverified while offline. Assistant and transfer drafts can stay on screen, but submission controls are disabled. Signing deadlines continue to run.

Banking command mutations and authentication logout explicitly use `networkMode: "always"` and `retry: false`. A transport failure therefore cannot leave a command paused for automatic submission on reconnect. No signing policy, server state machine, cache-version guard, execution identity, idempotency key, deadline or failure/switch budget is changed.

Offline sign-out closes the workspace on the current screen immediately. It explains that the browser session still requires an online, explicit **Finish signing out** action. This session-only UI flag does not revoke an HttpOnly cookie offline and does not claim to sign out other tabs or devices. Reconnecting never completes logout automatically. An online logout failure keeps customer content hidden until an explicit retry.

## Verification and handoff

Measured checks passed: frozen-lock installation; TypeScript; 766 Vitest tests across 17 files; registry audit with no known vulnerabilities; byte-for-byte ML compatibility against independent revision `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c`; production build; and all five actual browser suites. Independent source review found three offline defects, which were fixed and exercised in the final browser run. Final re-review found no material defect.

The new `scripts/smoke-banking-offline-search-donut.py` drives actual authenticated SQL reads and local exports. It covers shared home/Activity filters, NLP/date/category/keyword intersections, stable amount/date orders, full/single/empty/credit-only donut views, mobile overflow, CSV/PDF row/constraint agreement, disconnected bootstrap and private transport-error fixtures, manual read-only refresh, offline drafts, unread paused case history, explicit sign-out, cold authentication failure and offline signing controls. No unexpected banking command occurs during offline/reconnect checks. One explicitly created simulator review is used to check the disabled signing control.

All four retained suites passed again on the final implementation: `smoke-banking-activity-export.py`, `smoke-banking-spending-refinements.py`, `smoke-banking-ux.py` and `smoke-banking.py`. Their exact CSV/PDF/chart checks, stale lazy-report cancellation, tooltips, software/hardware fallback, lost-response reconciliation, deadlines, reduced motion and operations reads remain intact. Export checks add no backend reads or workflow mutations; application page errors and mobile overflow checks are clear. The private ten-minute existing-owner SDK session and its generator were removed after verification.

The localhost sign-out test sends the HTTPS-ingress signal so the existing SameSite=None cookie deletion policy is exercised correctly. No cookie or authentication-server policy is changed; only logout's non-queued client transport is made explicit.

This is customer-experience work in a disconnected development platform. No live bank, HSM or ML integration, account provisioning, SQL migration or new backend endpoint is introduced.

## Review delivery

[Authoritative organisation PR #20](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/20) and [personal mirror PR #10](https://github.com/MistaRichMan/smartbankai/pull/10) are stacked on the prior spending-refinements branch. Review order extends through organisation #14 → #15 → #16 → #17 → #18 → #19 → #20. Claude reviews/hardens; designated approvers merge. The final managed checkpoint is mirrored to both branches, then required verification/build checks are verified on its exact head before user delivery. Main remains unchanged.
