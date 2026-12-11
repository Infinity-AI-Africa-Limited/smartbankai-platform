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

The current role model includes **platform owner**, **tenant admin**, **analyst**, **customer (`user`)**, and the existing compatibility **admin** role. Authorization depends on active persisted membership and server-checked tenant/resource scope, not the visible portal alone. `/app/*` is responsive mobile web; no native installed application is delivered.

The Nigerian-bank-oriented schema supports NGN, customer records, identity fields and review workflows. Older seed counts are historical examples, not present-tense coverage guarantees. Current operations views disclose SQL counts and coverage, mask identifiers, and distinguish synthetic fixtures from disconnected bank or model data. New owned customer directories are explicitly initialized synthetic copies; their balances are not live or debited by simulator transfers.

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

## Integrated platform prototype completion — 10 December 2026

Read `docs/platform-prototype-completion.md` for the 16 audit gaps, implementation matrix, measured evidence, migration/rollback instructions and live-release dependencies. This work is on `manus/platform-prototype-completion`, stacked on the developed `manus/customer-exports-theme-tooltips` baseline `0d65ac0045c6ba2814b88c87de32d4de1b4da1c6`, not the older main. The organisation remains authoritative; the personal repository is a mirror. Do not merge or retarget the stack out of order.

The integrated prototype now shares `appRouter.servicing` across customer retail/mobile web, tenant operations and owner administration. Nine additive SQL tables persist owned synthetic directories, non-executable beneficiary drafts, internal support/review requests, optimistic versions, payload-bound idempotent commands, application events, recipient notifications, inert settings and exact NGN prototype invoices. Reports persist bounded source/coverage/time/digest snapshots and download real allowlisted CSV/JSON. Owner tenant/membership administration is transactional with reasoned lifecycle changes, optimistic timestamps, last-owner protection and self-lockout prevention. Eight agents are provisioned disabled; an enabled stored flag never claims a loaded model or running service.

Authorization checks active persisted actors and tenant/resource ownership. Non-owner reads, new writes and identical-key replays reject suspended/inactive tenants before command lookup. Retail support and inbox use an explicit customer audience, even during staff/owner previews. Auth-scope/epoch fences clear sensitive query/local state and reject late callbacks. Support messages are customer-visible, not private notes. The bounded secret/identifier checks reduce accidental disclosures; they are not comprehensive DLP.

Unknown support/operations updates preserve the original payload, version and key in bounded scope-owned memory through same-scope navigation. Full reload, sign-out or an auth-boundary change clears that memory; create-key history also ends when its form unmounts. Inspect server records before preparing a replacement after those resets. Only definite validation rejection permits explicit correction/new review; an uncertain outcome cannot silently become a new command.

New customer journeys include a services directory, profile/account provenance, draft payees, reviewed consent-based support, durable inbox, transaction details/help, desktop Ask continuity, bill preparation, card/loan handoff reviews and exact session-only savings planning. All disconnected endings explicitly state no bank action. `/app/*` remains responsive mobile web, not a native app. New internal reviews, invoices and settings have no payment execution authority. Protected banking workflow/store/integrity/audit/policy/adapter/router/transport modules and the ML gateway/contracts are unchanged; deterministic intent guidance was extended without changing signing canonical data.

Migration `drizzle/0004_internal_servicing.sql` was inspected and applied to preview after a read-only prerequisite/duplicate/orphan preflight. It adds nine tables and four indexes, with no old-table ALTER/DROP. Every old snapshot table entry remains identical to `0003`. Pre-existing `credit_applications` metadata drift is NOT reconciled. Do not run blind migration replay or `drizzle-kit push --force` against preview/bank data. The force-push in CI is only for a fresh disposable MySQL 8.4 database. Roll back application code while retaining additive tables/data; destructive cleanup needs its own approved plan.

Measured integrated gates: frozen install, application/test TypeScript, 1,501 tests across 34 files, all ten real-SQL check groups, no known registry vulnerabilities, independent pinned ML-contract check and production build passed. All six retained banking browser suites and the new actual cross-portal browser suite passed. The latter verified consent/support/reply/inbox persistence, direct wrong-tenant/customer/role denial, settings, real report downloads/digest, invoice v1→v2→v3 and exact CSV, disconnected bill/card/loan endings, savings/reset and 390px/320px layouts with zero page errors and zero banking mutations. Independent backend/UI findings were remediated; final focused read-only review found no material remaining issue in those eight findings and passed 124 focused tests. Final screenshots were inspected. Private synthetic fixture records/locks and ten-minute session files were removed.

