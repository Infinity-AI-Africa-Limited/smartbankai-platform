# SmartBank AI approved-direction UX implementation

This work starts from Richard's approved `0d65ac0045c6ba2814b88c87de32d4de1b4da1c6` checkpoint. It keeps the navy/mint customer experience and dark back-office analytics composition. Rejected later prototype-completion, skeleton and hover branches are excluded.

## Customer task flow

`CustomerBanking`, `TaskCards`, `BankShell`, `ConnectionNotice` and scoped CSS improve the same `/banking/*` and `/app/*` React application. `/app` is mobile web, not a new native application.

Suggestions populate an editable draft and require explicit Ask. Voice is optional, disclosed, bounded and cancellable. Discard/Escape restores the pre-dialog draft. Responses appear before charts. Ambiguous saved names require explicit recipient selection. The standard transfer form remains available without conversation.

One task card is active. Earlier context is limited to three text-only turns, held in screen memory and reset on principal change. Intent and preparation requests cannot replace each other while pending. Clear is blocked during either request and restores composer focus. Per-request observer callbacks prevent late task restoration/navigation after unmount; cleanup releases pending locks on route changes.

Mobile gains an early exact balance summary with shared privacy state, readable controls and familiar shortcuts. Recent activity remains visible. Advanced spending controls and detailed connection guidance use native disclosures. Existing exact debit charts, filters, local CSV/PDF exports, customer-only themes and offline drafting remain.

## Original analytics and truthful operations

Admin and tenant layouts retain branding, colors and desktop sidebars. Existing Radix Sheet supplies labelled mobile navigation, Escape, focus containment/restoration, close controls and close-on-navigation/desktop-resize. Desktop collapse is independent. Navigation uses route boundaries and current-page semantics. Fake unread indicators and inert notification controls are removed. Settings links work, but their existing placeholder content is not made operational here.

The overview pages retain KPI cards, transaction/revenue/channel charts, agent grids and recent activity. Generated series are labelled samples. Missing values show `—`; genuine zeroes remain. Invented trends and live-health assertions are removed. Independent read states distinguish loading, paused, error, empty and cached data. Tenant Refresh calls all three real refetches and reports partial failures.

Transaction rows use validated returned currency codes. Successful Volume is withheld because the current aggregate endpoint does not guarantee currency units. This increment does not create a currency aggregation endpoint.

Shared-query source/read notices sit below their KPI group instead of repeating inside every card. Independent billing and metrics reads retain separate notices. A broken external admin logo falls back to an accessible SB monogram; a successfully loaded original logo is unchanged.

## Measured checks on 20 December 2026

| Check | Result |
|---|---|
| Frozen pnpm 10.34.9 application installation | Passed, using Windows-local copied/hoisted dependencies after restricted directory linking failed. UX commits do not change manifest/lock/config. |
| Application TypeScript | Passed. |
| New regression-file TypeScript | Passed with a narrow configuration. |
| Vitest | 964 tests passed across 21 files, including 46 customer and 56 overview cases. |
| Production browser/backend bundles | Passed. Existing large chunks and optional analytics configuration warnings remain. |
| Independent ML contract | Exact match at organisation commit `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c`. Used tracked platform bytes in a temporary directory because Windows checkout converts LF to CRLF; confirmed no content difference beyond line endings. |
| Initial registry audit | Zero high/critical; one moderate semver 6.3.1 build-chain advisory disclosed 15 December. Do not describe this initial audit as zero-finding. |
| Final patched-branch registry audit | Zero known advisories at every severity after isolated `semver@6` → `6.3.2` override and frozen install. Registry scan completed on 20 December 2026; not a guarantee against undisclosed vulnerabilities. |
| Static independent reviews | Customer lifecycle re-review clear. Fixed currency, retry precedence and dashboard trailing-slash findings. |
| Actual responsive Chromium checks | All nine behavior groups plus uncaught-error check passed at 1440×1000, 390×844 and 320×844; settled screenshots inspected. |

