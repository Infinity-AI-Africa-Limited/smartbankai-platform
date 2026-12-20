# SmartBank AI — Claude Code Production Context

## Mission and operating boundary

SmartBank AI is an Infinity AI Africa Limited digital-banking intelligence platform for Nigerian financial institutions. It is not a core-banking replacement and it must not independently execute high-impact banking actions.

> All AI outputs are **advisory**. Fraud blocks, credit approvals or declines, AML/SAR decisions, money movement, KYC changes, and customer-impacting actions require authorised human approval, an auditable workflow state, and applicable bank/CBN controls.

## Repository map

| Layer | Organisation source of truth | MistaRichMan mirror | Purpose |
|---|---|---|---|
| Application platform | `Infinity-AI-Africa-Limited/smartbankai-platform` | `MistaRichMan/smartbankai` | React/tRPC platform, database, portals, tenancy, RBAC, audit workflows, and ML gateway |
| ML services | `Infinity-AI-Africa-Limited/smartbankAI-ml` | `MistaRichMan/smartbankAI-ml` | Orchestrator, eight FastAPI agents, model pipelines, containers, and ML CI |

The Infinity AI organisation repositories are authoritative. Maintain the personal repositories as mirrors. Never merge directly into `main`; use feature branches and protected pull requests.

## Platform implementation

The application uses **React 19, TypeScript, Tailwind 4, tRPC 11, Drizzle ORM, and MySQL**. It consists of four connected experiences:

| Route family | Audience | Responsibility |
|---|---|---|
| `/dashboard` | Infinity AI platform owner | tenant management, agents, monitoring, billing, users, audit operations |
| `/tenant/*` | tenant admin and analyst | customers, transactions, channels, AML/compliance, data sources, agent events |
| `/banking/*` | bank customer | web banking, transfers, payments, cards, loans, assistant |
| `/app/*` | bank customer | mobile banking super-app, transfers, cards, loans, assistant, transactions |

The product has three roles: **platform owner (super admin)**, **tenant admin**, and **analyst**. The demo tenant/data model is Nigerian-bank specific: Naira amounts, Nigerian names, Lagos/Abuja context, BVN/NIN fields, CBN compliance views, fraud/AML alerts, 500+ synthetic customers, and 2,000+ synthetic transactions.

### Eight named agents

Use these names exactly in product and documentation:

1. Conversational
2. Fraud Detection
3. Credit Risk
4. Personalization
5. Predictive Analytics
6. Compliance & Reporting
7. Data Aggregation
8. Smart Dashboard

## ML integration boundary

The browser must **never** call an ML agent directly. The application backend routes the minimal permitted payload through `server/mlGateway.ts` to the ML orchestrator. The gateway must preserve: contract versioning, server-only service authentication, payload minimisation, timeout/circuit-breaker controls, fallback behaviour, correlation IDs, and immutable AI-decision audit evidence.

Important platform files:

- `contracts/ml-orchestrator.v1.openapi.yaml`: cross-repository REST contract.
- `shared/ml-contract.ts`: application-side typed schemas.
- `server/mlGateway.ts`: server-only outbound client and resilience boundary.
- `server/routers.ts`: advisory tRPC procedures and workflow integration.
- `drizzle/schema.ts` and `server/db.ts`: append-only AI-decision audit persistence.
- `contracts/ml-orchestrator.compatibility.json` and `scripts/check-ml-contract.mjs`: pinned compatibility check.

The ML orchestrator is in the companion repository. It is the only supported application-to-ML entry point; it delegates to agent services over private authenticated service calls.

## Current review work

Review and harden in this order:

| Order | Personal mirror PR | Organisation mirror PR | Scope |
|---|---|---|---|
| 1 | https://github.com/MistaRichMan/smartbankAI-ml/pull/1 | https://github.com/Infinity-AI-Africa-Limited/smartbankAI-ml/pull/2 | dependency hardening and audit gate |
| 2 | https://github.com/MistaRichMan/smartbankAI-ml/pull/2 | https://github.com/Infinity-AI-Africa-Limited/smartbankAI-ml/pull/3 | synthetic eight-agent model build |
| 3 | `manus/claude-production-handoff` | mirrored branch | cross-repository Claude instructions and detailed review handoff |

