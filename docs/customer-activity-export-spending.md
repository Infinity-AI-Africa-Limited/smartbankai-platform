# Activity CSV export and spending summary

Activity on `/banking/transactions` and `/app/transactions` now downloads the exact visible, valid result snapshot as a CSV. A spending-by-category chart updates from those same applied sample rows. Editing the draft input alone does not change either output. Applying a filter, clearing it or changing source updates the results immediately; no additional export endpoint, ML request or payment command is introduced.

## CSV contents and privacy

Sample columns are source, date, description, category, direction, currency, principal NGN and the sample review flag. Approval-case columns are source, case ID, UTC creation time, beneficiary name, exact workflow status, currency, proposed principal NGN and an explicit no-bank-money-moved field. Case source and file names distinguish simulations from the sample statement. No account identifier, narration, digest, challenge, signature/proof, credential, event payload or audit secret is exported.

CSV records use CRLF, double-quoted cells and doubled embedded quotation marks. Unicode and embedded newlines are preserved with a UTF-8 BOM for spreadsheet compatibility. Leading formula characters and control-prefix attacks are neutralised with a text apostrophe. Amounts use exact integer minor units converted to decimal NGN without floating-point aggregation. Filenames contain fixed source labels and an ISO date, never the search text or beneficiary name.

The button is unavailable on loading, case-read failure, clarification, case refresh or zero results. Download failures are announced. Temporary anchors and object URLs are removed after use and on component unmount. A download is a local file action; the UI announces that it started rather than claiming that the browser completed saving it. Customers should keep exported files private.

## Chart meaning

Only sample debits count as spending. Sample credits are counted separately and excluded. Debit principal is grouped by category with exact BigInt sums. Bar lengths use integer basis points of the filtered debit total; an accessible table retains exact NGN amounts and debit counts. Categories are sorted by total and then label. The chart has no nonessential animations, hides on invalid/read-error states and gives an explicit zero-debit message for credits-only or empty results.

Approval cases never count as bank expenditure, including cases confirmed by the disconnected simulator. That source displays a chart-unavailable explanation and allows a separately labelled proposed-principal export. Its existing latest-50-by-update coverage remains visible. No full-history or live-bank coverage is implied.

## Review and verification

Review the pure helpers in `shared/activity-summary.ts`, the allowlist/security regressions in `server/banking/activity-summary.test.ts`, the accessible `SpendingSummary` component and the read-only download handler in `Activity`. Required CI now covers all `manus/**` stacked PR bases while retaining the stable verify/build job names.

`scripts/smoke-banking-activity-export.py` uses a private short-lived session for the existing active preview owner. It compares actual browser-download contents with visible rows and exact chart/table totals, exercises apply/clear/unapplied drafts, credits-only/no-match/clarification, own-case coverage and errors, object-URL cleanup, mobile overflow and download failure. It records any workflow command or extra export read as a failure. The session and generation script must be removed after testing.

The incremental branch is `manus/activity-export-spending`, stacked on `manus/transaction-filter-token-guidance`. Main remains unchanged. Live bank, ML, HSM and credential integrations remain disconnected. No database migration or workflow-authority change is required. The next separate increment adds an explicit guidance-motion preference.

Measured verification for this increment: frozen-lock installation, TypeScript, 366 tests across 10 files, zero-advisory registry audit, independent byte-for-byte pinned ML-contract verification and production build passed. The actual SQL-backed browser download/chart script passed with zero workflow mutations, zero extra export reads, no browser errors and no mobile overflow. Desktop/mobile screenshots were inspected. The existing build still emits large-chunk advisories; this feature adds no dependency.

Review delivery: [organisation PR #17](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/17), mirrored as [personal PR #7](https://github.com/MistaRichMan/smartbankai/pull/7). Both use `manus/transaction-filter-token-guidance` as their base. Review order is organisation #14 → #15 → #16 → #17, retargeting each successor after its predecessor lands.
