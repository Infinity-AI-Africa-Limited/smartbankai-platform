# Signing guidance motion control

Every customer ReviewPanel now exposes a labelled, keyboard-accessible “Guidance motion” selector. “Use device setting” retains the short guidance transitions only when the device allows them. “Reduce motion (no animations)” disables nonessential review animations and transitions immediately. The device reduced-motion setting is always the minimum; selecting the device option cannot override it.

## Presentation-only preference

The effective preference is applied to the review panel, including active and replacement signing guidance. Reduced motion immediately settles opacity and transforms, so content remains visible and interactive rather than frozen halfway through an animation. Keyboard-originated guidance remains instant. The spending chart is deterministic and nonanimated in both modes.

Only `smartbank-guidance-motion-v1`, containing `system` or `reduce`, is saved in this browser. No challenge, credential, account, proof, approval state, deadline or execution identity is stored by this feature. The preference survives route changes and reloads where storage is available. Device changes and same-origin storage events update the UI. Invalid stored values fall back to the device setting; unavailable device-motion detection is conservative.

Storage access, read and write failures do not prevent selecting reduced motion for the mounted panel. The UI states that a blocked-storage choice may not survive reload. The actual blocked-storage browser test also exposed an existing unguarded optional `manus-runtime-user-info` metadata write in `useAuth`. That write now occurs in a guarded effect instead of render; authentication remains derived only from the unchanged server `auth.me` response. No permission or authentication bypass is added.

## Signing behavior stays authoritative

The selector is outside the keyed guidance region and does not remount signing state. It does not change the expiry interval, state updates, read cancellation, monotonic cache updates, awaited authoritative invalidation or command payloads. Fallback still requires explicit challenge replacement, retains failure/switch budgets and the case deadline, and rejects login OTP signing. Motion settings cannot approve or confirm a transfer, extend an attempt or pause the case lifetime. Unknown outcomes still require reconciliation with the existing execution identity.

## Tests and delivery

`shared/motion-preference.ts` has pure tests for device precedence, unknown values, round-trip persistence, blocked storage acquisition, read failures and quota failures. The extended localhost-only `scripts/smoke-banking-ux.py` exercises the actual SQL-backed fallback in both directions, explicit keyboard selection, immediate visible/no-transition guidance, continuing countdown, device precedence, reload and mobile-route persistence, storage blocking, replacement limits, unknown-outcome reconciliation and focused-control expiry. It uses only a private short-lived session for the existing active preview owner.

This increment is on `manus/guidance-motion-control`, stacked on `manus/activity-export-spending`. Read the earlier CSV/chart handoff and retain all review dependencies. No SQL migration, ML runtime change, live-bank connection or main merge is included.

Measured checks: 380 tests across 11 files, TypeScript, zero-advisory registry audit, pinned independent ML-contract comparison and production build passed. The extended actual SQL-backed motion/fallback browser suite passed with keyboard selection, reload/mobile persistence, continuing countdown, device minimum, blocked application storage, limits, reconciliation and focused-control expiry. The blocked-storage context blocks the third-party Manus analytics script because that external script independently assumes storage; no application errors are excluded. Independent reviews reported no material findings in the export/chart or motion increments, including the optional authentication-display storage fix.

The final sequential browser run also passed the original customer/operations banking smoke and the CSV/chart download suite against the combined code. All three reported no browser errors. CSV/chart tests recorded zero workflow mutations and zero extra export reads. Desktop and mobile guidance screenshots were inspected.

Review delivery: [authoritative organisation PR #18](https://github.com/Infinity-AI-Africa-Limited/smartbankai-platform/pull/18), mirrored as [personal PR #8](https://github.com/MistaRichMan/smartbankai/pull/8). Both use `manus/activity-export-spending` as base. Organisation review order is #14 → #15 → #16 → #17 → #18. Retarget each successor after its predecessor lands; Manus has not merged either main branch. Private test-session JSON and its generation script were removed after verification.

The required “Type-check, test, and verify ML compatibility” and “Build platform” CI jobs passed in both repositories on the tested motion checkpoint. They also passed for both export/chart PRs. Optional Greptile on the export/chart PR succeeded; motion review was still running at the check. Keep exact-head required CI green after mirroring the final documentation/checklist checkpoint.