The ML repository contains a detailed companion brief at `docs/CLAUDE_CODE_PRODUCTION_HANDOFF.md` on the handoff branch.

## Claude Code startup prompt

Copy the following prompt into a Claude Code session opened at the parent directory containing both repositories:

```text
You are the production-hardening reviewer for Infinity AI Africa Limited's SmartBank AI.

Work across these repositories together:
1. smartbankai-platform — the React 19/tRPC/Drizzle/MySQL application platform.
2. smartbankAI-ml — the FastAPI orchestrator and eight ML agent services.

Read these files before changing any code:
- smartbankai-platform/CLAUDE.md
- smartbankAI-ml/CLAUDE.md
- smartbankAI-ml/docs/CLAUDE_CODE_PRODUCTION_HANDOFF.md

Review the pull requests in order: dependency hardening first, synthetic model build second, and cross-repository handoff documentation third. Treat the Infinity AI organisation repositories as authoritative and MistaRichMan repositories as mirrors. Work only on new feature branches and submit PRs; never merge directly to main.

The non-negotiable product posture is human-in-the-loop. AI outputs may observe, score, explain, and recommend, but may not autonomously execute or authorise money movement, fraud blocks, credit decisions, AML/SAR filings, KYC changes, or any customer-impacting action. The application backend is the only caller of the ML orchestrator; browsers must not call agents directly.

Start by validating the existing checks, then perform a P0 production-hardening review for identity/mTLS, secrets, tenant isolation, data minimisation and redaction, private networking, audit immutability, model registry and signing, dependency/container/SBOM scanning, integration and negative-authorisation tests, load/chaos tests, rollback, backup/restore, and disaster recovery. Treat all synthetic datasets and model artefacts as development-only; replace them with bank-approved UAT data and independent model validation before any bank deployment.

For each issue, classify severity, affected repository, exploit or failure path, recommended fix, test evidence, migration/rollback impact, and the approval owner (engineering, security, model risk, MLRO/compliance, or bank UAT). Do not make unverifiable production-readiness claims.
```

## Model status and restrictions

The model branch provides reproducible, privacy-safe **synthetic** Nigerian-banking datasets and development artefacts for all eight agents. It includes fraud anomaly detection, an explainable credit scorecard, AML typology/graph analysis, personalization, forecasting, dashboard segmentation, conversational safety/retrieval assets, and aggregation/entity-resolution fixtures.

Synthetic artefacts validate pipeline wiring and controls. They are **not** evidence of production fraud accuracy, credit-risk calibration, AML efficacy, fairness, or regulatory readiness. Replace all synthetic data and generated model artefacts with bank-authorised UAT data, independent validation, signed model versions, and production model governance before deployment.

## Design-partner bank dependency

Independent model validation, threshold calibration, fairness analysis, and MLRO approval are blocked until a design-partner bank signs both the UAT agreement and data-processing agreement (DPA), then makes approved bank data available under the agreed minimisation, retention, and access controls. Do not attempt to treat synthetic performance as a substitute. Record this dependency in every release plan and maintain the private-staging evidence register in `docs/private-staging-security-controls.md`.

## Production-hardening priorities

### P0: before bank UAT

1. Implement mTLS or bank-approved workload identity, short-lived credentials, rotation, and tenant-scoped service policies.
2. Move all secrets to a managed secret store and remove development fallbacks.
3. Enforce payload tokenisation/pseudonymisation, strict structured-log redaction, encryption, retention, deletion, and audit/hold controls.
4. Deploy private-only services with default-deny network policies, egress allowlists, TLS, trusted-host validation, rate/request-size controls, and container scanning.
5. Establish model registry, signed artefacts, data/training lineage, drift monitoring, rollback, kill switch, and independent model-risk approval.
6. Test mandatory human approval and override capture for every high-impact workflow.
7. Add full integration, negative authorization, privacy, contract, load/chaos, SAST/DAST/SCA, SBOM, backup/restore, and disaster-recovery evidence.

### P1: during controlled UAT

1. Integrate and contract-test core banking, NIP, bureau, KYC/AML, notification, and reporting adapters.
2. Replace demo metrics/seeded data with bank-approved de-identified or controlled UAT data.
3. Calibrate agent thresholds by tenant/channel and complete false-positive, false-negative, fairness, stability, and explainability analysis.
4. Build investigator/MLRO queues, reason-code capture, overrides, escalation, and reconciliation workflows.

