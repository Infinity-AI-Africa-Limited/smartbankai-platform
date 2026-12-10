# Conversation-first banking implementation

SmartBank AI now has one customer experience across `/banking/*` and `/app/*`, backed by a shared `banking` tRPC router and durable SQL workflow. The bank's operations portal can inspect the same cases and evidence at `/tenant/approval-cases`. Operations visibility does not confer customer-signing authority.

This release is an interactive, disconnected-bank implementation. It uses labelled sample account data and simulated approval/settlement adapters in development. Production always returns `disconnected`, even when `SMARTBANK_EXPERIENCE_MODE=sandbox` is set. It cannot move real money.

## Customer journeys

The home screen prioritises Ask SmartBank, with conventional Transfer, Activity and Help navigation. Bounded task routing produces approved transfer forms and evidence cards. “Send ₦25,000 to Ada” requires choosing between Ada Obi and Ada Eze; an unknown beneficiary is never invented. Unsupported timing requires explicit clarification and an immediate-transfer acknowledgement. Negative, negated and foreign-currency requests do not become Naira proposals.

The conventional transfer form works without the assistant. The server computes amount, fee and total in exact minor units and resolves the account and beneficiary from its own catalogue. The review locks the beneficiary, masked account, source account, amount, fee, narration and timing. Changing details requires a new case.

The customer explicitly checks the review, selects an eligible authorisation method, completes a clearly labelled simulated approval, then separately confirms simulated dispatch. Hardware and enrolled mobile signing profiles meet the same demonstration policy. A login OTP cannot satisfy the transaction-binding/phishing-resistance requirement. These profiles are not evidence of real key enrolment or bank signature verification.

Optional voice uses the browser's speech service only after disclosure and a press-and-hold action. A transcript stays editable and is never auto-submitted. Unsupported browsers retain the typed flow. Audio may be processed by the browser vendor; a bank-controlled transcription integration and privacy approval remain required before UAT. No voice or PIN/OTP is used as approval evidence.

Sample spending explanations include underlying sample statement rows, their date range and limitations. Credit and security cards make no loan decision or fraud finding. Live cards, lending, bill payment and support integrations are unavailable rather than replaced with fake success.

## Backend boundaries

`server/banking/intents.ts` has no proof verifier, payment adapter, signing key or execution handle. It is a deterministic bounded router, not a newly deployed language model. The existing `server/mlGateway.ts` remains the only supported model-service client; it is not bypassed. The preview reports that live ML advice is not connected. A later model-assisted parser must produce the same bounded draft, never invoke command procedures or turn free-form model text into bank authority.

`server/banking/policy.ts` derives tenant, user and person scope from the authenticated server principal. No customer mutation accepts tenant/customer authority from the browser. The current `person:<userId>` mapping and per-user fixture accounts are development constructs. A bank-controlled customer/mandate directory must replace them before live use. Inactive and unlinked profiles fail closed. Read-only bank operations requires an authorised operations role and stays within the principal's tenant.

`server/banking/workflow.ts` owns review, attempts, accepted evidence and execution as separate records in the case projection. It uses optimistic version checks inside a per-principal SQL lock. It never treats a chat message as approval. The current personal-payment policy requires one distinct person. The schema can represent multiple approvals, but corporate dual-person/maker-checker enrolment, mandate administration and a second approver's task assignment are NOT implemented. Do not advertise a production dual-authorisation or HSM-enforced control from this preview.

## Atomic state and evidence

`MySqlWorkflowStore` has no process-memory fallback. A SQL transaction acquires the durable `tenant:user` lock, then locks the case. It commits case state, canonical evidence/outbox events, idempotency outcome and scope budgets together. Different pods using the same database therefore cannot independently accept competing transitions for that principal. Denied fallback/proof decisions are committed as normal outcomes before returning an error, so they are not rolled back with the rejection.

A request key is scoped to its authenticated principal and bound to a domain-separated content fingerprint. Exact repeats return current case state without repeating the transition. Reusing a key for different input is rejected. The UI retains keys for the same command payload, including retries after an uncertain response. CAS version conflicts require a refresh.

`integrity.ts` binds the proposal to its envelope, policy digest, case deadline and stable execution identity. It binds every attempt and accepted approval to its event evidence. The independent dispatch gate checks projection integrity, the previous canonical evidence stream, current policy version/limit, distinct-person count, accepted-attempt binding, credential properties, expiry and non-dispatched state. A fabricated `approved` JSON projection or extended approval lifetime cannot pass without corresponding evidence. This detects projection corruption; a privileged actor able to rewrite both the database state and all local evidence can still recompute hashes until external witnessing is integrated.

