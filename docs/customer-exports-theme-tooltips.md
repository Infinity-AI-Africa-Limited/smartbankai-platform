# Customer export discovery, donut details and display theme

SmartBank AI's customer web and mobile-web experience now makes existing filtered-history CSV/PDF downloads easier to find. The dashboard donut exposes exact amounts and readable category shares. A header switch changes the actual customer interface between light and dark palettes.

## Scope and review base

Branch `manus/customer-exports-theme-tooltips` is stacked on `manus/customer-offline-search-donut` at `407d880a867699e8183a474fde7dd4882fabe609`. The Infinity AI organisation platform repository is authoritative; the personal platform repository is a mirror. Main is not merged. The ML repository/runtime, deferred private-staging activation and bank-integration boundary remain unchanged.

## Existing exports, easier to find

**Export transactions** opens a native, keyboard-accessible format chooser in both Activity and the dashboard's recent-activity header. It reuses the existing allowlisted local CSV and lazy sample-PDF handlers rather than adding a second export implementation. The original Activity Download CSV and Download PDF report controls remain available.

Every dashboard download includes all matching entries in the applied order, not only the three visible recent rows. The chooser states that coverage and the sample/simulator source. Filters, charts, counts and exports retain the same snapshot. Empty, invalid, clarification and unavailable-history states cannot download. Unread case history never becomes a claimed zero-result history.

PDF remains a sample spending report, not a signed bank statement or real bank receipt. Simulated approval cases remain CSV-only, with proposed principal rather than money spent. Existing formula neutralisation, exact NGN values, PDF row/constraint bounds, private-data allowlists, duplicate/stale-import/unmount guards and Blob cleanup are unchanged. Exporting performs no bank/ML call, backend read or workflow command.

## Exact donut details

The decorative SVG stays hidden from assistive technology. Native category buttons and the semantic amount/share table remain keyboard-readable without colour recognition. Hovering a ring segment or category exposes one HTML tooltip with the category, exact NGN debit principal and its share of filtered sample debit spending. Shares retain the existing integer basis-point calculation: rounded down to two decimal places, so displayed shares can total less than 100%.

Hover hit testing uses the ring's screen-space angle and painted radius. It does not depend on overlapping dashed full-circle pointer targets. Keyboard focus, Enter and touch provide equivalent access; SVG touch taps also work. Escape dismisses without moving focus, outside taps dismiss, and pointer persistence permits movement from the chart to the tooltip. No chart animation is added.

An allowlisted ordered-row/constraint key clears stale details immediately when filters, sort or result content change. Equivalent props and theme-only changes retain the interaction snapshot. Tooltip growth cannot move the ring beneath a stationary pointer. Credit-only, no-match, zero and single-category states keep their honest spending semantics.

## Customer-scoped light and dark mode

The accessible header **Dark mode** switch has an accurate checked state, native keyboard/touch behaviour and a 44-pixel minimum target. The established dark appearance is the default. An explicit light/dark preference is stored only under `smartbank-customer-theme-v1`; invalid values fall back to dark, and blocked access or writes still permit memory-only switching.

The customer shell uses scoped palette variables and native `color-scheme`, not a global `.dark` change. The admin and tenant portal defaults stay unchanged. A lifecycle-managed body attribute applies the customer palette to the portalled voice dialog and is removed/restored when leaving the customer route. Theme changes do not store searches, export snapshots, account data or signing credentials. They do not change filters, case state, deadlines, failure/switch budgets, expected versions, signing method or authority.

## Verification

Frozen-lock installation, TypeScript, 862 Vitest tests across 19 files, a registry audit with no known vulnerabilities, independent pinned ML compatibility at `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c`, production build and diff whitespace checks passed. All six actual SQL-backed browser suites passed. After the final offline-warning colour correction, the new feature and retained offline suites passed again, and the production build passed again. The new localhost-only `scripts/smoke-banking-exports-theme-tooltips.py` covers actual CSV/PDF downloads, all-matching dashboard coverage, shared filters, segment hover/keyboard/touch, Escape and snapshot reset, theme persistence/blocked storage, representative contrast, tenant scope and mobile layout. The five retained SQL-backed suites remain required.

No live bank, ML or HSM connection, SQL migration, new endpoint or production-readiness claim is included.

Independent integrated review identified light-mode specificity exceptions in legacy chart/filter/signing and offline-warning styles. Explicit scoped overrides fix them; actual computed contrast assertions cover those reported selectors at a minimum 4.5:1. The final browser checks also verify continuing signing countdown and an unchanged SQL case snapshot, with zero presentation-induced workflow commands. Two explicit simulator setup commands create the active signing test case. Exporting adds zero backend reads. No application errors or tested mobile overflow occurred. The private ten-minute existing-owner session and generator were removed after testing.

## Review delivery

[Authoritative organisation PR #21](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/21) and [personal mirror PR #11](https://github.com/MistaRichMan/smartbankai/pull/11) are stacked on the offline/search/donut branch. Review order extends through organisation #14 → #15 → #16 → #17 → #18 → #19 → #20 → #21. Claude reviews/hardens; designated approvers merge. Main remains unchanged. The managed checkpoint is mirrored exactly and required verification/build CI is checked on that exact head before user delivery. Existing default-branch vulnerability alerts require merge/rescan of the earlier dedicated security PR; they are not dismissed by a clean audit of this feature tree.