## Verification commands

```bash
# Application platform
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm contract:check

# ML services (on the appropriate PR branch)
./scripts/audit_dependencies.sh
ruff check agents orchestrator shared tests
pytest tests/unit -q
python3 -m compileall -q agents orchestrator shared
```

## Development rules

- Never expose ML service URLs, service tokens, model internals, or direct agent calls to the client.
- Never log full banking identifiers, account numbers, BVN/NIN, credentials, raw request bodies, or model-training secrets.
- Preserve append-only audit records; do not add an endpoint that edits or deletes AI decision evidence.
- Treat LLM prompts, retrieved documents, agent inputs, and external feeds as untrusted data; apply allowlists, access control, redaction, validation, and prompt-injection defenses.
- Do not reintroduce dynamic or untrusted conversational retrieval until an access-controlled, bank-approved knowledge ingest and retrieval security review is complete.
- Keep bank production deployment private; do not deploy synthetic data, generated development model files, or local Compose secrets to a production image.
- Every production change is a new feature branch and PR. Claude Code reviews/hardens and the designated approvers merge.

## Conversation-first customer banking implementation

Read `docs/architecture/conversation-first-banking.md` before reviewing `manus/conversation-first-banking`. It implements one shared React customer experience for `/banking/*` and `/app/*`, a durable SQL/tRPC approval backend, and read-only tenant approval-case/evidence inspection. The old customer page modules now alias that experience; they must not reintroduce client-timer OTP success or autonomous customer-impacting actions.

This is a disconnected-bank development implementation. Production always disables the simulator. Hardware/mobile signing profiles and simulator receipts are explicitly labelled demonstrations, not real bank signatures, bank receipts or HSM authorisation. Personal-payment policy requires one person; corporate second-person mandate/assignment workflows remain bank integration work. Live ML advice, bank identity/accounts, credential verification, execution, HSM/OAuth/mTLS deployment and externally witnessed audit export are not connected.

Review the independent-review fixes in `server/banking/integrity.ts`, `workflow.ts` and `store.ts`: projections are bound to canonical proposal/attempt/approval events; expiry becomes a new-review state; reconciliation replay cannot repeat an unbudgeted lookup; operations read state/evidence under a shared case lock; simulator-only recovery uses the same execution identity and never enables a live-bank resend. State, idempotency, scope budgets and audit/outbox evidence commit atomically. Never substitute process memory when SQL is unavailable.

The additive migration is `drizzle/0003_conversation_banking.sql` (already applied to the Manus preview). It deliberately excludes unrelated pre-existing schema-snapshot drift. Keep evidence and unresolved execution identities on application rollback.

The branch includes the earlier unmerged `bca1f5b` baseline (18 commits beyond organisation main); isolate the new feature diff against that commit during review. The manifest now pins the actual organisation ML contract commit `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c`; prior `77c3adc` lacks the contract file. CI checks the independent repository rather than comparing a contract with itself. A private companion checkout needs the least-privilege `ML_CONTRACT_READ_TOKEN` repository secret. This task does not change the ML repository/runtime or merge either main branch.

Validation: 101 passing Vitest tests, TypeScript, production build and byte-for-byte independent ML-contract comparison. The localhost-only `scripts/smoke-banking.py` drives the real SQL-backed customer review, software-token fallback, lost response, reload, reconciliation, read-only evidence and mobile layout. A private short-lived developer session is required; never commit its cookie. Bank UAT and the remaining production-hardening gates are documented in the architecture note.

The dedicated platform security branch `manus/platform-dependency-security` remediates the developed lockfile. The fresh registry baseline reported 198 findings (6 critical); the updated tree reports zero at every severity. Read `docs/platform-dependency-security.md` for versions, advisories, active pnpm overrides and the fail-closed CI audit gate. Validation: 103 tests, TypeScript, production build, frozen-lock install, independent pinned ML contract and the actual SQL-backed customer/mobile smoke pass. The existing Builder JSX-location plugin still declares an older Vite peer range; the actual Vite 7 build and preview smoke pass. No SQL or ML runtime change is made. GitHub alert API access is unavailable; default-branch alerts require merge and rescan, not dismissal.

