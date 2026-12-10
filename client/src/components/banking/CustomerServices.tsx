import React, { useState } from "react";
import { Link, useSearch } from "wouter";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { useBrowserOnline } from "@/hooks/useBrowserOnline";
import { useGuidanceMotion } from "@/hooks/useGuidanceMotion";
import { formatMoney } from "@shared/banking";
import {
  affordability,
  beneficiaryDraft,
  billReview,
  CUSTOMER_BILLS,
  CUSTOMER_GUIDANCE,
  SAMPLE_BILL_AS_OF,
  savingsPlan,
  type CustomerView,
} from "@shared/customer-services";
import { ErrorNotice, type Bootstrap } from "./TaskCards";
import { CustomerInbox, CustomerSupport } from "./CustomerSupport";

const serviceLinks = [
  ["accounts", "Sample accounts", "Owned directory and balance provenance"],
  [
    "statements",
    "Statements & reports",
    "Existing Activity filters and sample CSV / PDF",
  ],
  ["beneficiaries", "Beneficiaries", "Saved catalogue and unverified drafts"],
  ["payments", "Bills", "Prepare a sample bill review; no payment"],
  ["cards", "Cards", "Synthetic card and servicing review"],
  ["loans", "Loans", "Affordability explainer, not an offer"],
  ["savings", "Savings", "Session-only contribution plan"],
  ["profile", "Profile", "Preview identity, not verified bank KYC"],
  [
    "settings",
    "Display & privacy",
    "Existing theme and guidance-motion controls",
  ],
  ["support", "Support", "Review and explicitly save an internal record"],
  ["notifications", "Inbox", "Your durable internal prototype notifications"],
] as const;
export function ServicesDirectory({
  prefix,
  compact = false,
}: {
  prefix: string;
  compact?: boolean;
}) {
  return (
    <section className="sb-services">
      <div className="sb-section-head">
        <h2>Everyday services</h2>
        {compact && <Link href={`${prefix}/services`}>All services →</Link>}
      </div>
      <p>
        Shared retail and mobile-web prototype. Bank accounts, bill payments,
        card servicing, lending and live support remain disconnected.
      </p>
      <div className="sb-services-grid">
        {(compact
          ? serviceLinks.filter(item =>
              ["accounts", "payments", "support", "notifications"].includes(
                item[0]
              )
            )
          : serviceLinks
        ).map(([path, title, detail]) => (
          <Link
            className="sb-panel sb-service-tile"
            key={path}
            href={`${prefix}/${path}`}
          >
            <h3>{title}</h3>
            <p>{detail}</p>
            <span>Open {title.toLowerCase()} →</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
function UnavailableEnding({
  title,
  prefix,
}: {
  title: string;
  prefix: string;
}) {
  return (
    <div className="sb-service-review" role="status">
      <h3>{title}</h3>
      <p>
        Not submitted. Bank integration and bank authorisation are unavailable.
        No account, card, loan, payment or standing instruction has changed. No
        execution, approval or receipt is created.
      </p>
      <Link href={`${prefix}/support`}>
        Prepare a separate internal support summary
      </Link>
    </div>
  );
}
function Directory({
  view,
  prefix,
  sandbox,
}: {
  view: "accounts" | "profile" | "beneficiaries";
  prefix: string;
  sandbox: boolean;
}) {
  const online = useBrowserOnline();
  const { user, scopeReady, isCurrentScope } = useAuth();
  const utils = trpc.useUtils();
  const directory = trpc.servicing.directory.useQuery(undefined, {
    retry: false,
    refetchOnReconnect: false,
  });
  const initialize = trpc.servicing.initializeDirectory.useMutation({
    networkMode: "always",
    retry: false,
    onSuccess: data => {
      if (isCurrentScope()) utils.servicing.directory.setData(undefined, data);
    },
  });
  const save = trpc.servicing.saveBeneficiaryDraft.useMutation({
    networkMode: "always",
    retry: false,
    onSuccess: data => {
      if (!isCurrentScope()) return;
      utils.servicing.directory.setData(undefined, data);
      setReview(null);
      setName("");
      setBank("");
      setSuffix("");
    },
  });
  const [name, setName] = useState("");
  const [bank, setBank] = useState("");
  const [suffix, setSuffix] = useState("");
  const [review, setReview] = useState<ReturnType<
    typeof beneficiaryDraft
  > | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const data = directory.data;
  if (scopeReady === false)
    return <p role="status">Loading your authenticated directory scope…</p>;
  return (
    <>
      <h1>
        {view === "accounts"
          ? "Your sample account directory"
          : view === "profile"
            ? "Your preview profile"
            : "Beneficiaries, without guessing"}
      </h1>
      <p>
        This directory belongs to your authenticated prototype scope. Its
        synthetic bank catalogue is not a live balance, verified bank profile or
        ledger. Initialization is optional and requires the explicit button
        below.
      </p>
      {!online && (
        <p className="sb-offline-inline">
          Only last loaded content is shown offline; it is unverified. No
          directory changes are queued.
        </p>
      )}
      {view === "profile" && (
        <article className="sb-panel">
          <h2>Application identity</h2>
          <p>Name: {user?.name || "Not supplied"}</p>
          <p>
            Authenticated application user #{user?.id}; this is not a bank
            customer number.
          </p>
          <p>
            Bank contact details, bank identity verification, KYC changes,
            credential changes and bank profile edits are unavailable. No email,
            full identifiers or credentials are exposed here.
          </p>
          <Link href={`${prefix}/settings`}>
            Display and motion preferences
          </Link>
        </article>
      )}
      {directory.isLoading || directory.fetchStatus === "paused" ? (
        <p role="status">
          Owned directory not loaded — unavailable, not empty.
        </p>
      ) : directory.error ? (
        <ErrorNotice
          message="Your owned directory is unavailable. No account balance or empty directory is inferred."
          retry={
            online
              ? () => {
                  void directory.refetch();
                }
              : undefined
          }
        />
      ) : !data?.initialized ? (
        <article className="sb-panel">
          <h2>No owned synthetic directory initialized</h2>
          <p>
            This creates your SQL prototype directory only. It does not open a
            bank account, verify a beneficiary or change the server-approved
            transfer catalogue.
          </p>
          <button
            className="sb-button"
            disabled={!online || !sandbox || initialize.isPending}
            onClick={() => initialize.mutate()}
          >
            Initialize my synthetic directory
          </button>
          {!sandbox && (
            <p>
              Directory preparation is disabled in disconnected production mode.
            </p>
          )}
        </article>
      ) : (
        <>
          <p className="sb-service-meta">
            Source: {data.source} · as of {new Date(data.asOf).toLocaleString()}{" "}
            · identity: synthetic, not verified
          </p>
          {view === "profile" && data.profile && (
            <article className="sb-panel">
              <h2>Synthetic profile</h2>
              <p>{data.profile.displayName}</p>
              <p>Reference: {data.profile.reference}</p>
              <p>{data.profile.identityStatus}</p>
            </article>
          )}
          {view === "accounts" && (
            <>
              <div className="sb-services-grid">
                {data.accounts.map(account => (
                  <article className="sb-panel" key={account.id}>
                    <h2>{account.name}</h2>
                    <p>{account.maskedAccount} · NGN</p>
                    <strong>
                      {formatMoney(account.balanceMinor)} sample balance
                    </strong>
                    <p>
                      Fixed synthetic balance. Transfers do not debit it.
                      Opening/closing balances and reconciled account-specific
                      statement history are unavailable.
                    </p>
                    <button
                      className="sb-button secondary"
                      onClick={() =>
                        setSelected(selected === account.id ? "" : account.id)
                      }
                      aria-expanded={selected === account.id}
                    >
                      Account details
                    </button>
                    {selected === account.id && (
                      <dl className="sb-evidence-list">
                        <div>
                          <dt>Account reference</dt>
                          <dd>{account.id}</dd>
                        </div>
                        <div>
                          <dt>Coverage</dt>
                          <dd>
                            Owned copy of server-approved synthetic catalogue,
                            not a live bank feed
                          </dd>
                        </div>
                        <div>
                          <dt>Activity association</dt>
                          <dd>
                            None — existing six illustrative entries are
                            unassigned to any account
                          </dd>
                        </div>
                      </dl>
                    )}
                    <div className="sb-actions">
                      <Link href={`${prefix}/transfer`}>
                        Prepare standard transfer
                      </Link>
                      <Link href={`${prefix}/statements`}>
                        Sample reports and official-statement limitations
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
          {view === "beneficiaries" && (
            <>
              <h2>Server-approved sample saved beneficiaries</h2>
              <p>
                Only the existing catalogue can enter a standard transfer
                review. No client-created payee is executable.
              </p>
              <div className="sb-services-grid">
                {data.beneficiaries.map(payee => (
                  <article className="sb-panel" key={payee.id}>
                    <h3>{payee.name}</h3>
                    <p>
                      {payee.bank} · {payee.maskedAccount}
                    </p>
                    <p>
                      Saved synthetic catalogue entry, not bank-verified
                      identity.
                    </p>
                    <Link
                      href={`${prefix}/transfer?beneficiary=${encodeURIComponent(payee.id)}`}
                    >
                      Use this saved beneficiary
                    </Link>
                  </article>
                ))}
              </div>
              <form
                className="sb-panel"
                onSubmit={event => {
                  event.preventDefault();
                  try {
                    setReview(beneficiaryDraft(name, bank, suffix));
                    setError("");
                  } catch (issue) {
                    setError((issue as Error).message);
                  }
                }}
              >
                <h2>Prepare an unverified beneficiary draft</h2>
                <p>
                  No name enquiry is connected. Enter only an account ending;
                  never a full account number. The draft cannot be selected for
                  transfers.
                </p>
                {!review ? (
                  <>
                    <label className="sb-field">
                      Draft name
                      <input
                        required
                        maxLength={80}
                        value={name}
                        onChange={event => setName(event.target.value)}
                      />
                    </label>
                    <label className="sb-field">
                      Draft bank
                      <input
                        required
                        maxLength={80}
                        value={bank}
                        onChange={event => setBank(event.target.value)}
                      />
                    </label>
                    <label className="sb-field">
                      Last four account digits
                      <input
                        required
                        inputMode="numeric"
                        pattern="[0-9]{4}"
                        maxLength={4}
                        value={suffix}
                        onChange={event => setSuffix(event.target.value)}
                      />
                    </label>
                    <button className="sb-button secondary">
                      Review unverified draft
                    </button>
                  </>
                ) : (
                  <div className="sb-service-review">
                    <h3>Review: unverified, non-executable draft</h3>
                    <p>
                      {review.name} · {review.bank} · ••••{review.accountSuffix}
                    </p>
                    <p>
                      Identity/name match: unavailable, not verified. No bank
                      beneficiary is added.
                    </p>
                    <button
                      type="button"
                      className="sb-button"
                      disabled={!online || !sandbox || save.isPending}
                      onClick={() => save.mutate(review)}
                    >
                      Save internal unverified draft
                    </button>
                    <button
                      type="button"
                      className="sb-text-button"
                      disabled={save.isPending}
                      onClick={() => setReview(null)}
                    >
                      Edit / cancel draft
                    </button>
                  </div>
                )}
              </form>
              <h2>Your non-executable drafts</h2>
              {data.drafts.length ? (
                data.drafts.map(draft => (
                  <article className="sb-panel" key={draft.id}>
                    <h3>{draft.name}</h3>
                    <p>
                      {draft.bank} · {draft.maskedAccount} ·{" "}
                      {draft.verification}
                    </p>
                    <p>
                      Bank verification and activation unavailable. This draft
                      cannot be used for money movement.
                    </p>
                  </article>
                ))
              ) : (
                <p>No saved drafts.</p>
              )}
            </>
          )}
        </>
      )}
      {(error || initialize.error || save.error) && (
        <ErrorNotice
          message={
            error ||
            "This internal directory save could not be confirmed. Refresh the owned directory to inspect the result; no bank action is possible."
          }
        />
      )}
    </>
  );
}
function BillPreparation({
  data,
  prefix,
}: {
  data?: Bootstrap;
  prefix: string;
}) {
  const [billId, setBillId] = useState<string>(CUSTOMER_BILLS[0].id);
  const [reference, setReference] = useState("");
  const [accountId, setAccountId] = useState(data?.accounts[0]?.id ?? "");
  const [review, setReview] = useState<ReturnType<typeof billReview> | null>(
    null
  );
  const [error, setError] = useState("");
  const [ended, setEnded] = useState(false);
  const bill = CUSTOMER_BILLS.find(item => item.id === billId)!;
  return (
    <>
      <h1>Bills, prepared but never paid here.</h1>
      <p>
        Fixed sample catalogue as of {SAMPLE_BILL_AS_OF}; dates below do not
        roll forward. Status is illustrative “not paid”, not a current bank
        check.
      </p>
      <div className="sb-services-grid">
        {CUSTOMER_BILLS.map(item => (
          <article className="sb-panel" key={item.id}>
            <h2>{item.name}</h2>
            <p>
              {formatMoney(item.amountMinor)} · due {item.due}
            </p>
            <p>Synthetic demo reference: {item.reference}</p>
            <button
              className="sb-button secondary"
              onClick={() => {
                setBillId(item.id);
                setReference("");
                setReview(null);
                setEnded(false);
                setError("");
              }}
            >
              Choose sample bill
            </button>
          </article>
        ))}
      </div>
      {!review ? (
        <form
          className="sb-panel"
          onSubmit={event => {
            event.preventDefault();
            try {
              setReview(
                billReview(billId, reference, accountId, data?.accounts ?? [])
              );
              setError("");
            } catch (issue) {
              setError((issue as Error).message);
            }
          }}
        >
          <h2>Prepare {bill.name}</h2>
          <label className="sb-field">
            Synthetic customer reference
            <input
              required
              value={reference}
              maxLength={20}
              onChange={event => setReference(event.target.value)}
            />
          </label>
          <p>
            For this demonstration, type {bill.reference}. A match is only local
            fixture matching, not validation by a bank or biller.
          </p>
          <label className="sb-field">
            Sample funding account
            <select
              value={accountId}
              onChange={event => setAccountId(event.target.value)}
            >
              <option value="">Choose a sample account</option>
              {data?.accounts.map(account => (
                <option key={account.id} value={account.id}>
                  {account.name} {account.maskedAccount}
                </option>
              ))}
            </select>
          </label>
          <button className="sb-button" disabled={data?.mode !== "sandbox"}>
            Review sample bill
          </button>
        </form>
      ) : (
        <article className="sb-panel">
          <h2>Bill review — no authorisation</h2>
          <dl className="sb-evidence-list">
            <div>
              <dt>Biller</dt>
              <dd>{review.bill.name}</dd>
            </div>
            <div>
              <dt>Customer reference</dt>
              <dd>{review.bill.maskedReference}</dd>
            </div>
            <div>
              <dt>Funding account</dt>
              <dd>
                {review.account.name} {review.account.maskedAccount}
              </dd>
            </div>
            <div>
              <dt>Sample principal</dt>
              <dd>{formatMoney(review.bill.amountMinor)}</dd>
            </div>
            <div>
              <dt>Sample fee (not a bank quote)</dt>
              <dd>{formatMoney(review.bill.feeMinor)}</dd>
            </div>
            <div>
              <dt>Total</dt>
              <dd>{formatMoney(review.totalMinor)}</dd>
            </div>
            <div>
              <dt>Due date</dt>
              <dd>{review.bill.due}</dd>
            </div>
            <div>
              <dt>Timing</dt>
              <dd>{review.timing}</dd>
            </div>
            <div>
              <dt>Integration</dt>
              <dd>
                Disconnected. No bill-payment or transfer command is available.
              </dd>
            </div>
          </dl>
          <div className="sb-actions">
            <button
              className="sb-button secondary"
              onClick={() => {
                setReview(null);
                setEnded(false);
              }}
            >
              Correct / cancel review
            </button>
            <button className="sb-button" onClick={() => setEnded(true)}>
              Check bank handoff availability
            </button>
          </div>
          {ended && (
            <UnavailableEnding
              title="Bank bill-payment unavailable"
              prefix={prefix}
            />
          )}
        </article>
      )}
      {error && <ErrorNotice message={error} />}
    </>
  );
}
function CardPreparation({
  prefix,
  sandbox,
}: {
  prefix: string;
  sandbox: boolean;
}) {
  const [action, setAction] = useState("Request temporary freeze");
  const [review, setReview] = useState(false);
  const [ended, setEnded] = useState(false);
  return (
    <>
      <h1>Your synthetic card</h1>
      <article className="sb-panel">
        <h2>Prototype debit card · •••• 4242</h2>
        <p>
          Illustrative status: sample active. Not issued by a bank. No PAN,
          expiry, PIN or security code is stored or requested.
        </p>
        <p>
          Illustrative daily limit ₦100,000.00 — not an enforced bank limit or
          available spending power.
        </p>
        <p>
          If a real card is lost, use your bank’s verified urgent reporting
          channel now. This preview cannot freeze or protect it.
        </p>
      </article>
      <article className="sb-panel">
        <h2>Prepare a card-service review</h2>
        {!review ? (
          <>
            <label className="sb-field">
              Request type
              <select
                value={action}
                onChange={event => setAction(event.target.value)}
              >
                <option>Request temporary freeze</option>
                <option>Report lost card</option>
                <option>Ask about sample limits</option>
              </select>
            </label>
            <button
              className="sb-button"
              disabled={!sandbox}
              onClick={() => setReview(true)}
            >
              Review card request
            </button>
          </>
        ) : (
          <div className="sb-service-review">
            <h3>{action}</h3>
            <p>
              Card: synthetic •••• 4242. This is an unsent servicing request,
              not a card control. No card state changes.
            </p>
            <div className="sb-actions">
              <button
                className="sb-button secondary"
                onClick={() => {
                  setReview(false);
                  setEnded(false);
                }}
              >
                Edit / cancel
              </button>
              <button className="sb-button" onClick={() => setEnded(true)}>
                Check issuer handoff availability
              </button>
            </div>
            {ended && (
              <UnavailableEnding
                title="Bank card servicing unavailable"
                prefix={prefix}
              />
            )}
          </div>
        )}
      </article>
    </>
  );
}
function LoanPreparation({
  prefix,
  sandbox,
}: {
  prefix: string;
  sandbox: boolean;
}) {
  const [income, setIncome] = useState("450000");
  const [commitments, setCommitments] = useState("150000");
  const [repayment, setRepayment] = useState("50000");
  const [plan, setPlan] = useState<ReturnType<typeof affordability> | null>(
    null
  );
  const [error, setError] = useState("");
  const [review, setReview] = useState(false);
  const [ended, setEnded] = useState(false);
  const reset = () => {
    setPlan(null);
    setReview(false);
    setEnded(false);
  };
  return (
    <>
      <h1>Understand before you borrow.</h1>
      <p>
        Session-only arithmetic using customer-entered assumptions. The initial
        figures are illustrative, not verified income or commitments. No
        interest rate, approved amount, eligibility, affordability decision,
        offer or application is inferred.
      </p>
      <form
        className="sb-panel"
        onSubmit={event => {
          event.preventDefault();
          try {
            setPlan(affordability(income, commitments, repayment));
            setReview(false);
            setEnded(false);
            setError("");
          } catch (issue) {
            setError((issue as Error).message);
          }
        }}
      >
        {[
          ["Monthly income in NGN", income, setIncome],
          [
            "Monthly essential costs and commitments in NGN",
            commitments,
            setCommitments,
          ],
          ["Proposed monthly repayment in NGN", repayment, setRepayment],
        ].map(([label, value, setter]) => (
          <label className="sb-field" key={label as string}>
            {label as string}
            <input
              inputMode="decimal"
              value={value as string}
              maxLength={12}
              onChange={event => {
                (setter as (value: string) => void)(event.target.value);
                reset();
              }}
            />
          </label>
        ))}
        <button className="sb-button" disabled={!sandbox}>
          Explain these assumptions
        </button>
      </form>
      {plan && (
        <article className="sb-panel">
          <h2>Assumption review, not a lending decision</h2>
          <p>
            Income: {formatMoney(plan.incomeMinor)}; costs and commitments:{" "}
            {formatMoney(plan.commitmentsMinor)}; proposed repayment:{" "}
            {formatMoney(plan.repaymentMinor)}.
          </p>
          <p>
            Remaining monthly amount:{" "}
            <strong>{formatMoney(plan.residualMinor)}</strong>
            {plan.shortfall
              ? " — these assumptions leave a shortfall."
              : ". A positive result does not establish affordability."}
          </p>
          <p>
            No allowance is made for interest changes, irregular income,
            unexpected costs, credit history, product terms or bank assessment.
          </p>
          {!review ? (
            <button
              className="sb-button secondary"
              onClick={() => setReview(true)}
            >
              Review an adviser request
            </button>
          ) : (
            <div className="sb-service-review">
              <h3>Unsent adviser request</h3>
              <p>
                Discuss the assumptions above with a bank adviser. No
                application, credit approval or decline is submitted. Inputs
                remain on this screen only.
              </p>
              <div className="sb-actions">
                <button
                  className="sb-button secondary"
                  onClick={() => {
                    setReview(false);
                    setEnded(false);
                  }}
                >
                  Cancel adviser review
                </button>
                <button className="sb-button" onClick={() => setEnded(true)}>
                  Check adviser handoff availability
                </button>
              </div>
              {ended && (
                <UnavailableEnding
                  title="Bank lending-adviser intake unavailable"
                  prefix={prefix}
                />
              )}
            </div>
          )}
        </article>
      )}
      {error && <ErrorNotice message={error} />}
    </>
  );
}
function SavingsPreparation({ sandbox }: { sandbox: boolean }) {
  const [asOf] = useState(() => new Date().toISOString().slice(0, 10));
  const [target, setTarget] = useState("100000");
  const [saved, setSaved] = useState("0");
  const [date, setDate] = useState("");
  const [plan, setPlan] = useState<ReturnType<typeof savingsPlan> | null>(null);
  const [error, setError] = useState("");
  return (
    <>
      <h1>A savings goal, not a mandate.</h1>
      <p>
        Session-only, zero-interest planning. As of {asOf} (UTC date). No
        product is opened, no deduction scheduled, and no bank balance is
        assumed. Inputs are not sent to a model or saved.
      </p>
      <form
        className="sb-panel"
        onSubmit={event => {
          event.preventDefault();
          try {
            setPlan(savingsPlan(target, saved, date, asOf));
            setError("");
          } catch (issue) {
            setPlan(null);
            setError((issue as Error).message);
          }
        }}
      >
        <label className="sb-field">
          Target amount in NGN
          <input
            inputMode="decimal"
            value={target}
            maxLength={12}
            onChange={event => {
              setTarget(event.target.value);
              setPlan(null);
            }}
          />
        </label>
        <label className="sb-field">
          Already saved in NGN
          <input
            inputMode="decimal"
            value={saved}
            maxLength={12}
            onChange={event => {
              setSaved(event.target.value);
              setPlan(null);
            }}
          />
        </label>
        <label className="sb-field">
          Target date
          <input
            type="date"
            value={date}
            onChange={event => {
              setDate(event.target.value);
              setPlan(null);
            }}
            required
          />
        </label>
        <div className="sb-actions">
          <button className="sb-button" disabled={!sandbox}>
            Review savings suggestion
          </button>
          <button
            type="button"
            className="sb-button secondary"
            onClick={() => {
              setPlan(null);
              setTarget("");
              setSaved("0");
              setDate("");
              setError("");
            }}
          >
            Reset plan
          </button>
        </div>
      </form>
      {plan && (
        <article className="sb-panel">
          <h2>Read-only savings suggestion</h2>
          <p>
            Target {formatMoney(plan.targetMinor)}; entered savings{" "}
            {formatMoney(plan.savedMinor)}; remaining{" "}
            {formatMoney(plan.remainingMinor)}.
          </p>
          <p>
            For {plan.weeks} weekly contributions through {plan.targetDate}, set
            aside approximately{" "}
            <strong>{formatMoney(plan.weeklyMinor)} each week</strong>.
          </p>
          <p>
            Assumes zero interest, no fees and a final partial week counted as a
            full contribution. Each contribution rounds up to the nearest kobo.{" "}
            {plan.remainingMinor === "0"
              ? "Your entered savings already meet this target."
              : "Adjust the goal if this contribution is not comfortable."}
          </p>
          <p>
            No action taken. Automated savings and bank product setup are
            unavailable.
          </p>
        </article>
      )}
      {error && <ErrorNotice message={error} />}
    </>
  );
}
function Preferences() {
  const motion = useGuidanceMotion();
  return (
    <>
      <h1>Display, privacy and access</h1>
      <article className="sb-panel">
        <h2>Existing browser preferences</h2>
        <p>
          The actual light/dark display control is always in the header.{" "}
          <a href="#sb-customer-display-mode">Go to Dark mode switch</a>
        </p>
        <label className="sb-field">
          Guidance motion
          <select
            value={motion.preference}
            onChange={event =>
              motion.choosePreference(
                event.target.value === "reduce" ? "reduce" : "system"
              )
            }
          >
            <option value="system">Use device preference</option>
            <option value="reduce">Reduce guidance motion</option>
          </select>
        </label>
        <p>
          Device reduced motion remains the minimum. These nonsensitive display
          preferences do not change signing deadlines, case authority or
          actions.
        </p>
      </article>
      <article className="sb-panel">
        <h2>Mobile-web, not native banking</h2>
        <p>
          This is a responsive web preview, not a native app or installable PWA.
          Offline access covers already-loaded screens only; cold offline launch
          is not guaranteed. No commands are queued or automatically replayed.
          Credentials, bank contact/KYC edits and bank notification preferences
          are unavailable.
        </p>
      </article>
    </>
  );
}
export function CustomerServices({
  view,
  prefix,
  data,
}: {
  view: CustomerView;
  prefix: string;
  data?: Bootstrap;
}) {
  const { user, scopeKey, scopeReady } = useAuth();
  if (scopeReady === false || !user || user.isActive === false)
    return <p role="status">Loading your authenticated services scope…</p>;
  return (
    <ScopedCustomerServices
      key={scopeKey}
      view={view}
      prefix={prefix}
      data={data}
    />
  );
}
function ScopedCustomerServices({
  view,
  prefix,
  data,
}: {
  view: CustomerView;
  prefix: string;
  data?: Bootstrap;
}) {
  const search = useSearch();
  if (view === "support")
    return <CustomerSupport key={search} prefix={prefix} />;
  if (view === "notifications") return <CustomerInbox prefix={prefix} />;
  const sandbox = data?.mode === "sandbox";
  return (
    <section className="sb-services">
      <div className="sb-service-breadcrumb">
        <Link href={`${prefix}/${prefix === "/app" ? "home" : "dashboard"}`}>
          Home
        </Link>{" "}
        / <Link href={`${prefix}/services`}>Services</Link>
      </div>
      {view === "services" ? (
        <>
          <h1>Your services directory</h1>
          <ServicesDirectory prefix={prefix} />
        </>
      ) : ["accounts", "profile", "beneficiaries"].includes(view) ? (
        <Directory
          view={view as "accounts" | "profile" | "beneficiaries"}
          prefix={prefix}
          sandbox={sandbox}
        />
      ) : view === "settings" ? (
        <Preferences />
      ) : view === "payments" ? (
        <BillPreparation data={data} prefix={prefix} />
      ) : view === "cards" ? (
        <CardPreparation prefix={prefix} sandbox={sandbox} />
      ) : view === "loans" ? (
        <LoanPreparation prefix={prefix} sandbox={sandbox} />
      ) : view === "savings" ? (
        <SavingsPreparation sandbox={sandbox} />
      ) : null}
      <p className="sb-service-meta">
        {CUSTOMER_GUIDANCE.version} · last reviewed {CUSTOMER_GUIDANCE.reviewed}{" "}
        · {CUSTOMER_GUIDANCE.source}
      </p>
    </section>
  );
}