Challenge expiry never resets case lifetime. A method switch serially supersedes the old challenge, creates a new nonce/generation and preserves accepted evidence and failure/switch budgets. Late proof is rejected. Failure budgets survive creating a new case and crossing a rate window; no self-service recovery/reset endpoint exists. Bank-owned recovery is a separate integration requirement. Expired accepted evidence transitions to an explicit expired/new-review outcome rather than leaving a misleading usable approval.

Operations inspection reads the case and evidence with current locking reads in one transaction. This prevents a concurrent legitimate write from appearing as chain corruption. Mutation evidence and idempotency lookups also use current locking reads after acquiring their scope lock, avoiding a stale MVCC snapshot after waiting behind another writer on MySQL/TiDB. These locks are brief; no signing operation or external service call occurs during operations inspection.

## Unknown outcomes and recovery

Dispatch first persists `outcome_unknown` with the stable execution identity and evidence. Only then can the adapter be called. A timeout or crash does not become a failed payment, a success receipt, a fresh dispatch ID or an automatic reversal. Repeating the dispatch command does not call the adapter again. Reconciliation queries the original identity; replaying a reconciliation command does not create unbudgeted status lookups.

The development simulator persists receipts separately in `banking_sandbox_receipts`, keyed by the same execution ID and immutable-envelope digest. Lost-response testing commits the simulator receipt but withholds its response. After reload, the case remains unresolved until an explicit status check finds that receipt.

An interruption before the simulator writes a receipt cannot be repaired by status lookup alone. An explicitly labelled, simulator-only recovery action can idempotently ensure that receipt using the SAME identity. This is not a live-bank retry mechanism. A real bank adapter must provide contract-tested idempotency and authoritative status/settlement semantics. An unresolved live outcome stays unresolved until bank reconciliation establishes what happened.

## Audit and transport profile

`audit.ts` uses RFC 8785 JSON canonicalisation, UTF-8, SHA-256 and domain separation. Minor-unit amounts, sequences and Merkle sizes are strings. Invalid/lossy JSON values and lone Unicode surrogates are rejected. Streams are case-scoped and serialised in the same transaction as business state. Each canonical event includes its predecessor hash. An ordered RFC 9162 Merkle root uses `0x00` leaves, `0x01` internal nodes and the exact unbalanced-tree algorithm.

An ES256 JWS checkpoint interface accepts an external signer's standard JOSE signing input and 64-byte R||S result. It does not create application signing keys or pretend that an HSM is connected. The operations UI reports `not_witnessed`. Outbox export workers, immutable/WORM storage, independently witnessed checkpoints, collector receipts, clock assurance, cross-region persistence, retention/holds and disaster-recovery verification remain required. `exportedAt` remains empty until a real collector acknowledges export; no export is silently simulated.

`transport.ts` is a tested RFC 8705-style certificate-bound OAuth verification port. It verifies issuer/audience, ES256 signature, required claims, maximum age, intended workload, exact scope and `cnf.x5t#S256` against a verified TLS peer certificate. It returns a token-ID hash and certificate thumbprint, not a raw bearer token. The certificate must come from authenticated TLS or independently verified gateway attestation, not a client header. This helper is NOT a deployed mTLS terminator or OAuth token-exchange service. Bank PKI, revocation, short-lived exchange, service isolation, HSM quorum and legacy-core gateways must be integrated outside the advisory trust domain.

## Database migration and rollout

`drizzle/0003_conversation_banking.sql` adds five tables and two indexes; it drops/changes no existing banking data. It was generated from the five new Drizzle table exports in isolation and registered as a custom migration because earlier snapshots have unrelated legacy schema drift. The resulting snapshot adds only these table definitions to the previous snapshot. The legacy drift is deliberately not repaired or auto-applied by this feature.

The reviewed additive SQL has been applied to the Manus preview database. Bank environments must apply it through their normal migration ledger, backup and approval process. Existing tables must not be recreated blindly. Rollback the application/feature routes while retaining case, command, receipt and evidence tables for reconciliation and audit; do not delete audit data as rollback. Production remains disconnected until the bank integration boundary is separately implemented and approved.

The branch starts at platform preview/P0 commit `bca1f5bd4be0ab17d9f72e88bdcd1f4ab485c85a`, which already contains 18 commits beyond authoritative organisation main `084e66dd6ad3574554882066982c177d7c349ed6`. Review this feature's delta against `bca1f5b`; a PR against main also includes the prior unmerged baseline. The organisation repository is authoritative; the personal repository is a mirror. Neither main branch is merged or rewritten by this implementation.

