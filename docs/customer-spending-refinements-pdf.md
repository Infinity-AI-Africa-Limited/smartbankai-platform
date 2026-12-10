# Spending refinements, PDF reports and chart details

## One applied snapshot on web and mobile

The shared Activity component serves `/banking/transactions` and `/app/transactions`. From date and To date are inclusive statement civil dates, with either bound left open. They do not convert through the browser timezone. Transaction category is an exact literal match chosen from every supplied sample category, even when the current result set is empty.

These controls narrow the already-applied natural-language filter using AND. They do not reinterpret, replace or drop its constraints. Reset date & category removes only these refinements. Clear filter clears the applied search, draft and refinements. Changing between Sample statement and My approval cases clears both filter types. An unapplied text draft does not change the current result set or downloads.

The count, listed sample rows, exact debit-category chart, transaction details, CSV and PDF use the same narrowed rows. Reversed or invalid refinements hide the results and disable downloads until corrected. Native date `badInput` is tracked through input events, including incomplete segments whose exposed value is blank. Reset remounts those controls to clear partial browser-native segments. Empty results disable downloads. Credits-only results can be exported, but their spending total is zero and the chart states that credits are excluded. Approval cases retain their separate allowlisted CSV; they never acquire a spending chart or PDF report.

## Hover, keyboard and touch details

Each category bar is a native focusable button in the exact-value table. Hover or keyboard focus reveals the matching filtered debit descriptions, civil dates, exact NGN principal and review marker. Moving the pointer into the detail content keeps it visible, including when focus leaves. Enter and touch toggle it; document-level Escape dismisses hover-only content without moving focus. Outside pointer input closes it; blur closes it when the pointer is also outside. Applied snapshot changes remount the chart and close old details. The trigger exposes its expanded state, controls and description relationship. Detail content uses a tooltip role, with no interactive descendants or new animation.

The chart remains a readable category/count/amount table without hover. Bars use the existing deterministic integer-basis-point summary. No credit or simulated approval case enters category details.

## Local PDF download

Download PDF report lazy-loads a browser-only report module. It captures allowlisted row fields, applied constraint labels and a UTC generation timestamp before loading. If the applied snapshot changes during loading, it cancels that download and asks the user to download the current results. It also guards duplicate clicks and component unmount. Blob URLs and temporary anchors are cleaned up on success, failure and unmount.

The report identifies SmartBank AI, with Infinity AI branding. It labels the source as sample data, shows exact filtered debit principal, identifies excluded credits, records applied constraints, draws proportional category bars, and lists every matching sample entry with page continuation. It is a static report, not a bank statement, approval receipt or signed document. Generation needs no backend endpoint, bank lookup, account action or file upload. Downloaded files can contain financial descriptions and should remain private.

Only plain text and vector geometry are used. No HTML rendering, remote content, forms, embedded JavaScript, links or credentials are needed. The PDF is not claimed to be a tagged/PDF-UA document; the in-product chart retains its accessible HTML table and keyboard controls.

## Library and bundled font