Production release still needs bank identity/MFA/entitlements, live core/payment/biller/issuer/product adapters, bank-controlled hardware or approved software signing, provider delivery/CRM, private workload identity/mTLS, retention, immutable external audit collection, rate limits, monitoring, tested backup/restore/DR, security/load/chaos tests, bank UAT and native distribution if required. Retain the ML baseline. Existing private-staging artifact/model-loaded/orchestrator-secret/audit-path/model-risk gates remain deferred; no companion ML repository changes are included. GitHub delivery is gated on verification/build/isolated-SQL CI succeeding on the exact final mirrored checkpoint head.

Prototype-completion review delivery: [authoritative organisation PR #22](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/22), [personal mirror PR #12](https://github.com/MistaRichMan/smartbankai/pull/12). Both are open on `manus/platform-prototype-completion`, based on `manus/customer-exports-theme-tooltips`. Organisation review order is #14 → #15 → #16 → #17 → #18 → #19 → #20 → #21 → #22; corresponding mirrors #4 → #5 → #6 → #7 → #8 → #9 → #10 → #11 → #12. Retarget only after each predecessor lands. Final managed checkpoint must be pushed to both heads, followed by exact-head verification of all three CI jobs; consult the PR checks for the delivered SHA. Main remains unchanged.

## Dashboard transaction loading and interaction — 11 December 2026

Two small stacked increments extend the developed prototype, not older main: [organisation skeleton PR #23](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/23) / [mirror #13](https://github.com/MistaRichMan/smartbankai/pull/13), then [organisation hover/focus PR #24](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/24) / [mirror #14](https://github.com/MistaRichMan/smartbankai/pull/14). Review order continues #22 → #23 → #24 (mirrors #12 → #13 → #14). Skeletons are based on `manus/platform-prototype-completion`; hover is based on `manus/dashboard-transaction-skeletons`. Retarget only after predecessors land. The organisation remains authoritative and neither main was merged.

The shared retail/mobile-web Recent activity panel shows three decorative, theme-aware skeleton rows only during an online cold dashboard/home bootstrap that is pending and fetching with no data or error. Offline, error, non-home and cached-data states are excluded. Its named busy region has no duplicate live status, fabricated merchant/amount or action. The existing workspace announcement remains accessible but is visually hidden when the local skeleton replaces the redundant block. Shimmer runs three times at 1.6 seconds (4.8 seconds total), then stays static; OS and existing application reduced-motion preferences disable it immediately.

Only compact dashboard rows gain a pointer-inert 6% mint overlay and 1px icon lift, with 140ms opacity/transform transitions gated on fine-hover pointers and both motion policies. Row geometry is unchanged. Immediate keyboard focus uses matching selector specificity so active hover cannot retain icon movement or transitions. The existing Details & help summary retains its visible ring, Enter toggle and native touch behavior. Rows are not buttons; full history, exports, filters, donut calculations and signing controls are unchanged.

Measured final checks: application/test TypeScript, 1,516 tests across 36 files and production build passed; the 15 loading/hover tests passed again after stronger focus-specificity assertions. The existing build chunk advisory remains. Actual real-bootstrap browser checks passed at 1440px dark, 390px light/OS reduced motion, and 320px dark/application preference changes. Finite shimmer, real row arrival, unchanged geometry, immediate focus reset/outline, details open/close, genuine touch-only interaction, cold offline/failure and non-home exclusion passed with zero page errors/banking mutations. The harness waits for actual tRPC batch interception rather than assuming visible loading means interception is complete. Retained actual export/theme/timer and offline/search/donut suites passed, including all matching download rows and no extra export reads. The first increment also passed ten real-SQL groups and a zero-known-vulnerability feature-branch audit. Fresh desktop/mobile screenshots were inspected; guarded synthetic records/locks and private sessions were removed.

No dependency, backend endpoint, SQL schema/migration, protected signing authority/deadline/budget, ML repository/runtime or live-bank/HSM connection change is included. AI remains advisory-only; `/app/*` is mobile web, not new native distribution. Retain the ML baseline and deferred private-staging/production gates. Feature-branch audits do not clear old default-branch alerts until security predecessors merge and GitHub rescans. Before delivery, mirror the managed checkpoint exactly onto both hover PR heads and require verification/build/isolated-SQL CI on that exact head; verify skeleton CI on its unchanged head in both repositories as well.
