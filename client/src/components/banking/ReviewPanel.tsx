import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Fingerprint,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { useGuidanceMotion } from "@/hooks/useGuidanceMotion";
import {
  approvalStep,
  initialSigningMethod,
  signingAvailability,
} from "@shared/signing-guidance";
import {
  formatMoney,
  statusLabels,
  type ApprovalCase,
  type CredentialId,
} from "@shared/banking";
import { ErrorNotice, type Bootstrap } from "./TaskCards";
import { useBrowserOnline } from "@/hooks/useBrowserOnline";
import { recognizedTransfer } from "@shared/customer-services";
import { supportHref } from "./CustomerSupport";

export function ReviewPanel({
  state,
  data,
  prefix,
  refresh,
}: {
  state: ApprovalCase;
  data: Bootstrap;
  prefix: string;
  refresh: () => void;
}) {
  const utils = trpc.useUtils();
  const motion = useGuidanceMotion();
  const online = useBrowserOnline();
  const attempt = state.attempts.at(-1);
  const [method, setMethod] = useState<CredentialId | undefined>(() =>
    initialSigningMethod(state.attempts, data.credentials)
  );
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const focusNext = useRef(false);
  const stepHasFocus = useRef(false);
  const [checked, setChecked] = useState(false);
  const [lostResponse, setLostResponse] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  const keys = useRef(new Map<string, string>());
  useEffect(() => {
    let deadlineObserved = Date.now() >= state.expiresAt;
    const t = setInterval(() => {
      const timestamp = Date.now();
      if (!deadlineObserved && timestamp >= state.expiresAt) {
        deadlineObserved = true;
        // Capture ownership before React detaches a focused expired control.
        if (
          !["confirmed", "outcome_unknown", "cancelled"].includes(
            state.status
          ) &&
          stepHeading.current?.parentElement?.contains(document.activeElement)
        ) {
          focusNext.current = true;
        }
      }
      setNow(timestamp);
    }, 1000);
    return () => clearInterval(t);
  }, [state.expiresAt, state.status]);
  useEffect(() => {
    if (attempt) setMethod(attempt.method);
    setFallbackOpen(false);
  }, [attempt?.id]);
  const cancelCaseReads = () => utils.banking.case.cancel({ caseId: state.id });
  const update = async (next: ApprovalCase) => {
    await cancelCaseReads();
    utils.banking.case.setData({ caseId: state.id }, previous =>
      previous && previous.version > next.version ? previous : next
    );
    void utils.banking.cases.invalidate();
  };
  const settled = async () => {
    await utils.banking.case.invalidate({ caseId: state.id });
  };
  const begin = trpc.banking.begin.useMutation({
    // Never pause a command for automatic submission on reconnect.
    networkMode: "always",
    retry: false,
    onMutate: cancelCaseReads,
    onSuccess: update,
    onSettled: settled,
  });
  const switchMethod = trpc.banking.switchMethod.useMutation({
    // Never pause a command for automatic submission on reconnect.
    networkMode: "always",
    retry: false,
    onMutate: cancelCaseReads,
    onSuccess: update,
    onSettled: settled,
  });
  const approve = trpc.banking.simulateApproval.useMutation({
    // Never pause a command for automatic submission on reconnect.
    networkMode: "always",
    retry: false,
    onMutate: cancelCaseReads,
    onSuccess: update,
    onSettled: settled,
  });
  const cancel = trpc.banking.cancel.useMutation({
    // Never pause a command for automatic submission on reconnect.
    networkMode: "always",
    retry: false,
    onMutate: cancelCaseReads,
    onSuccess: update,
    onSettled: settled,
  });
  const dispatch = trpc.banking.dispatch.useMutation({
    // Never pause a command for automatic submission on reconnect.
    networkMode: "always",
    retry: false,
    onMutate: cancelCaseReads,
    onSuccess: update,
    onSettled: settled,
  });
  const reconcile = trpc.banking.reconcile.useMutation({
    // Never pause a command for automatic submission on reconnect.
    networkMode: "always",
    retry: false,
    onMutate: cancelCaseReads,
    onSuccess: update,
    onSettled: settled,
  });
  const recovery = trpc.banking.recoverSandbox.useMutation({
    // Never pause a command for automatic submission on reconnect.
    networkMode: "always",
    retry: false,
    onMutate: cancelCaseReads,
    onSuccess: update,
    onSettled: settled,
  });
  const command = (operation: string, detail = "") => {
    const fingerprint = `${state.id}:${state.version}:${operation}:${detail}`;
    if (!keys.current.has(fingerprint))
      keys.current.set(fingerprint, crypto.randomUUID());
    return {
      caseId: state.id,
      expectedVersion: state.version,
      idempotencyKey: keys.current.get(fingerprint)!,
    };
  };
  const busy =
    !online ||
    [begin, switchMethod, approve, cancel, dispatch, reconcile, recovery].some(
      m => m.isPending
    );
  const error = [
    begin,
    switchMethod,
    approve,
    cancel,
    dispatch,
    reconcile,
    recovery,
  ].find(m => m.error)?.error;
  const expired =
    now >= state.expiresAt &&
    !["confirmed", "outcome_unknown", "cancelled"].includes(state.status);
  useEffect(() => {
    if (focusNext.current || stepHasFocus.current) {
      stepHeading.current?.focus({ preventScroll: true });
      focusNext.current = false;
    }
  }, [state.status, attempt?.id, expired]);
  const attemptExpired = !!attempt && now >= attempt.expiresAt;
  const remaining = Math.max(
    0,
    Math.ceil(((attempt?.expiresAt ?? state.expiresAt) - now) / 1000)
  );
  const envelope = state.envelope;
  const final =
    ["confirmed", "cancelled", "expired"].includes(state.status) || expired;
  const status = expired ? "expired" : state.status;
  const step = approvalStep(state.status, expired);
  const selectedAllowed = data.credentials.some(
    c =>
      c.id === method && c.eligibility.allowed && c.id !== "authenticator-otp"
  );
  const availability = signingAvailability(
    {
      status: state.status,
      caseExpiresAt: state.expiresAt,
      attemptExpiresAt: attempt?.expiresAt,
      attemptStatus: attempt?.status,
      activeMethod: attempt?.method,
      selectedMethod: method,
      selectedAllowed,
      switchCount: state.switchCount,
      maxSwitches: state.policy.maxSwitches,
      failureCount: state.failureCount,
      maxFailures: state.policy.maxFailures,
    },
    now
  );
  const methods = (legend: string) => (
    <fieldset className="sb-methods">
      <legend>{legend}</legend>
      {data.credentials.map(c => (
        <label
          key={c.id}
          className={`${method === c.id ? "selected" : ""} ${!c.eligibility.allowed ? "ineligible" : ""}`}
        >
          <input
            type="radio"
            name="method"
            value={c.id}
            checked={method === c.id}
            disabled={
              !c.eligibility.allowed || c.id === "authenticator-otp" || busy
            }
            onChange={() => setMethod(c.id)}
          />
          {c.id === "hardware-key" ? (
            <KeyRound size={21} />
          ) : c.id === "mobile-signer" ? (
            <Smartphone size={21} />
          ) : (
            <Fingerprint size={21} />
          )}
          <span>
            <strong>{c.label}</strong>
            <small>
              {c.eligibility.allowed
                ? "Simulated credential · no bank signature"
                : "Login only · does not sign this transaction"}
            </small>
          </span>
          {method === c.id && <Check size={17} />}
        </label>
      ))}
    </fieldset>
  );
  return (
    <div className="sb-review-grid">
      <section
        className="sb-panel sb-review"
        data-guidance-motion={motion.reduced ? "reduce" : "system"}
      >
        <div className="sb-card-kicker">
          <ShieldCheck size={15} /> TRUSTED TRANSACTION REVIEW
        </div>
        <div className={`sb-case-status ${status}`}>
          <span className="sb-dot" />
          {statusLabels[status]}
        </div>
        <h1>
          {state.status === "confirmed"
            ? "A simulated transfer, confirmed."
            : state.status === "outcome_unknown"
              ? "Let's check the outcome."
              : "Your transfer. Your decision."}
        </h1>
        <p>
          {state.status === "confirmed"
            ? "The sandbox simulator has confirmed this result. This is not a bank receipt and no real money moved."
            : state.status === "outcome_unknown"
              ? "The request may have reached the simulator. Check the existing execution reference. Do not resend or start an automatic reversal."
              : "SmartBank has prepared this for your review. Nothing has been sent."}
        </p>
        <details className="sb-services sb-entry-details"><summary>Recognised instruction from locked review fields</summary><p>{recognizedTransfer(envelope)}</p><small>This description is derived from this proposal, including after reopening. It is not a stored raw conversation. Corrections require a separate new proposal; locked fields are unchanged.</small></details>
        <div className="sb-services sb-service-links"><Link href={`${prefix}/transactions`}>Return to Activity</Link><Link href={supportHref(prefix, { linkedCaseId: state.id })}>Report a problem / get help</Link></div>
        <div className="sb-review-amount">
          <small>YOU ARE TRANSFERRING</small>
          <strong>{formatMoney(envelope.amountMinor)}</strong>
          <span>to {envelope.beneficiaryName}</span>
        </div>
        <dl className="sb-review-details">
          <div>
            <dt>Beneficiary</dt>
            <dd>
              {envelope.beneficiaryName}
              <small>
                {envelope.beneficiaryBank} · {envelope.beneficiaryMasked}
              </small>
            </dd>
          </div>
          <div>
            <dt>From</dt>
            <dd>
              {envelope.sourceLabel}
              <small>{envelope.sourceMasked}</small>
            </dd>
          </div>
          <div>
            <dt>Timing</dt>
            <dd>Immediate transfer</dd>
          </div>
          <div>
            <dt>Purpose</dt>
            <dd>{envelope.narration || "Not provided"}</dd>
          </div>
          <div>
            <dt>Transfer amount</dt>
            <dd>{formatMoney(envelope.amountMinor)}</dd>
          </div>
          <div>
            <dt>Fee</dt>
            <dd>{formatMoney(envelope.feeMinor)}</dd>
          </div>
          <div className="sb-total">
            <dt>Total from account</dt>
            <dd>{formatMoney(envelope.totalMinor)}</dd>
          </div>
        </dl>
        <div className="sb-integrity">
          <ShieldCheck size={16} />
          <span>
            These details are locked to this approval.
            <small>Any change requires a new review.</small>
          </span>
        </div>
        <details className="sb-technical">
          <summary>Transaction fingerprint and references</summary>
          <dl>
            <dt>SHA-256 envelope digest</dt>
            <dd>{state.envelopeDigest}</dd>
            <dt>Approval case</dt>
            <dd>{state.id}</dd>
            <dt>Stable execution identity</dt>
            <dd>{state.execution.id}</dd>
            {state.execution.reference && (
              <>
                <dt>Simulator reference</dt>
                <dd>{state.execution.reference}</dd>
              </>
            )}
          </dl>
          <button
            className="sb-text-button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  JSON.stringify(
                    {
                      caseId: state.id,
                      digest: state.envelopeDigest,
                      executionId: state.execution.id,
                      simulatorReference: state.execution.reference,
                      simulated: true,
                    },
                    null,
                    2
                  )
                );
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            <Copy size={13} />
            {copied ? "References copied" : "Copy references"}
          </button>
        </details>
        <div className="sb-motion-control">
          <label htmlFor="sb-guidance-motion">Guidance motion</label>
          <select
            id="sb-guidance-motion"
            value={motion.preference}
            onChange={e =>
              motion.choosePreference(
                e.target.value === "reduce" ? "reduce" : "system"
              )
            }
            aria-describedby="sb-guidance-motion-help sb-guidance-motion-storage"
          >
            <option value="system">Use device setting</option>
            <option value="reduce">Reduce motion (no animations)</option>
          </select>
          <p id="sb-guidance-motion-help" role="status">
            {motion.deviceReduces
              ? "Your device requests reduced motion; guidance animations stay off."
              : motion.reduced
                ? "Guidance animations are off. Steps appear immediately."
                : "Short guidance transitions follow your device setting."}{" "}
            Expiry timers and signing controls always continue.
          </p>
          <p id="sb-guidance-motion-storage" role="status">
            {motion.storageAvailable
              ? "Preference saved only in this browser; no signing data is stored."
              : "Browser storage unavailable. Your choice applies here but may not survive a reload."}
          </p>
        </div>
        {!online && (
          <p className="sb-offline-inline" role="status">
            You're offline. This is the last loaded review; its current status
            is unverified. Signing deadlines keep running. Reconnect and refresh
            the existing case, never resend a payment.
          </p>
        )}
        {error && (
          <ErrorNotice
            message={
              error.data?.code === "UNAUTHORIZED"
                ? "Your session may have expired. Sign in again and check this existing case."
                : "We couldn't verify the result of that request. Refresh this existing case to check its authoritative status. Never resend a payment after a connection error."
            }
            retry={online ? refresh : undefined}
          />
        )}
        <div
          key={`${state.status}:${attempt?.id ?? "review"}:${expired}`}
          className={`sb-guided-step ${keyboard ? "sb-instant" : ""}`}
          onKeyDownCapture={() => setKeyboard(true)}
          onPointerDownCapture={() => setKeyboard(false)}
          onFocusCapture={() => {
            stepHasFocus.current = true;
          }}
          onBlurCapture={e => {
            stepHasFocus.current =
              !!e.relatedTarget &&
              e.currentTarget.contains(e.relatedTarget as Node);
          }}
          onClickCapture={e => {
            if ((e.target as HTMLElement).closest("button"))
              focusNext.current = true;
          }}
        >
          <h2 className="sb-step-title" ref={stepHeading} tabIndex={-1}>
            <span aria-hidden="true">
              {String(step.number).padStart(2, "0")}
            </span>
            {step.title}
          </h2>
          <p className="sb-sr-only" role="status">
            Step {step.number} of 5: {step.title}
            {attempt
              ? ` · Active method: ${attempt.method === "hardware-key" ? "hardware key" : "mobile signer"}`
              : ""}
          </p>
          {!final && state.status === "review" && (
            <div className="sb-authorisation">
              {methods("2 · Choose an enrolled signing credential")}
              <p className="sb-guidance-note">
                Hardware key or software token: both must sign these exact
                details. A login OTP stays unavailable.
              </p>
              <label className="sb-checkbox">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={e => setChecked(e.target.checked)}
                />
                I checked the beneficiary, account ending, amount, fee and
                timing.
              </label>
              <button
                className="sb-button sb-full"
                disabled={
                  !checked ||
                  !selectedAllowed ||
                  busy ||
                  state.failureCount >= state.policy.maxFailures
                }
                onClick={() => {
                  if (!method) return;
                  begin.mutate({
                    ...command("begin", method),
                    method,
                    reviewedDigest: state.envelopeDigest,
                  });
                }}
              >
                {begin.isPending
                  ? "Starting authorisation…"
                  : "Review checked · continue"}
                <ArrowRight size={17} />
              </button>
            </div>
          )}
          {!final && state.status === "awaiting_approval" && attempt && (
            <div className="sb-authorisation">
              <div className="sb-signing">
                {attempt.method === "hardware-key" ? (
                  <KeyRound size={28} />
                ) : (
                  <Smartphone size={28} />
                )}
                <div>
                  <h3>
                    {attempt.method === "hardware-key"
                      ? "Use your hardware key"
                      : "Approve on your mobile signer"}
                  </h3>
                  <p>
                    This preview simulates the bank signing step. It does not
                    access a real key, biometric or token.
                  </p>
                </div>
              </div>
              <p className="sb-active-method">
                Active challenge:{" "}
                {data.credentials.find(c => c.id === attempt.method)?.label ??
                  attempt.method}{" "}
                · attempt {attempt.generation}
              </p>
              <ol className="sb-signing-instructions">
                <li>
                  {attempt.method === "hardware-key"
                    ? "Have your already-enrolled hardware key ready. In a connected bank journey, connect or tap it when the bank requests."
                    : "Have your already-enrolled mobile signing app ready. A login authenticator or one-time code is not a replacement signer."}
                </li>
                <li>
                  Compare the beneficiary, account ending, amount and fee with
                  this locked review. Stop if any detail differs.
                </li>
                <li>
                  For this preview, press “Simulate my authorisation” below. No
                  key, PIN, biometric or OTP is collected.
                </li>
              </ol>
              <div className="sb-expiry">
                <Clock3 size={14} />
                {attemptExpired
                  ? "Challenge expired — request a fresh attempt"
                  : `Challenge expires in ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`}
              </div>
              <button
                className="sb-button sb-full"
                disabled={busy || !availability.canAuthorise}
                onClick={() =>
                  approve.mutate({
                    ...command("approve", attempt.id),
                    attemptId: attempt.id,
                    proof: `simulate:${attempt.challenge}`,
                  })
                }
              >
                {approve.isPending
                  ? "Recording simulated approval…"
                  : "Simulate my authorisation"}
                <Fingerprint size={18} />
              </button>
              <section className="sb-fallback sb-guided-fallback">
                <button
                  type="button"
                  className="sb-fallback-toggle"
                  aria-expanded={fallbackOpen || attemptExpired}
                  aria-controls="sb-replacement-choice"
                  disabled={busy}
                  onClick={() => setFallbackOpen(v => !v)}
                >
                  {attemptExpired
                    ? "Request a new challenge"
                    : attempt.method === "hardware-key"
                      ? "Key unavailable? Change authorisation method"
                      : "Mobile signer unavailable? Change authorisation method"}
                  <RefreshCw size={15} />
                </button>
                {(fallbackOpen || attemptExpired) && (
                  <div
                    id="sb-replacement-choice"
                    className="sb-replacement-choice"
                  >
                    <ol className="sb-signing-instructions">
                      <li>
                        Choose an eligible replacement below. Selecting it does
                        not change the active challenge.
                      </li>
                      <li>
                        Press “Request replacement challenge” to supersede the
                        old challenge. Its later proof will be rejected.
                      </li>
                      <li>
                        Follow the new credential instructions, authorise again
                        only when requested, then separately confirm the
                        transfer.
                      </li>
                    </ol>
                    {methods(
                      "Replacement credential · not active until requested"
                    )}
                    <p>
                      Selected replacement:{" "}
                      <strong>
                        {data.credentials.find(c => c.id === method)?.label ??
                          "None eligible"}
                      </strong>
                    </p>
                    <p className="sb-fallback-policy">
                      Switching invalidates the old challenge. Accepted
                      approvals, failure counts and the case deadline do not
                      reset. {state.switchCount} of {state.policy.maxSwitches}{" "}
                      replacements used; {state.failureCount} of{" "}
                      {state.policy.maxFailures} case failures. Server policy
                      also checks account-wide limits.
                    </p>
                    <p>
                      Case deadline:{" "}
                      {new Date(state.expiresAt).toLocaleTimeString()}. A
                      replacement cannot extend it.
                    </p>
                    {availability.replacementReason && (
                      <p className="sb-guidance-note" role="status">
                        {availability.replacementReason}
                      </p>
                    )}
                    <button
                      className="sb-button secondary sb-full"
                      disabled={busy || !availability.canReplace}
                      onClick={() => {
                        if (!method) return;
                        switchMethod.mutate({
                          ...command("switch", `${method}:${attempt.id}`),
                          method,
                          oldAttemptId: attempt.id,
                          reason: attemptExpired
                            ? "challenge_expired"
                            : method === "mobile-signer"
                              ? "hardware_unavailable"
                              : "retry",
                        });
                      }}
                    >
                      {switchMethod.isPending
                        ? "Requesting replacement…"
                        : attemptExpired
                          ? "Request fresh challenge"
                          : "Request replacement challenge"}
                      <RefreshCw size={15} />
                    </button>
                  </div>
                )}
              </section>
            </div>
          )}
          {!final && state.status === "approved" && (
            <div className="sb-authorisation">
              <div className="sb-next">
                <CheckCircle2 size={22} />
                <p>
                  Your simulated authorisation is recorded. The independent
                  execution gate will check it again before dispatch.
                </p>
              </div>
              <label className="sb-checkbox">
                <input
                  type="checkbox"
                  checked={lostResponse}
                  onChange={e => setLostResponse(e.target.checked)}
                />
                Test a lost bank response (sandbox only)
              </label>
              <button
                className="sb-button sb-full"
                disabled={busy}
                onClick={() =>
                  dispatch.mutate({
                    ...command("dispatch", String(lostResponse)),
                    simulateLostResponse: lostResponse,
                  })
                }
              >
                {dispatch.isPending
                  ? "Checking and dispatching…"
                  : "Confirm simulated transfer"}
                <ArrowRight size={17} />
              </button>
            </div>
          )}
          {state.status === "outcome_unknown" && (
            <div className="sb-authorisation">
              <div className="sb-unknown">
                <Clock3 size={20} />
                <p>
                  No final result is available in this case yet. The existing
                  execution identity is retained.
                </p>
              </div>
              <button
                className="sb-button sb-full"
                disabled={busy}
                onClick={() => reconcile.mutate(command("reconcile"))}
              >
                {reconcile.isPending
                  ? "Checking existing reference…"
                  : "Check existing payment status"}
                <RefreshCw size={16} />
              </button>
            </div>
          )}
          {state.status === "outcome_unknown" && (
            <details className="sb-fallback">
              <summary>Stalled simulator? Sandbox recovery options</summary>
              <p>
                This is not a bank retry. Explicit recovery can finish the
                disconnected simulator with the same execution identity after a
                local interruption. It is unavailable for live banking.
              </p>
              <button
                className="sb-button secondary sb-full"
                disabled={busy}
                onClick={() => recovery.mutate(command("recover_sandbox"))}
              >
                Recover stalled simulator · same reference
              </button>
            </details>
          )}
          {state.status === "confirmed" && (
            <div className="sb-receipt">
              <CheckCircle2 size={22} />
              <strong>Sandbox receipt</strong>
              <span>{state.execution.reference}</span>
              <small>
                {state.execution.confirmedAt &&
                  new Date(state.execution.confirmedAt).toLocaleString()}{" "}
                · No real money moved
              </small>
            </div>
          )}
          {(expired || state.status === "expired") && (
            <div className="sb-form-note">
              The approval deadline has passed. This case cannot dispatch a
              payment. Start a new review.
            </div>
          )}
        </div>
        <div className="sb-review-bottom">
          {!final && !["outcome_unknown"].includes(state.status) && (
            <button
              className="sb-text-button"
              disabled={busy}
              onClick={() => cancel.mutate(command("cancel"))}
            >
              Cancel · nothing sent
            </button>
          )}
          <Link href={`${prefix}/transfer`}>
            {final ? "Prepare another transfer" : "Back to transfer form"}
            <ArrowRight size={14} />
          </Link>
        </div>
      </section>
      <aside className="sb-review-aside">
        <div className="sb-panel sb-journey">
          <div className="sb-card-kicker">YOUR APPROVAL JOURNEY</div>
          {[
            {
              title: "Review details",
              text: "Check beneficiary, account, amount, fee and timing.",
              done: state.attempts.length > 0,
            },
            {
              title: "Choose credential",
              text: "Enrolled hardware key or mobile software signer.",
              done: state.attempts.length > 0,
            },
            {
              title: "You authorise",
              text: "An eligible credential, chosen by you.",
              done: state.approvals.length > 0,
            },
            {
              title: "You confirm",
              text: "Explicit confirmation, then independent dispatch checks.",
              done: state.execution.status !== "not_dispatched",
            },
            {
              title: "Bank outcome",
              text: "A receipt only after a confirmed result.",
              done: state.status === "confirmed",
            },
          ].map((s, i) => (
            <div
              className={`sb-journey-step ${s.done ? "done" : ""} ${step.number === i + 1 ? "current" : ""}`}
              aria-current={step.number === i + 1 ? "step" : undefined}
              key={s.title}
            >
              <span>{s.done ? <Check size={13} /> : i + 1}</span>
              <div>
                <strong>{s.title}</strong>
                <p>{s.text}</p>
              </div>
            </div>
          ))}
        </div>
        <div className="sb-panel sb-audit-timeline">
          <div className="sb-card-kicker">CASE ACTIVITY</div>
          <ol>
            {state.events.slice(-12).map(e => (
              <li key={e.id}>
                <span className="sb-dot" />
                <div>
                  <strong>
                    {e.type.replaceAll(".", " ").replaceAll("_", " ")}
                  </strong>
                  <small>{new Date(e.at).toLocaleTimeString()}</small>
                </div>
              </li>
            ))}
          </ol>
          <small>
            Durable local hash chain. No external witness or HSM checkpoint is
            connected.
          </small>
        </div>
      </aside>
    </div>
  );
}