`jspdf` is pinned to 4.2.1 in the manifest and lockfile. The [official npm documentation](https://www.npmjs.com/package/jspdf) describes `ArrayBuffer` output and embedded TTF support. The [upstream releases](https://github.com/parallax/jsPDF/releases) record the 4.2.1 security fixes, including HTML-output injection and free-text-annotation colour injection. This feature does not call those HTML or annotation paths. A fresh registry audit is required at delivery; a clean audit does not replace production security review.

`scripts/build-spending-pdf-font.py` creates the embedded DejaVu font subset from the Ubuntu `fonts-dejavu-core` TTF using Python fontTools. Its redistribution license is `docs/licenses/DejaVu-font.txt`. The generated TypeScript module is source-controlled; report generation needs no font download or Python runtime. The subset covers Latin/extended Latin, combining marks and currencies, including Naira. The PDF module makes unsupported code points explicit rather than silently losing them; CSV remains the full-Unicode alternative.

## Verification and review

Pure refinement regressions are in `server/banking/spending-refinement.test.ts`. PDF regressions are in `server/banking/spending-pdf.test.ts`. The localhost-only `scripts/smoke-banking-spending-refinements.py` exercises actual downloads and compares report contents with the UI and CSV. It covers same-day/open dates, NLP/category intersection, reset/clear, invalid/empty/credits-only states, delayed-import cancellation, hover/keyboard/touch details, download failures, URL cleanup, mobile width and the absence of workflow mutations or extra export reads.

The existing CSV/chart, motion/fallback and original banking/operations SQL-backed browser suites remain regression gates. Required local checks are frozen installation, TypeScript, all tests, registry audit, the independent pinned ML contract and production build. The final review record below will contain measured results and exact PR links.

## Production boundary

This change is platform-only and remains stacked on the unmerged motion-control branch. It introduces no SQL migration, server endpoint, signing/fallback state change, ML runtime update or live-bank connection. Keep the earlier review order and the deferred private-staging ML activation checklist intact. Before bank deployment, Claude Code and bank reviewers must validate approved data sources, entitlement and retention rules, the PDF dependency/font supply chain, real statement volume, browser support, and any tagged-document requirement.

## Measured verification — 10 December 2026

Frozen-lockfile installation, TypeScript and the production build pass. All 521 tests across 13 files pass, including the 127 refinement tests and 14 PDF tests. The independent ML contract matches organisation revision `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c` byte for byte. The registry audit reports no known vulnerabilities. The build retains existing large-chunk warnings; the PDF/font code is a separate lazy chunk (about 210 kB gzip), not part of the first Activity render.

All four actual SQL-backed browser suites pass: the new refinement/PDF/detail suite, the earlier CSV/chart suite, the motion/fallback suite and the original customer/operations suite. The new suite verifies real inclusive and open date bounds, category/NLP AND intersections, unapplied drafts, reversed ranges, native partial segments, reset/source changes, credits-only and empty results. CSV and actual PDF downloads agree with the rendered rows and exact chart total. Delayed-import snapshots cancel when filters change. Hover-only and split-focus Escape, pointer persistence on blur, Enter, touch toggle/outside dismissal and 390px mobile layout pass. New read-only interactions issue zero workflow mutations and zero additional export reads. All suites report no application page errors; download anchors and Blob URLs are cleaned up.

The actual all-sample PDF has two A4 pages, no forms or JavaScript, exact debit principal of ₦78,100.00, five sample debits and one excluded credit. Poppler independently reads it and the filtered reports. Both representative pages and a one-record date/category/NLP report were rendered and visually checked for legibility, currency glyphs, continuation and exact row contents. Unit coverage also checks long wrapped text, repeated headers, multi-page records, Yoruba/Naira text, visible unsupported-glyph notation, 100-digit principals, 500 rows and 50 constraints. Excess input throws without silent truncation. Two consecutive font regenerations are byte-identical.

Independent UI review identified hover-only Escape and incomplete-native-date issues. These were fixed and reproduced through actual browser tests. A follow-up review identified split-focus Escape propagation; the root event stop was removed and a regression now verifies both open categories dismiss. Independent PDF review found no material issues in the scoped renderer, passive output, projection and download path.

jsPDF's fixed default initial-view `OpenAction` line is blanked with equal-length ASCII spaces. This removes that viewer instruction without moving byte offsets or changing stream lengths. The pinned-version regression independently validates xref offsets, stream lengths and the absence of active-content dictionaries. Re-review this small compatibility step on any jsPDF upgrade. Dev-only note: allow Vite's first `jspdf` dependency optimization/reload to settle before testing a delayed lazy import; the production build has no HMR reload.

Private short-lived browser session JSON and its generator were removed after verification. No account record, role, schema or signing workflow was changed for this feature.

## Review delivery

The authoritative change is [organisation PR #19](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/19), mirrored as [personal PR #9](https://github.com/MistaRichMan/smartbankai/pull/9). The base is `manus/guidance-motion-control`, not main. Review sequence extends through #14 → #15 → #16 → #17 → #18 → #19. Both PRs remain open for Claude Code; Manus does not merge them.

The final managed checkpoint is mirrored to both feature branches. Delivery is blocked until `Type-check, test, and verify ML compatibility` and `Build platform` succeed on that identical exact head in both repositories. The default branches remain unchanged. Their outstanding GitHub dependency alerts need the earlier security PR to merge and rescan; a clean feature-branch registry audit does not dismiss default-branch alerts.
