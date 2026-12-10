# SmartBank AI prototype completion

SmartBank AI now has connected internal customer, tenant-operations and owner workflows on one application backend. Retail web (`/banking/*`) and mobile web (`/app/*`) share the same customer components and APIs. The mobile experience is responsive web, not a native installed application.

This release addresses the 16 capability groups identified in the source audit. Bank execution, real identity verification, external delivery and model activation remain separate release gates. Historical migration metadata drift also remains a documented engineering task; this release does not claim a clean replay of the entire old migration chain.

## Gap-to-implementation matrix

| # | Missing aspect identified before implementation | Implemented prototype behavior | Main evidence and remaining boundary |
|---|---|---|---|
| 1 | Consistent access and tenant control | Active-principal checks; owner-only global administration; server-derived tenant staff scope; resource ownership; restricted analyst actions | Legacy authorization tests and real-SQL multi-principal checks. Production identity/MFA and bank entitlement policy remain external. |
| 2 | Accurate, minimal browser contracts | Explicit operations DTOs, masked identifiers, corrected transaction/channel fields, minimized auth response; no full principal in localStorage | DTO/privacy tests. Existing stored personal data is not deleted or overwritten. |
| 3 | Honest provenance and advisory states | SQL-derived counts and coverage, unavailable telemetry, disconnected integrations; no random fallback credit decisions or generic LLM fallback | Empty/failure/contract tests. Stored enabled configuration is not runtime activation. |
| 4 | Additive persistence and measurable regression gates | Nine new servicing tables, read-only schema prerequisite check, explicit test-file typecheck, disposable SQL CI and retained browser suites | Preview upgrade applied additively after preflight. Full historical migration-chain reconciliation is still open; see migration instructions below. |
| 5 | Owned account, profile and beneficiary directory | Explicit idempotent synthetic directory initialization; two account fixtures and four approved payees; suffix-only unverified drafts | SQL ownership/idempotency tests. New drafts never enter the executable payee catalogue. Activity remains an unassigned illustrative statement. |
| 6 | Tenant and membership lifecycle | Transactional provisioning with eight disabled agents, reasoned tenant updates, membership assignment/activation, optimistic timestamps, self-lockout/last-owner protection | Legacy transaction tests and SQL version/stale-actor checks. Unique slug prevents duplicate tenant creation; this is not an external invitation/enrollment system. |
| 7 | Human review queues | Durable fraud, AML and credit review requests, assignment, investigation, escalation, review and closure with actor/reason/version history | Scoped state-machine and SQL concurrency/replay tests. No fraud block, lending decision or regulatory disposition. |
| 8 | Customer-to-operations support | Reviewed customer support summary, explicit consent, durable internal reference, shared thread, tenant staff reply and customer inbox | SQL and cross-portal browser checks. No bank ticket, dispute, reversal or emergency response is delivered. Tenantless owner preview support remains owned-preview scope, not a real tenant queue. |
| 9 | Saved configuration and readiness | Versioned internal review/escalation thresholds and in-app setting, reload/conflict behavior, capability/readiness inventory | SQL persistence/conflict tests. Thresholds are inert; unsupported deployment/security/activation controls remain unavailable. |
| 10 | Useful audit and report downloads | Scoped searchable servicing events, minimized general audit exports, persisted bounded report snapshot with source/coverage/time/digest, actual CSV/JSON; existing approval evidence download | Artifact/export tests. No regulator filing, collector acknowledgement, external witness or WORM guarantee. |
| 11 | Complete finite navigation and mobile access | Services index, profile navigation, unknown-route recovery, titles/heading focus, desktop Ask shortcut, safe-area spacing and larger input/touch targets | Mobile/keyboard browser checks. No native packaging, cold-offline guarantee or bank API service-worker caching. |
| 12 | Ask continuity and relevant explanations | Persistent launcher, bounded session follow-ups, reset/cancel, recognized-instruction description reconstructed from locked proposal fields, fee/balance/period clarification | Customer intent/UI tests. Raw conversation is not durably stored; signing canonical data is unchanged. |
| 13 | Bill preparation journey | Fixed sample bills, synthetic reference validation, funding-account choice, review/correction/cancel, explicit unavailable bank authorization ending | Customer helper and browser tests. No bill execution, settlement or paid receipt. |
| 14 | Durable in-app inbox | Recipient-scoped committed notifications, latest-window unread count, mark-read and related record navigation; retail support audience separated from staff notices | SQL recipient/isolation tests. SMS, email and push providers are not connected. |
| 15 | Card, loan and savings continuations | Masked synthetic card/request review; disclosed affordability assumptions; exact session-only savings calculation and adviser-request preparation | Arithmetic/schema/UI tests. No card freeze, credit offer, product opening, mandate or deduction. |
| 16 | Stable invoice ledger | Exact NGN draft invoices, tenant/month uniqueness, reviewed issue/cancel/manual sample settlement, bounded totals and CSV | Real-SQL lifecycle/uniqueness tests. No collection, tax compliance, realized revenue or bank reconciliation claim. |

