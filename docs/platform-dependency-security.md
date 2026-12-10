# Platform dependency security update

The 10 December 2026 registry audit initially reported 6 critical, 77 high, 97 moderate and 18 low findings in the developed platform lockfile. This is a registry audit of this branch, not the earlier GitHub default-branch alert count. The integration could not read the repository's Dependabot alert API (HTTP 403). Existing Dependabot upgrade PRs and public advisories were readable.

## Critical fixes

Express remains on major 4 and now resolves `proxy-addr` 2.0.8. That release fixes IPv4 spoofing through incorrectly scoped IPv4-mapped IPv6 proxy trust. The regression tests exercise the transitive implementation actually used by Express. See [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h).

Vitest moves from 2.1.9 to 4.1.12. Version 2 has no release that clears all current test-server and worker findings. The worker resolution is constrained to `tinypool` 2.2.0, beyond the patched 2.1.2 release. Vitest 4 no longer requires the older vulnerable Vite 5 test-server tree. See [Vitest arbitrary file read/execution](https://github.com/advisories/GHSA-5xrq-8626-4rwp) and [Tinypool worker-option prototype pollution](https://github.com/advisories/GHSA-85c8-ppgw-ccpr).

## Remaining dependency updates

Update the direct packages within their current major versions where possible: Express 4, Vite 7, React 19, Axios 1, MySQL2 3, tRPC 11, Zod 4, AWS SDK 3, Streamdown 1 and Tailwind 4. Drizzle ORM moves to the patched 0.45 release; Drizzle Kit stays on 0.31. No schema generation or SQL migration is performed by this dependency PR.

The package manager is pinned to pnpm 10.34.9. Move patch/override settings from the ignored `package.json.pnpm` section into `pnpm-workspace.yaml`; retain the existing Wouter 3.7.1 patch. Remove the unused `add` development package. Secure transitive resolution constraints cover sanitizer/XML parsing, diagram rendering, globbing, build tools, UUID, source maps and browser data. These constraints are visible in the workspace file and exact installed versions/integrities are recorded in the lockfile; no advisory is suppressed or waived.

`pnpm audit:security` runs a live registry audit and rejects high or critical findings. The existing required verification CI job runs it after a frozen-lock installation. Registry/network failures fail the gate rather than becoming a clean audit. A future newly disclosed advisory requires another reviewed package update.

## Validation and release order

The refreshed branch audit reports zero advisories at every severity. Verify with `pnpm install --frozen-lockfile`, `pnpm audit --json`, `pnpm audit:security`, `pnpm check`, `pnpm test`, `pnpm build`, the independent pinned ML contract check, and the SQL-backed customer browser smoke. The lockfile upgrade must not be called production approval; bank integration and other security gates remain in the architecture handoff.

The security PR is stacked on `manus/conversation-first-banking` while organisation PR #14 remains unmerged. Review only this incremental delta, then land the existing customer-experience baseline before this security update. A separate UX PR is stacked on this security branch. Both are mirrored to the personal repository; organisation repositories remain authoritative. No main branch is merged or rewritten by Manus.

GitHub alerts on main will remain open until the fixes are merged and GitHub rescans the default branch. Manus does not dismiss alerts or close other authors' Dependabot PRs. After landing, verify the Dependabot rescan and reconcile redundant version-bump PRs.
