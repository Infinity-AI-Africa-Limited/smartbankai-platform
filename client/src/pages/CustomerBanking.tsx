import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  Eye,
  EyeOff,
  Landmark,
  Plus,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { formatMoney, statusLabels, type IntentResult } from "@shared/banking";
import { BankShell } from "@/components/banking/BankShell";
import {
  AskComposer,
  ErrorNotice,
  Insight,
  TransferForm,
  type Bootstrap,
} from "@/components/banking/TaskCards";
import { ReviewPanel } from "@/components/banking/ReviewPanel";

function AccountPanel({ data, prefix }: { data: Bootstrap; prefix: string }) {
  const [visible, setVisible] = useState(true);
  const total = data.accounts.reduce(
    (sum, a) => sum + Number(a.balanceMinor),
    0
  );
  return (
    <aside className="sb-home-aside">
      <section className="sb-account-card">
        <div className="sb-account-top">
          <span>
            <Wallet size={16} /> YOUR MONEY AT A GLANCE
          </span>
          <button
            className="sb-icon-button"
            aria-label={visible ? "Hide balances" : "Show balances"}
            onClick={() => setVisible(v => !v)}
          >
            {visible ? <Eye size={17} /> : <EyeOff size={17} />}
          </button>
        </div>
        <small>Total sample balance</small>
        <strong className="sb-balance">
          {visible ? formatMoney(String(total)) : "₦ ••••••"}
        </strong>
        <span className="sb-account-meta">
          <span className="sb-dot" />
          Across {data.accounts.length} sample accounts
        </span>
        <div className="sb-account-lines">
          {data.accounts.map(a => (
            <div key={a.id}>
              <div>
                <span>{a.name}</span>
                <small>{a.maskedAccount}</small>
              </div>
              <strong>
                {visible ? formatMoney(a.balanceMinor) : "••••••"}
              </strong>
            </div>
          ))}
        </div>
        <div className="sb-account-actions">
          <Link href={`${prefix}/transfer`}>
            <ArrowUpRight size={17} />
            Transfer
          </Link>
          <Link href={`${prefix}/transactions`}>
            <ReceiptText size={16} />
            Activity
          </Link>
        </div>
        <div className="sb-account-art" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      </section>
      <section className="sb-control-card">
        <div className="sb-shield">
          <ShieldCheck size={23} />
        </div>
        <h3>
          Helpful by design.
          <br />
          Yours to decide.
        </h3>
        <p>
          SmartBank can explain and prepare. Only you can authorise. A payment
          is complete only when the bank confirms it.
        </p>
        <Link href={`${prefix}/help`}>
          How you stay in control <ArrowUpRight size={14} />
        </Link>
      </section>
    </aside>
  );
}
function Activity({
  data,
  prefix,
  compact = false,
}: {
  data: Bootstrap;
  prefix: string;
  compact?: boolean;
}) {
  const cases = trpc.banking.cases.useQuery();
  return (
    <section className="sb-panel sb-activity">
      <div className="sb-section-head">
        <div>
          <span className="sb-eyebrow">
            {compact ? "A QUICK LOOK" : "YOUR ACCOUNT STORY"}
          </span>
          <h2>{compact ? "Recent activity" : "Activity & approval cases"}</h2>
        </div>
        {compact && (
          <Link href={`${prefix}/transactions`}>
            View all <ArrowUpRight size={15} />
          </Link>
        )}
      </div>
      {!compact && (
        <>
          <h3 className="sb-subhead">Your approval cases</h3>
          {cases.isLoading ? (
            <p role="status">Loading cases…</p>
          ) : cases.error ? (
            <ErrorNotice
              message="We could not load approval cases. Refresh before preparing a replacement payment."
              retry={() => {
                void cases.refetch();
              }}
            />
          ) : !cases.data?.length ? (
            <div className="sb-empty">
              <ShieldCheck size={24} />
              <p>
                No approval cases yet. A transfer starts with a review, never
                with an AI action.
              </p>
            </div>
          ) : (
            <div className="sb-case-list">
              {cases.data.map(c => (
                <Link key={c.id} href={`${prefix}/review/${c.id}`}>
                  <span className="sb-transaction-icon">
                    <ArrowUpRight size={18} />
                  </span>
                  <span>
                    <strong>{c.envelope.beneficiaryName}</strong>
                    <small>{statusLabels[c.status]} · sandbox</small>
                  </span>
                  <span>
                    <strong>{formatMoney(c.envelope.amountMinor)}</strong>
                    <small>{new Date(c.createdAt).toLocaleDateString()}</small>
                  </span>
                  <ChevronRight size={16} />
                </Link>
              ))}
            </div>
          )}
          <h3 className="sb-subhead">Sample statement · 5–9 December 2026</h3>
        </>
      )}
      <div className="sb-transaction-list">
        {data.activity.slice(0, compact ? 3 : 20).map(a => (
          <div className="sb-transaction-row" key={a.id}>
            <span
              className={`sb-transaction-icon ${a.direction === "credit" ? "incoming" : ""}`}
            >
              {a.direction === "credit" ? (
                <ArrowDownLeft size={18} />
              ) : (
                <ArrowUpRight size={18} />
              )}
            </span>
            <span>
              <strong>{a.name}</strong>
              <small>
                {a.category} ·{" "}
                {new Date(`${a.date}T12:00:00Z`).toLocaleDateString("en-GB", {
                  month: "short",
                  day: "numeric",
                })}
              </small>
            </span>
            <span>
              <strong className={a.direction === "credit" ? "sb-mint" : ""}>
                {a.direction === "credit" ? "+" : "−"}
                {formatMoney(a.amountMinor)}
              </strong>
              {a.review && (
                <small className="sb-amber">Marked for review</small>
              )}
            </span>
          </div>
        ))}
      </div>
      <small className="sb-statement-note">
        Sample transactions are separate from simulated transfer cases. The
        simulator does not debit these balances.
      </small>
    </section>
  );
}
export default function CustomerBanking() {
  const [location, navigate] = useLocation();
  const { user } = useAuth();
  const mobile = location.startsWith("/app");
  const prefix = mobile ? "/app" : "/banking";
  const view = location.split("/")[2] ?? "dashboard";
  const caseId = view === "review" ? location.split("/")[3] : undefined;
  const bootstrap = trpc.banking.bootstrap.useQuery(undefined, {
    enabled: !!user,
    retry: false,
  });
  const currentCase = trpc.banking.case.useQuery(
    { caseId: caseId ?? "00000000-0000-4000-8000-000000000000" },
    {
      enabled: !!user && !!caseId,
      retry: false,
      refetchInterval: caseId ? 12_000 : false,
    }
  );
  const [answer, setAnswer] = useState<{
    result: IntentResult;
    original: string;
    key: number;
  } | null>(null);
  const [activitySearch, setActivitySearch] = useState("");
  const data = bootstrap.data;
  const home = ["dashboard", "home", "login"].includes(view);
  const help = ["help", "cards", "loans", "payments"].includes(view);
  const prepared = (id: string) => {
    void trpc;
    navigate(`${prefix}/review/${id}`);
  };
  const result = answer && (
    <div className="sb-answer" key={answer.key}>
      <div className="sb-customer-request">
        <span>You asked</span>
        <p>{answer.original}</p>
        <button aria-label="Dismiss answer" onClick={() => setAnswer(null)}>
          ×
        </button>
      </div>
      <div className="sb-answer-intro">
        <span className="sb-assistant-mark">
          <Sparkles size={16} />
        </span>
        <p>{answer.result.message}</p>
      </div>
      {answer.result.intent === "transfer" && data ? (
        <TransferForm
          key={answer.key}
          data={data}
          result={answer.result.transfer}
          onPrepared={prepared}
        />
      ) : (
        answer.result.card && <Insight card={answer.result.card} />
      )}
    </div>
  );
  return (
    <BankShell notice={data?.notice}>
      {bootstrap.isLoading && (
        <div className="sb-loading" role="status">
          Loading your banking workspace…
        </div>
      )}
      {bootstrap.error && (
        <ErrorNotice
          message={bootstrap.error.message}
          retry={() => {
            void bootstrap.refetch();
          }}
        />
      )}
      {data?.mode === "disconnected" && (
        <section className="sb-panel sb-disconnected">
          <Landmark size={36} />
          <h1>Connect your bank to begin.</h1>
          <p>
            Live accounts, enrolled authorisation credentials and core-banking
            services are not configured. No account data is fabricated and no
            transaction can be sent.
          </p>
          <Link href={`${prefix}/help`}>
            Read how SmartBank works <ArrowRight size={16} />
          </Link>
        </section>
      )}
      {data?.mode === "sandbox" && (
        <>
          {home && (
            <>
              <div className="sb-page-top">
                <span className="sb-eyebrow">
                  YOUR EVERYDAY BANKING, SIMPLIFIED
                </span>
                <span className="sb-date">
                  {new Date().toLocaleDateString("en-GB", {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                  })}
                </span>
              </div>
              <div className="sb-home-grid">
                <div className="sb-home-main">
                  <section className="sb-hero">
                    <p className="sb-greeting">
                      Good to see you, {data.customerName}{" "}
                      <span className="sb-wave">/</span>
                    </p>
                    <h1>
                      Your money.
                      <br />
                      <span>A little more understood.</span>
                    </h1>
                    <p className="sb-hero-description">
                      Move money. Make sense of your spending.
                      <br className="sb-desktop-only" /> Start with a question,
                      stay in control.
                    </p>
                    <AskComposer
                      onResult={(r, original) =>
                        setAnswer({ result: r, original, key: Date.now() })
                      }
                    />
                  </section>
                  {result || (
                    <>
                      <div className="sb-section-head sb-explore-heading">
                        <h2>A little help with your day</h2>
                        <span>Prepared for you</span>
                      </div>
                      <div className="sb-prompt-grid">
                        {[
                          {
                            type: "spending",
                            title: "Where did my money go?",
                            detail: "Make sense of your sample spending",
                            icon: ReceiptText,
                            prompt: "Explain my spending",
                          },
                          {
                            type: "bills",
                            title: "A heads-up on bills",
                            detail: "See what's coming up this week",
                            icon: Landmark,
                            prompt: "Show bills due this week",
                          },
                        ].map(c => (
                          <button
                            key={c.type}
                            className="sb-prompt-card"
                            onClick={() => {
                              navigate(`${prefix}/assistant`);
                              setActivitySearch(c.prompt);
                            }}
                          >
                            <span className="sb-prompt-icon">
                              <c.icon size={21} />
                            </span>
                            <h3>{c.title}</h3>
                            <p>{c.detail}</p>
                            <span>
                              Let's take a look <ArrowUpRight size={15} />
                            </span>
                          </button>
                        ))}
                      </div>
                      <Activity data={data} prefix={prefix} compact />
                    </>
                  )}
                </div>
                <AccountPanel data={data} prefix={prefix} />
              </div>
            </>
          )}
          {view === "assistant" && (
            <div className="sb-assistant-page">
              <div className="sb-breadcrumb">
                <Link href={`${prefix}/${mobile ? "home" : "dashboard"}`}>
                  Home
                </Link>
                <ChevronRight size={12} />
                Ask SmartBank
              </div>
              <div className="sb-assistant-heading">
                <span className="sb-large-spark">
                  <Sparkles size={28} />
                </span>
                <span className="sb-eyebrow">
                  A CONVERSATION, WITH YOU IN CHARGE
                </span>
                <h1>
                  What would you like
                  <br />
                  to do today?
                </h1>
                <p>
                  Tell SmartBank the goal. Check the details.
                  <br />
                  You make every important decision.
                </p>
              </div>
              <AskComposer
                key={activitySearch || "ask"}
                initial={activitySearch}
                onResult={(r, original) =>
                  setAnswer({ result: r, original, key: Date.now() })
                }
              />
              {result}
              <div className="sb-assistant-disclosure">
                <ShieldCheck size={15} />
                <p>
                  This preview uses approved, bounded task routing and sample
                  data. The live ML advisory service is not connected. Never
                  enter a PIN, OTP or private key.
                </p>
              </div>
            </div>
          )}
          {view === "transfer" && (
            <>
              <div className="sb-page-heading">
                <span className="sb-eyebrow">MOVE MONEY, WITH CONFIDENCE</span>
                <h1>A transfer starts with you.</h1>
                <p>
                  The standard transfer journey works without the conversation
                  layer.
                </p>
              </div>
              <div className="sb-standard-grid">
                <TransferForm
                  key={location}
                  data={data}
                  onPrepared={prepared}
                />
                <div className="sb-transfer-guide">
                  <ShieldCheck size={30} />
                  <h2>
                    No surprises.
                    <br />
                    No hidden decisions.
                  </h2>
                  <p>
                    The next screen shows the exact beneficiary, amount, fee,
                    account and timing. Those details are locked before you
                    authorise.
                  </p>
                  <ol>
                    <li>Prepare the details</li>
                    <li>Review and authorise</li>
                    <li>Confirm and check the result</li>
                  </ol>
                  <Link href={`${prefix}/assistant`}>
                    Prefer to ask instead? <ArrowUpRight size={15} />
                  </Link>
                </div>
              </div>
            </>
          )}
          {view === "review" &&
            (currentCase.isLoading ? (
              <div className="sb-loading" role="status">
                Loading the trusted review…
              </div>
            ) : currentCase.error ? (
              <ErrorNotice
                message={currentCase.error.message}
                retry={() => {
                  void currentCase.refetch();
                }}
              />
            ) : currentCase.data ? (
              <ReviewPanel
                key={currentCase.data.id}
                state={currentCase.data}
                data={data}
                prefix={prefix}
                refresh={() => {
                  void currentCase.refetch();
                }}
              />
            ) : null)}
          {view === "transactions" && (
            <>
              <div className="sb-page-heading">
                <span className="sb-eyebrow">EVERY STEP, IN ONE PLACE</span>
                <h1>Your money has a story.</h1>
                <p>
                  Track your approval cases and explore the illustrative
                  statement.
                </p>
              </div>
              <Activity data={data} prefix={prefix} />
            </>
          )}
        </>
      )}
      {help && data && (
        <div className="sb-help-page">
          <div className="sb-page-heading">
            <span className="sb-eyebrow">CLEAR ANSWERS. HUMAN CONTROL.</span>
            <h1>
              {view === "cards"
                ? "Your cards stay under your control."
                : view === "loans"
                  ? "Understand before you borrow."
                  : view === "payments"
                    ? "Bills, without the guesswork."
                    : "A little clarity goes a long way."}
            </h1>
            <p>
              {["cards", "loans", "payments"].includes(view)
                ? "Live card servicing, lending and bill-payment adapters are not connected. No card change, loan application or bill payment can be submitted from this preview."
                : "SmartBank helps you prepare and understand. Your bank retains authority over your account."}
            </p>
          </div>
          <div className="sb-help-grid">
            {[
              {
                title: "Can SmartBank send money by itself?",
                text: "No. A conversation only prepares a proposal. You review locked details, authorise with an eligible credential, and explicitly confirm before a separate execution gate checks the payment.",
              },
              {
                title: "What if my hardware key is unavailable?",
                text: "An already-enrolled mobile signing credential can be used if it meets the same policy. A login OTP does not automatically qualify. Switching supersedes the old challenge; deadlines and failure counts stay in force.",
              },
              {
                title: "What if the bank response is lost?",
                text: "The case remains unresolved with the same execution identity. Check its existing status. Do not resend the payment or assume that a timeout means failure.",
              },
              {
                title: "How do I reach a person?",
                text: "Use the contact details on your bank's official app, website or card. A live bank support channel is not connected in this preview. Never share a PIN, OTP, seed or private key in a chat.",
              },
            ].map(c => (
              <article className="sb-panel" key={c.title}>
                <CircleHelp size={22} />
                <h2>{c.title}</h2>
                <p>{c.text}</p>
              </article>
            ))}
          </div>
          <Link className="sb-button" href={`${prefix}/assistant`}>
            Ask a banking question <Sparkles size={17} />
          </Link>
        </div>
      )}
    </BankShell>
  );
}