Review delivery: [authoritative organisation PR #14](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/14), [personal mirror PR #4](https://github.com/MistaRichMan/smartbankai/pull/4). Neither main branch has been merged or rewritten. Review the full feature delta against `bca1f5b`, including any follow-up commits on `manus/conversation-first-banking`.

## December platform security and customer UX review

The security update is [organisation PR #15](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/15), mirrored as [personal PR #5](https://github.com/MistaRichMan/smartbankai/pull/5). Its verification/build CI passed in both repositories. It is stacked on the unmerged conversation-first branch; land PR #14 before retargeting security to main.

The separate `manus/transaction-filter-token-guidance` branch is stacked on security. Read `docs/customer-filter-token-guidance.md`. It adds pure, bounded, read-only Activity filtering across web/mobile and numbered hardware/mobile software-signing guidance. Samples and own latest-50 SQL cases have separate sources and explicit coverage. Search/mixed-action requests cannot fall through to transfer preparation. Reopened mobile attempts retain their actual method; replacement selection does not become active until the explicit server command. No workflow authority, account-wide budget, lifetime, approval or execution identity is reset.

The combined branch has 261 passing tests. The new localhost-only `scripts/smoke-banking-ux.py` covers read-only filtering and error retry, both fallback directions, mobile reopening, three-switch exhaustion, double-click replacement, keyboard/reduced-motion and unknown-outcome reconciliation through actual SQL. TypeScript/build, zero-advisory audit and pinned independent ML compatibility remain required. Production and all live bank/ML/HSM integrations stay disconnected. Keep the deferred private-staging ML activation checklist unchanged.

UX review delivery: [authoritative organisation PR #16](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/16), [personal mirror PR #6](https://github.com/MistaRichMan/smartbankai/pull/6). Review and merge in order #14 → #15 → #16, retargeting each successor after its predecessor lands. No main branch is merged by Manus.

## Applied Activity exports and spending summary

Read `docs/customer-activity-export-spending.md` on `manus/activity-export-spending`, stacked on the existing customer UX branch. CSV downloads use strict source-specific columns and spreadsheet-formula neutralisation. The accessible, nonanimated category chart sums exact filtered sample debit principal; credits and approval cases never count as actual spending. No new endpoint, workflow command, SQL migration or ML runtime change is introduced. The actual browser downloads match visible rows and exact chart totals, with zero export reads/mutations and no mobile overflow. Frozen install, 366 tests, TypeScript, zero-advisory audit, independent pinned ML contract and production build pass. Keep the bank disconnected and all earlier review dependencies intact.

Export/chart review delivery: [authoritative organisation PR #17](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/17), [personal mirror PR #7](https://github.com/MistaRichMan/smartbankai/pull/7). Both are stacked on the customer filtering/guidance branch. Review order extends to #14 → #15 → #16 → #17. No main branch has been merged.

## Explicit guidance motion preference

Read `docs/customer-guidance-motion-control.md` on `manus/guidance-motion-control`, stacked on the export/chart branch. Every ReviewPanel has device/reduced motion selection, persisted only as a nonsensitive browser preference. Device reduced motion remains the minimum; disabled motion immediately settles visible guidance. Signing timers, controls, focus, case lifetime, budgets, cache safeguards and authority remain unchanged. Actual blocked-storage testing exposed the pre-existing optional `useAuth` metadata write; it is now guarded in an effect without changing server-derived authentication. The blocked-storage browser context isolates third-party analytics, which itself assumes storage.

Combined validation: 380 tests, TypeScript, zero-advisory audit, independent pinned ML contract and build pass. Actual explicit-motion/fallback tests pass with reload/mobile persistence, device precedence, continuing countdown, blocked application storage, limits, unknown-outcome reconciliation and focused-control expiry. Both incremental features received independent review with no material findings. No SQL/ML runtime change or live-bank connection is included.

Motion review delivery: [authoritative organisation PR #18](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/18), [personal mirror PR #8](https://github.com/MistaRichMan/smartbankai/pull/8). The complete platform review order is #14 → #15 → #16 → #17 → #18, retargeting each successor when its predecessor lands. The final combined browser run passed the original customer/operations smoke and CSV/chart tests as well as motion/fallback. Private browser session JSON and generation script were deleted after testing. Both main branches remain untouched.

Required verification and build CI passed on the exact export/chart head in organisation PR #17 and mirror #7, and on the tested motion checkpoint in organisation PR #18 and mirror #8. The optional Greptile review on #17 succeeded; #18 was still running at that check. Required CI must stay green on the final mirrored handoff head. Both new pairs remain open and unmerged. The current-request checklist is complete; unrelated deferred private-staging ML activation remains deferred.

## Spending refinements, PDF reports and accessible details

Read `docs/customer-spending-refinements-pdf.md` on `manus/spending-refinements-pdf`. Inclusive From/To civil dates and exact sample categories narrow the applied natural-language filter using AND. Count, list, debit chart, details, CSV and PDF use one refined snapshot. Native partial-date `badInput` blocks results/downloads; reset clears browser-native incomplete segments. Unapplied drafts do not change exports. Approval cases remain separate CSV-only proposed amounts, never actual spending.

Category buttons expose matching filtered debit names, dates, exact NGN principal and review flags through hover, keyboard focus and touch. Document Escape dismisses hover-only or split-focus details; pointer persistence, blur, Enter/touch toggles and snapshot reset are covered. No new animation or signing authority is introduced.

The local lazy PDF uses pinned `jspdf@4.2.1`, licensed bundled DejaVu font data, allowlisted/bounded rows, UTC time, explicit sample disclaimers, exact BigInt category totals, proportional vector bars and all matching details with pagination. It never renders HTML or loads remote report assets. Unsupported glyphs use visible codepoint notation; CSV retains full Unicode. Re-review the fixed same-length initial-view OpenAction removal on jsPDF upgrades. This is not a signed bank statement or a PDF-UA claim.

Measured checks: frozen install, TypeScript, 521 tests across 13 files, zero-advisory registry audit, independent ML contract revision `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c`, and production build pass. Actual new refinement/PDF/detail, retained CSV/chart, motion/fallback and original banking/operations SQL browser suites all pass. Actual reports match chart/list/CSV, with no extra export reads or workflow mutations, no application errors, and no mobile overflow. PDF structure, Naira/Yoruba text, long/multipage inputs and row/constraint bounds are covered. Independent PDF review found no material issue; UI review findings were fixed and reproduced in browser regressions. Private SDK session JSON and generator were removed.

Review delivery: [authoritative organisation PR #19](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/19), [personal mirror PR #9](https://github.com/MistaRichMan/smartbankai/pull/9). Both are stacked on `manus/guidance-motion-control`. Review order is #14 → #15 → #16 → #17 → #18 → #19, retargeting successors only after predecessors land. Main is unchanged. No SQL migration, server endpoint, protected signing/cache/deadline change, ML repository/runtime update or live bank/ML/HSM connection is included. Deferred private-staging ML activation stays deferred. Final checkpoint delivery is gated on both required verification/build jobs succeeding on the same mirrored exact head.

## Friendly availability, keyword navigation and dashboard donut

Read `docs/customer-offline-search-donut.md` on `manus/customer-offline-search-donut`, stacked on the spending-refinements branch. [Authoritative organisation PR #20](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/20) is mirrored as [personal PR #10](https://github.com/MistaRichMan/smartbankai/pull/10). The platform review order is #14 → #15 → #16 → #17 → #18 → #19 → #20. Retarget each successor only after its predecessor lands; neither main is merged by Manus.

Shared customer-session view state ANDs bounded literal NFC keyword search with applied NLP and date/exact category refinements. Stable amount order uses exact nonnegative BigInt principal, including credit magnitudes and excluding fees; date order uses civil sample dates or case creation instants. List, counts, debit chart, dashboard donut, CSV and PDF share filtered ordered rows. The donut includes all matching sample debits; recent activity shows at most three. Credits, approval cases and disconnected live accounts cannot appear as actual spending. Accessible semantic table values accompany nonanimated SVG geometry; zero/no-match/credit-only views are explicit.

Friendly notices distinguish browser offline, unknown health and disconnected configuration. Fixed read-error copy never exposes raw backend details. A cold paused case read is unavailable rather than empty; cached cases/reviews are last-loaded/unverified offline. Assistant and transfer drafts stay editable while submission is blocked. Banking command mutations and shared authentication logout use `networkMode: "always"` and `retry: false` to avoid queued replay on reconnect. These are transport-only changes; signing state, expected versions, idempotency fingerprints, version-aware cache guards, failure/switch budgets and deadlines remain unchanged.

Offline sign-out immediately closes this screen and removes customer-content access. An explicit online Finish signing out action is required to clear the browser session; reconnect does not invoke it. Closure does not claim offline HttpOnly-cookie revocation or other-tab/device logout. Online failure or a session-clearing read that still finds a user keeps the workspace closed. Localhost browser testing emulates the HTTPS ingress for the existing SameSite=None deletion policy, without changing authentication-server/cookie policy.

Measured final checks: frozen-lock install, TypeScript, 766 tests across 17 files, zero known registry vulnerabilities, independent pinned ML compatibility at `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c` and production build pass. All five actual SQL/browser suites pass, including keyword/sort/dashboard consistency, real CSV/PDF content, offline no-command replay, unread history, sign-out, cold auth/review, disconnected/private error fixtures, mobile layout, retained reports/tooltips, fallback/motion/expiry/reconciliation and operations. Independent review found three offline defects; they were fixed and exercised in browser, and final re-review found no material defects. Private ten-minute existing-owner session and generator were removed.

No SQL migration, backend endpoint, ML repository/runtime update, live bank/ML/HSM connection or protected workflow-authority change is included. Keep deferred private-staging ML activation deferred. Final delivery is gated on both required verification/build checks succeeding on the same exact mirrored checkpoint head; the final checkpoint must be pushed to both PRs before that check.

## Customer export discovery, donut details and light/dark display

Read `docs/customer-exports-theme-tooltips.md` on `manus/customer-exports-theme-tooltips`, stacked on the offline/search/donut branch at `407d880a867699e8183a474fde7dd4882fabe609`. [Authoritative organisation PR #21](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/21) is mirrored as [personal PR #11](https://github.com/MistaRichMan/smartbankai/pull/11). Review order extends #14 → #15 → #16 → #17 → #18 → #19 → #20 → #21; retarget successors only after predecessors land. Neither main is merged.

The prominent Export transactions chooser reuses existing local allowlisted CSV/PDF handlers in Activity and dashboard Recent activity. Dashboard downloads include all matching rows, not just the three-row preview. Original Activity download controls remain. Cases are CSV-only proposed simulator principal, not bank spending. Invalid, empty or unread unavailable history cannot export; PDF snapshot/stale/unmount/duplicate/Blob guards remain unchanged.

Donut tooltips show exact NGN debit principal and existing integer-basis-point shares rounded down to two decimals. SVG ring geometry hit testing avoids overlapping dashed-circle targets; native category buttons retain focus/Enter/touch access and the semantic exact-value table. Escape/outside dismissal, pointer persistence, unique IDs and ordered-row/constraint snapshot resets are covered. Theme-only changes retain chart/export snapshots. Tooltip growth cannot move the ring beneath a hover pointer.

The customer-only Dark mode switch changes actual light/dark palettes and native control color-scheme. Dark remains the established default. Only an explicitly chosen validated nonsensitive preference is stored under `smartbank-customer-theme-v1`; blocked storage remains usable in memory. Customer portal modals use a restored/removed body attribute; global `.dark` and admin/tenant defaults stay unchanged. No financial/filter/signing data is persisted by this feature.

Measured checks: frozen-lock install, TypeScript, 862 tests across 19 files, zero known registry vulnerabilities in this feature dependency tree, independent pinned ML compatibility and production build pass. All six actual SQL/browser suites pass, with final affected export/theme/offline suites repeated after the last contrast correction. Exact downloads, every donut-segment midpoint, keyboard/touch/Escape/reset, theme reload/blocked storage/scope, representative text contrast >=4.5:1, mobile overflow and active signing countdown/case equality are covered. No presentation-induced command or extra export backend read occurs; two explicit simulator setup commands create the signing test case. Independent review's light-mode legacy-specificity and offline-warning findings were fixed and reproduced with computed browser contrast checks. Private ten-minute existing-owner session/generator were removed.

No SQL migration, backend endpoint, signing/cache/deadline/idempotency/budget/authority modification, ML repository/runtime update or live bank/ML/HSM connection is included. Deferred private-staging ML activation remains deferred. Feature-branch audit results do not clear default-branch dependency alerts until the existing security PR is merged and rescanned. Final checkpoint must be mirrored exactly; both required verification/build checks must succeed on that head before delivery.

## Approved-direction UX rebuild — 20 December 2026

Richard rejected the UX after approved checkpoint `0d65ac0045c6ba2814b88c87de32d4de1b4da1c6`, especially replacing the dark analytics back office. This rebuild starts directly from that checkpoint, not from the rejected completion/skeleton/hover successors. Preserve the navy/mint customer experience and original dark cards/charts/sidebar. Read `docs/production-ux-decision-brief.md`, `docs/SmartBank-AI-UX-Decision-Brief.docx` and `docs/production-ux-implementation.md` for video evidence, Nigerian/global sources, actual synthetic UI screenshots and explicit release boundaries.

Review the customer increment [organisation #25](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/25) / [mirror #15](https://github.com/MistaRichMan/smartbankai/pull/15), stacked on the approved export/theme branch (#21 / #11). Then review preserved analytics [organisation #26](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/26) / [mirror #16](https://github.com/MistaRichMan/smartbankai/pull/16), stacked on the customer increment. Keep the earlier approved dependency stack; rejected organisation #22–24 and mirror #12–14 are not dependencies and are not automatically closed, retargeted or merged. Infinity AI remains authoritative; personal repositories are mirrors. Neither main is changed.

Customer changes are draft-first explicit Ask, explicit ambiguous-recipient choice, one current task with at most three prior text-only screen-memory turns, principal reset, pending/unmount/clear-focus guards, cancellable disclosed optional browser speech, exact mobile sample balances, direct shortcuts and progressive disclosure. Existing exact exports, filters, themes, offline no-replay behavior and protected review/signing flow remain. `/app` is mobile web, not a native application.

Back-office changes retain analytics and add truthful source/read/zero/currency states, labelled sample charts, shared-query status consolidation, real three-read tenant Refresh, accessible mobile drawers and a broken-logo fallback. Successful Volume is unavailable until currency provenance is guaranteed. Demo tenant selection and existing placeholder administrative settings remain release blockers rather than invented operational functionality.

Before the isolated build-chain follow-up, measured combined UX checks passed application TypeScript, narrow new-test TypeScript, 962 tests/21 files, production browser/backend bundles and independent ML contract compatibility at `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c`. Windows tracked bytes matched after confirming checkout differences were only LF/CRLF; no contract was modified. Actual Chromium 1440/390/320px checks passed eight behavior groups plus zero uncaught errors; only three explicit `banking.intent` mutations occurred, no prepare/approve/sign/execute commands. The actual App used an excluded loopback-only synthetic transport with no database or financial adapters. This does not replace SQL integration tests or Safari/iOS/Android/accessibility audits. Current SQL-backed signing/reconciliation/cross-tenant tests have NOT been rerun on this laptop.

Preserved local `fix/ml-contract-aml-alignment` remains at `a343abed59bce42d7309b1f6a2a3045999a55afd`, divergent from this UX base. Reconcile its persisted-principal/tenant security and AML minimized-audit work separately; do not replace customer files wholesale or cherry-pick its migration squash. Retain the independent full-SHA ML baseline. No ML repository/runtime activation, SQL migration, server endpoint, approval budget/deadline, signing authority, idempotency or execution identity change is included.

Before bank deployment, connect bank-owned identity/mandates, verified account/recipient data, fee/limit policies, enrolled hardware or eligible software transaction-signature verification, authoritative payment execution/status/reconciliation, support/complaints and witnessed audit infrastructure; reconcile tenant security, remove demo tenant resolution, and complete SQL tests, supported-device/accessibility checks and bank UAT. Live bank/ML/HSM remain disconnected. Existing default-branch Dependabot alerts are not cleared by unmerged feature-branch audits.

Final review addendum: a valid automated P1 finding showed that keying the entire shell by user could reopen banking after failed logout plus authenticated session reread. Fixed on the customer PR by keeping `BankShell` stable above keyed principal-owned content, then carried forward to the analytics stack without rewriting history. Two structural tests and an actual aborted-logout/authenticated-reread Chromium regression now pass; the closed screen cannot reopen without the existing explicit completion path. Final complete candidate: application and new-test TypeScript, **964 tests across 21 files** (46 customer + 56 overview cases), browser/backend builds, unchanged independent ML contract and all nine browser behavior groups plus zero page errors pass.

Isolated follow-up `manus/build-semver-security-20261220`, stacked on analytics, pins only `semver@6` to published patched `6.3.2` with corresponding lock entries for GHSA-rfgr-cjwv-66j6 / CVE-2026-137201. Frozen install passed; fresh 20 December registry audit reports **zero known advisories at every severity** on this patched feature branch. No package.json or broad dependency upgrade. This does not clear unmerged default-branch alerts or certify undisclosed-vulnerability absence. Check the exact PR-head verification/build results in GitHub before integration; optional automated review is separate from those required gates.

Security/handoff delivery: [authoritative organisation PR #27](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/27), [personal mirror PR #17](https://github.com/MistaRichMan/smartbankai/pull/17). Final new review sequence is approved #21 → #25 → #26 → #27; mirrors #11 → #15 → #16 → #17. All are open/unmerged. Exact-head `Type-check, test, and verify ML compatibility` and `Build platform` must succeed in both repositories; GitHub check results are authoritative. No merge/closure/retargeting of the rejected PRs is implied.

## Production-hardening review — 20 December 2026

Claude Code reviewed the approved-direction stack and the wider repository. Four stacked fixes follow #27. The complete review order is approved #21 → #25 → #26 → #27 → #28 → #29 → #30 → #31; mirrors #11 → #15 → #16 → #17 → #18 → #19 → #20 → #21. Retarget each successor only after its predecessor lands. Neither main is merged by Claude; designated approvers merge.

| Organisation PR | Mirror PR | Branch | Scope |
|---|---|---|---|
| [#28](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/28) | [#18](https://github.com/MistaRichMan/smartbankai/pull/18) | `security/tenant-scope-ux-stack` | Tenant reads scoped to the session (`tenantProcedure`; platform-wide lists only through owner-only `*ForPlatform` accessors). `credit.score` has no default tenant and writes no audit without one. Deactivated accounts lose access on their next request (`assertActive`). Customer detail pins its tenant predicate. |
| [#29](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/29) | [#19](https://github.com/MistaRichMan/smartbankai/pull/19) | `fix/migration-0004-schema-drift` | The migration chain could not build the schema: four tables and about 30 columns existed only through `db:push`. `0004` reconciles it. CI now migrates a real MySQL 8 and compares every column and index with the schema in both directions, on every pull request base. |
| [#30](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/30) | [#20](https://github.com/MistaRichMan/smartbankai/pull/20) | `fix/migration-0005-scale-indexes` | Scale indexes move from an out-of-band script that created nothing on MySQL into `0005`. `0006` adds the `(tenantId, createdAt\|startedAt)` indexes that eight list reads lacked. `server/query-indexes.test.ts` fails CI for any scoped ordered read in `server/db.ts` without a serving index. |
| [#31](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/31) | [#21](https://github.com/MistaRichMan/smartbankai/pull/21) | `fix/customer-ui-hardening` | Exact money in the assistant amount parser, the signing review (`formatMoney`) and the back office (`formatOverviewMoney`). Signing deadlines judged against the server clock. `auth.me` is no longer copied to `localStorage`, and stale copies are removed. |

Decision recorded on #29: databases built with `push`, including the Manus preview, must be dropped, rebuilt with `pnpm db:migrate` and reseeded. That is an operational step for whoever holds the preview database.

Keep these invariants:

- Never edit a migration that may have been applied; add a new one. Build any database that must match production with `pnpm db:migrate`, never `push`.
- Every new tenant- or user-scoped list read needs an index whose leading columns are its equality filters followed by its sort column.
- Format money from exact digits (bigint or decimal text). `Number()` an amount only for compact chart ticks.
- Never persist user or session details in browser storage. Only validated non-sensitive preferences (theme, motion) may be stored.
- Compare server deadlines with the server clock (`shared/server-clock.ts`); the server stays the authority on expiry.

Measured on #31's head: TypeScript, 1,037 tests with the 3 database tests skipped locally, and the production build pass. CI ran the database tests unskipped on #29 and #30 (1,003 tests, zero skipped). A fresh audit on 20 December 2026 reported zero known vulnerabilities at every severity. GitHub check results on each exact head are authoritative. The SQL-backed browser smoke suites have not been rerun for #31. Live bank, ML and HSM integrations remain disconnected, and the deferred private-staging ML activation stays deferred.