Browser checks cover draft-first suggestions, ambiguity/result focus and ordering, pending/clear focus, late-result route changes, editable offline drafts/no automatic replay, responsive layouts/privacy/light theme, preserved dark analytics, drawer focus/Escape/restoration and all three tenant Refresh reads. Zero uncaught application errors were observed. Only three explicit `banking.intent` mutations occurred; no preparation, approval, signing or execution commands ran.

Late automated review identified a valid failed-sign-out lifetime regression. Fixed by keeping `BankShell` unkeyed above principal-keyed customer content. Two structural regressions cover null/restored/different principals and bootstrap gating/notices; an actual browser regression aborts online logout, awaits the still-authenticated session reread and verifies that the closed screen and explicit Finish signing out action remain, with no composer or banking content. Full validation and browser suites passed again after this correction. The fix is committed to the customer PR and carried into its dependent branches.

The browser fixture renders the real App through a loopback-only synthetic tRPC transport. It refuses a configured database and has no payment/signing executor; it is excluded from source delivery and is not a production authentication mechanism. The Word brief embeds actual synthetic UI screenshots. Browser automation is Chromium-only; it does not establish Safari, iOS or Android conformance.

This laptop has no configured database or session-signing secret. Current SQL-backed transfer, signing/reconciliation and cross-tenant authorization tests have not been rerun. Historical checkpoint results do not replace those tests. Live bank, ML and HSM connections remain disabled.

## Review and integration discipline

Infinity AI is authoritative; MistaRichMan is the mirror. Use small stacked PRs based on the approved customer-export/theme branch. Neither old main nor the rejected successors are the feature base. Do not merge, close or rewrite historical PRs automatically.

Customer review: [organisation #25](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/25), [mirror #15](https://github.com/MistaRichMan/smartbankai/pull/15). Preserved analytics review: [organisation #26](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/26), [mirror #16](https://github.com/MistaRichMan/smartbankai/pull/16). Isolated build-chain security/handoff: [organisation #27](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/27), [mirror #17](https://github.com/MistaRichMan/smartbankai/pull/17). Review order: approved #21 → #25 → #26 → #27; mirrors #11 → #15 → #16 → #17. All remain unmerged; retarget successors only through the reviewed integration process. GitHub's exact-head verification and build check results are authoritative for each PR, not historical checkpoints.

The first two UX commits leave dependency configuration unchanged. The isolated follow-up changes only the affected semver 6 override and corresponding lock entries, plus handoff documentation. It addresses [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6), a build-chain range-parsing ReDoS advisory. Default-branch Dependabot alerts remain until reviewed security work is merged and rescanned; this feature-branch audit does not clear them.

The preserved local `fix/ml-contract-aml-alignment` branch remains at `a343abed59bce42d7309b1f6a2a3045999a55afd`. It diverges from the approved UX. Its tenant/principal authorization, AML contract/minimized-audit and migration changes need separate reviewed reconciliation. Do not replace current files wholesale or cherry-pick its migration squash. Keep the independent full-SHA ML pin and retain-ML-baseline decision unchanged.

## Bank release gates

Connect bank-owned identity and mandates, live accounts and verified recipient directories, approved fees/limits, enrolled hardware and eligible software transaction-signature verification, authoritative execution/status/reconciliation, support and complaints, private infrastructure and witnessed audit delivery. Reconcile the separate tenant-security work and replace demo tenant selection before bank use. Complete SQL tests, bank UAT, supported-device testing and a full accessibility audit. WCAG 2.2 AA is the engineering target, not a certification from these checks.

No SQL migration, server endpoint, ML repository/runtime, signing authority, approval budget/deadline, idempotency or execution identity changes are included in the UX work. Existing administrative placeholder capabilities remain non-operational.

Rationale and primary sources: [decision brief](production-ux-decision-brief.md) and [video/source evidence](ux-evidence-20261220.md).