## Shared backend and authority

New services mount at `appRouter.servicing`. `shared/servicing.ts` defines strict, bounded contracts. The backend separates request state, immutable application events, recipient notifications, versioned settings and invoices. Mutations use a tenant servicing lock, current persisted membership checks, optimistic versions and canonical payload-bound UUID idempotency keys. State, event, notifications and saved command result commit together.

An exact retry returns the original durable result, which can be older than the current record. Clients refetch rather than replacing newer state with an old replay snapshot. Retail support uses an explicit customer audience so owner/staff preview cannot accidentally fetch other customers' records into the retail experience. Support event messages are customer-visible; they are not private investigator notes.

Authentication boundaries fence content by user, role, tenant, activity and a scope epoch. Sensitive queries are cancelled/removed and subtrees reset before a new scope is displayed. Non-owner servicing reads, new writes and exact-key replays reject suspended or inactive tenants. Owner lifecycle administration remains separately authorized.

Uncertain support replies and operations updates retain the exact payload, version and key in bounded, scope-owned memory through same-scope navigation. A full reload, sign-out or authentication-boundary change clears that memory. Operations create-key history also ends when its form unmounts. Inspect persisted server records before preparing a replacement after such a reset; cross-reload command recovery is not implemented. Validation failures permit explicit correction and renewed review; unknown outcomes do not silently become a new command.

Bounded support-text checks reject common accidental PIN, OTP, password and full-identifier disclosures. They are not comprehensive data-loss prevention. Use only synthetic, non-sensitive descriptions in the prototype.

The existing banking signing and execution boundary is preserved. New directory drafts, internal review statuses, settings, notifications and invoices cannot authorize or dispatch payments. Existing immutable review envelopes, approval/dispatch separation, stable execution identity, deadlines, budgets, proof rules, unknown-outcome reconciliation and tamper-evident banking evidence remain under the original workflow. Hardware/software signing remain simulated until approved bank adapters exist.

The ML baseline and pinned contract are retained. No model training, orchestrator activation, service-secret changes or companion ML repository changes are part of this release.

## Migration and rollback

`drizzle/0004_internal_servicing.sql` contains nine new `servicing_*` tables and four indexes. There are no existing-table alterations or drops. The preview database received this additive SQL only after structural inventory showed no missing prerequisites, duplicate tenant-agent groups or orphan user memberships. Existing banking records were not reseeded or reassigned.

The generator encountered pre-existing `credit_applications` snapshot drift. A disposable drift-neutral generation baseline was used to generate only the additive tables. Every old table entry in the new snapshot was restored exactly from `0003`; earlier migrations and snapshots were left unchanged. Consequently the next ordinary generation can still raise the legacy drift prompt. Resolve that as a separate reviewed migration task; never accept unrelated renames automatically.

For an existing environment, take an approved backup, run `node scripts/check-schema-prerequisites.mjs`, inspect the exact migration and inventory, then apply only reviewed missing additive statements through the authorized deployment process. Do not run `drizzle-kit push --force` on preview, bank UAT or production. Do not replay the old migration ledger blindly, and do not insert ledger acknowledgements without inspecting that environment's migration bookkeeping.

CI uses `drizzle-kit push --force` only against a new disposable MySQL database to exercise the current schema and SQL integration harness. This is a fresh-schema test, not proof that all historical migrations replay cleanly or that every bank upgrade path is verified.

For application rollback, revert the application release and retain the additive tables and their records. Do not drop the tables as an automatic rollback action. Any destructive data removal requires a separate approved backup/retention plan. No existing banking column or payment evidence migration is required to roll back this feature.

## Validation commands

```bash
pnpm install --frozen-lockfile
pnpm check
pnpm check:tests
pnpm test
pnpm test:sql
pnpm audit:security
ML_CONTRACT_PATH=/path/to/independently-checked/ml-orchestrator.v1.openapi.yaml \
ML_CONTRACT_REVISION=1d025e6ba4585b832e919dc24ba3cb7ffe295a5c pnpm contract:ml
pnpm build
```

The normal unit command includes operations rendered-component tests. The SQL command requires a database and fails if it is missing; it does not silently substitute memory. It provisions uniquely labeled synthetic principals and tenants, tests authorization/concurrency/replay/rollback, and cleans only those fixtures.