## ML compatibility correction

The previous CI supplied the platform contract itself as `ML_CONTRACT_PATH`, so it did not independently test the companion repository. The prior pin `77c3adc` is the organisation ML main commit, but that revision does not contain the contract file. The exact matching contract is on organisation branch `manus/ml-contract-v1` at `1d025e6ba4585b832e919dc24ba3cb7ffe295a5c`:

- [Authoritative contract revision](https://github.com/Infinity-AI-Africa-Limited/smartbankAI-ml/tree/1d025e6ba4585b832e919dc24ba3cb7ffe295a5c)
- [Authoritative platform repository](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform)
- [Personal platform mirror](https://github.com/MistaRichMan/smartbankai)

The platform manifest now pins that full immutable SHA. CI checks out the organisation companion repository at that SHA and compares the files byte-for-byte; self-comparison is rejected. This changes neither the ML repository nor its deployed runtime. Claude must review/land the existing companion contract work in the appropriate order. A private ML repository requires the repository secret `ML_CONTRACT_READ_TOKEN`, ideally a least-privilege GitHub App token with contents-read access; the default platform token may not read a different private repository. No broad PAT is copied into CI by this feature.

## Verification and hardening handoff

The baseline had 36 passing tests. The implementation currently has 101 passing tests across five files, covering existing functionality plus exact money conversion, scope/role restrictions, canonical bytes, Merkle/JWS verification, mTLS certificate binding, immutable projections, fallback races, stale proof, failure budgets, expiry, idempotency, single dispatch, uncertain outcomes, explicit simulator recovery and atomic audit failure.

`pnpm check` and the production build are required. For the compatibility check, supply the independent pinned checkout via `ML_CONTRACT_PATH` and its verified full SHA via `ML_CONTRACT_REVISION`; do not point it at the platform contract.

`scripts/smoke-banking.py` runs against localhost only with an authorised developer's private short-lived preview-session cookie file. It drives the actual React/tRPC/SQL path: beneficiary ambiguity, review, hardware-to-software switch, simulated authorisation, lost response, reload, reconciliation, operations evidence, shared mobile case access and horizontal-overflow checks. It never inserts test data through a database administration tool and never submits a real bank transaction. Microphone permission/audio capture was not exercised by that headless test.

Claude's release gate is bank integration and security hardening, not a visual redesign: customer/mandate identity; real enrolled transaction-signature verification; authoritative accounts/payees, balances/reservations and limits; fraud/compliance checks; second-person workflows where required; physically separate execution/HSM and mTLS/OAuth exchange; contract-tested legacy-core idempotency/status adapters; witnessed audit export; retention; recovery; notification; private networking; penetration/load/chaos tests; accessibility and supported-browser voice/privacy review; bank UAT and model-risk approval. This preview alone is not production-ready banking.

## Dedicated dependency remediation

The separate `manus/platform-dependency-security` branch updates the developed lockfile and tests the actual Express proxy-address dependency. The 10 December registry baseline had 198 findings, including 6 critical; the updated lockfile reports zero at every severity. See `../platform-dependency-security.md` for advisories and resolution controls. Frozen-lock installation, 103 tests, TypeScript, build, independent pinned ML compatibility and the SQL-backed desktop/mobile customer smoke pass. CI now fails on high/critical registry findings and also runs on the stacked review branches. The older Builder JSX-location plugin peer declaration remains, with the actual Vite 7 build and smoke validated.

The security PR is based on the still-unmerged customer-experience branch so its delta stays reviewable. Land organisation PR #14 first, then retarget and land the security PR. GitHub default-branch alerts need a merge and Dependabot rescan; no alerts are dismissed and no unrelated Dependabot PR is closed. The integration cannot read the alert API. This package audit does not replace the bank security and UAT gates above.

## Read-only Activity and signing guidance increment

The separate `manus/transaction-filter-token-guidance` branch adds Activity's bounded natural-language filter and numbered hardware/mobile fallback guidance. Read `../customer-filter-token-guidance.md` for grammar, source coverage, exact amount/date semantics, accessibility and checks. Filtering uses only the existing protected sample/case reads and cannot invoke payment commands. The assistant's search recognition is terminal before transfer keywords. Token selection follows the current attempt on reopening; an explicit replacement command preserves the existing server controls and case identity.

Review the customer-experience PR #14, security PR #15, then the UX PR stacked on security. Retarget successors only after predecessors land and rerun CI. No SQL migration or retained ML runtime change belongs to the UX increment.