Browser regression scripts require an explicitly supplied private, short-lived synthetic session file. `scripts/test-servicing-sql.ts prepare-browser` creates fixtures with mode-0600 session metadata outside the repository. The `refresh-browser` phase verifies fixture identities before minting another ten-minute session; `cleanup-browser` verifies all tenant/user identities before removing fixture records and locks. Never commit or attach these private files.

## Measured release evidence

Validated on 10 December 2026 against the integrated implementation, before the documentation-only handoff commits:

| Gate | Measured result |
|---|---|
| Frozen dependency install | Passed with pnpm 10.34.9 |
| Application and test TypeScript | `pnpm check` and `pnpm check:tests` passed; operations rendered tests and the SQL harness are included |
| Unit/component regression | 1,501 tests passed across 34 files |
| Real SQL integration | All ten check groups passed, including cross-tenant denial, current persisted actor/lifecycle checks, atomic rollback, concurrent one-winner updates, exact replay, recipient/audience separation and invoice exactness |
| Dependency audit | `pnpm audit:security`: no known vulnerabilities found in this branch's dependency tree |
| ML compatibility | Independent contract bytes and revision `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c` passed; no ML runtime activation |
| Production build | Passed; the existing large-chunk warning remains |
| Retained banking browser regressions | All six suites passed against the current application source |
| New cross-portal browser regression | Passed all eight check groups with no uncaught page errors and no banking mutations |
| Independent focused re-review | No material remaining defect in the eight remediated findings; 124 focused tests passed across five files |
| Test cleanup | Validated synthetic tenants/users/records/locks and private ten-minute session exports removed; no private fixture file committed |

The retained scripts are `smoke-banking.py`, `smoke-banking-ux.py`, `smoke-banking-activity-export.py`, `smoke-banking-spending-refinements.py`, `smoke-banking-offline-search-donut.py` and `smoke-banking-exports-theme-tooltips.py`. They cover signing/fallback/expiry/reconciliation, exact CSV/PDF, filtering/charts/tooltips, offline/sign-out, customer theme and mobile layout. Their batch/merchant assertions were adjusted only to account for valid additional servicing queries and repeated transaction-detail labels.

The new `scripts/smoke-platform-completion.py` exercised actual SQL-backed customer/staff/owner sessions without API mocks. It verified owned directories and durable non-executable drafts; reviewed support consent, staff reply, customer reload and mark-read; direct API and route denials; versioned settings and analyst restrictions; actual report JSON/CSV with a recomputed SHA-256 digest; and exact invoice draft → issue → sample settlement with filtered CSV. It also verified unavailable bill/card/loan endings, the session-only savings calculation/reset, and customer/staff/owner layouts at 390px and 320px without page/main overflow. Final desktop and mobile screenshots were visually inspected. Test locator corrections did not change application code.

GitHub delivery requires all three CI jobs to succeed on the same checkpoint head in both repositories: **Type-check, test, and verify ML compatibility**, **Build platform**, and **Isolated SQL ownership and servicing integration**. The SQL CI job provisions disposable MySQL 8.4; local SQL evidence uses the preview database's validated synthetic fixtures. Check the linked PRs for the exact delivered head and CI status. Registry audit results on a feature branch do not clear default-branch alerts until the security changes are merged and rescanned.

## GitHub review delivery

The [authoritative organisation PR #22](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/22) is mirrored by [personal PR #12](https://github.com/MistaRichMan/smartbankai/pull/12). Both use `manus/platform-prototype-completion` and base `manus/customer-exports-theme-tooltips`, following organisation PR #21 / mirror #11. No main merge is part of this task.

Organisation review order is #14 → #15 → #16 → #17 → #18 → #19 → #20 → #21 → #22. The corresponding personal mirror order is #4 → #5 → #6 → #7 → #8 → #9 → #10 → #11 → #12. Claude should review predecessors first and retarget a successor only after its predecessor lands. The final managed checkpoint is mirrored to both PRs before exact-head CI verification.

## Remaining live-release dependencies

A design-partner bank must supply approved identity/account entitlements, core-banking and payment/biller adapters, bank-controlled signing/HSM or approved software-token integration, issuer servicing, lending/savings products and their disclosures. Support needs staffed CRM ownership and verified channels. Notifications need approved providers, consent and delivery acknowledgements.

Private deployment still needs workload identity/mTLS, secret rotation, rate limits, retention/deletion policy, external immutable audit collection, monitoring, backup/restore and disaster-recovery evidence, security testing and bank UAT. Native application distribution and device-bound signing are separate projects.

Model activation remains gated by the existing staging artifact/model-loaded checks, internal orchestrator credentials, immutable audit-path verification, UAT/DPA, authorized data and independent model-risk approval. Synthetic behavior does not establish model accuracy or regulatory readiness.
