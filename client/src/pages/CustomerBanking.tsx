import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  Eye,
  EyeOff,
  Landmark,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { formatMoney, type IntentResult } from "@shared/banking";
import { BankShell } from "@/components/banking/BankShell";
import {
  AskComposer,
  ErrorNotice,
  Insight,
  TransferForm,
  type Bootstrap,
} from "@/components/banking/TaskCards";
import { ReviewPanel } from "@/components/banking/ReviewPanel";
import { Activity } from "@/components/banking/Activity";
import {
  DashboardActivitySkeleton,
  showDashboardActivitySkeleton,
} from "@/components/banking/DashboardActivitySkeleton";
import { ActivityNavigation } from "@/components/banking/ActivityNavigation";
import { SpendingDonut } from "@/components/banking/SpendingDonut";
import { ConnectionNotice } from "@/components/banking/ConnectionNotice";
import {
  CustomerServices,
  ServicesDirectory,
} from "@/components/banking/CustomerServices";
import { customerRoute, SERVICE_VIEWS } from "@shared/customer-services";
import { useCustomerNavigation } from "@/hooks/customer/useCustomerNavigation";
import {
  useActivityViewState,
  sampleViewRows,
  sampleViewError,
} from "@/hooks/useActivityViewState";
import { useBrowserOnline } from "@/hooks/useBrowserOnline";
import { customerReadErrorMessage } from "@shared/customer-availability";
import { activityNavigationSummary } from "@shared/activity-navigation";
import {
  emptySpendingRefinement,
  spendingRefinementSummary,
} from "@shared/spending-refinement";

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
                <Link href={`${prefix}/accounts`}>{a.name}</Link>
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
export default function CustomerBanking() {
  const { user, scopeKey, scopeReady } = useAuth();
  if (scopeReady === false || !user || user.isActive === false)
    return (
      <BankShell>
        <p role="status">
          Your authenticated workspace is unavailable until its scope is loaded.
        </p>
      </BankShell>
    );
  return <ScopedCustomerBanking key={scopeKey} />;
}

function ScopedCustomerBanking() {
  const [location, navigate] = useLocation();
  const { user } = useAuth();
  const online = useBrowserOnline();
  const activityView = useActivityViewState();
  const mobile = location.startsWith("/app");
  const prefix = mobile ? "/app" : "/banking";
  const route = customerRoute(location);
  const view = route.view;
  const caseId = route.caseId;
  const bootstrap = trpc.banking.bootstrap.useQuery(undefined, {
    enabled: !!user,
    retry: false,
    refetchOnReconnect: false,
  });
  useCustomerNavigation(location, !!user && !!bootstrap.data);
  const currentCase = trpc.banking.case.useQuery(
    { caseId: caseId ?? "00000000-0000-4000-8000-000000000000" },
    {
      enabled: !!user && !!caseId,
      retry: false,
      refetchOnReconnect: false,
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
  const home = ["dashboard", "home", "login"].includes(view ?? "");
  const help = view === "help";
  const service = !!view && (SERVICE_VIEWS as readonly string[]).includes(view);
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
        answer.result.card && (
          <>
            <Insight card={answer.result.card} />
            {answer.result.card.type !== "activity" && (
              <div className="sb-services sb-service-links">
                <Link
                  href={`${prefix}/${answer.result.card.type === "bills" ? "payments" : answer.result.card.type === "credit" ? "loans" : answer.result.card.type === "balance" ? "accounts" : "support"}`}
                >
                  Open related service / get help
                </Link>
                <Link href={`${prefix}/savings`}>
                  Review a savings suggestion
                </Link>
              </div>
            )}
            {answer.result.card.type === "activity" && (
              <Link
                className="sb-button secondary"
                href={`${prefix}/transactions`}
              >
                Open read-only Activity filter <ReceiptText size={16} />
              </Link>
            )}
          </>
        )
      )}
    </div>
  );
  const loadingRecent = showDashboardActivitySkeleton({
    home: ["dashboard", "home"].includes(view ?? ""),
    hasData: !!data,
    pending: bootstrap.isPending,
    fetchStatus: bootstrap.fetchStatus,
    online,
    hasError: !!bootstrap.error,
  });
  return (
    <BankShell
      notice={
        data?.notice ??
        (bootstrap.error
          ? "Workspace status unavailable · refresh to check; live bank status is unverified."
          : undefined)
      }
    >
      {bootstrap.isLoading && online && (
        <div className={loadingRecent ? "sr-only" : "sb-loading"} role="status">
          Loading your banking workspace…
        </div>
      )}
      {loadingRecent && <DashboardActivitySkeleton />}
      {bootstrap.error && (
        <ErrorNotice
          message={customerReadErrorMessage(
            "workspace",
            online,
            bootstrap.error.data?.code
          )}
          retry={
            online
              ? () => {
                  void bootstrap.refetch();
                }
              : undefined
          }
        />
      )}
      {(data || !online) && (
        <ConnectionNotice
          integration={data?.integration}
          mode={data?.mode}
          online={online}
          prefix={prefix}
        />
      )}
      {data?.mode === "disconnected" && !help && !service && !!view && (
        <section className="sb-panel sb-disconnected">
          <Landmark size={36} />
          <h1>Your live banking workspace is unavailable.</h1>
          <p>
            Your bank has not connected live accounts, enrolled signing
            credentials or payments. Balances and spending are unavailable, not
            zero. No transaction can be sent. You can still read how SmartBank
            keeps you in control.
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
                  <section
                    className="sb-panel sb-dashboard-spending-controls"
                    aria-label="Dashboard spending filters"
                  >
                    <h2>Explore your sample spending</h2>
                    <p>
                      These session-only filters are shared with Activity. The
                      donut uses every matching sample entry; recent activity
                      shows up to three.
                    </p>
                    {activityView.source === "samples" ? (
                      <>
                        <ActivityNavigation view={activityView} />
                        <label className="sb-dashboard-category">
                          Spending category
                          <select
                            aria-label="Spending category"
                            value={activityView.refinement.category}
                            onChange={event =>
                              activityView.setRefinement(previous => ({
                                ...previous,
                                category: event.target.value,
                              }))
                            }
                          >
                            <option value="">All categories</option>
                            {Array.from(
                              new Set(data.activity.map(row => row.category))
                            )
                              .sort()
                              .map(category => (
                                <option key={category} value={category}>
                                  {category}
                                </option>
                              ))}
                          </select>
                        </label>
                        {(activityView.applied ||
                          activityView.refinement.from ||
                          activityView.refinement.to) && (
                          <div className="sb-filter-chips">
                            {[
                              ...(activityView.applied?.summary ?? []),
                              ...spendingRefinementSummary(
                                activityView.refinement
                              ),
                            ].map((text, index) => (
                              <span key={`${index}:${text}`}>{text}</span>
                            ))}
                          </div>
                        )}
                        {sampleViewError(data.activity, activityView) ||
                        activityView.clarification ? (
                          <p className="sb-empty" role="status">
                            Spending summary unavailable. Correct or clear the
                            applied filters in Activity.
                          </p>
                        ) : (
                          <SpendingDonut
                            rows={sampleViewRows(data.activity, activityView)}
                            constraints={[
                              ...(activityView.applied?.summary ?? []),
                              ...spendingRefinementSummary(
                                activityView.refinement
                              ),
                              ...activityNavigationSummary(
                                activityView.keyword,
                                activityView.sort
                              ),
                            ]}
                          />
                        )}
                      </>
                    ) : (
                      <p className="sb-empty">
                        Approval cases are not bank spending. Choose sample
                        spending to view this chart.
                      </p>
                    )}
                    <div className="sb-dashboard-filter-actions">
                      <button
                        type="button"
                        className="sb-text-button"
                        onClick={() => {
                          activityView.setSource("samples");
                          activityView.setKeyword("");
                          activityView.setSort("original");
                          activityView.setDraft("");
                          activityView.setApplied(undefined);
                          activityView.setClarification("");
                          activityView.setRefinement(emptySpendingRefinement());
                          activityView.setBadDateInput({
                            from: false,
                            to: false,
                          });
                          activityView.setDateInputVersion(
                            previous => previous + 1
                          );
                        }}
                      >
                        Reset to all sample spending
                      </button>
                      <Link href={`${prefix}/transactions`}>
                        Date & natural-language filters{" "}
                        <ArrowUpRight size={14} />
                      </Link>
                    </div>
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
                            detail: "Sample due dates · December 2026",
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
                      <Activity
                        data={data}
                        prefix={prefix}
                        compact
                        view={activityView}
                      />
                    </>
                  )}
                </div>
                <AccountPanel data={data} prefix={prefix} />
              </div>
              <ServicesDirectory prefix={prefix} compact />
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
              <Link
                className="sb-activity-shortcut"
                href={`${prefix}/transactions`}
              >
                Looking for a transaction? Filter Activity in your own words{" "}
                <ArrowUpRight size={15} />
              </Link>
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
                message={customerReadErrorMessage(
                  "review",
                  online,
                  currentCase.error.data?.code
                )}
                retry={
                  online
                    ? () => {
                        void currentCase.refetch();
                      }
                    : undefined
                }
              />
            ) : currentCase.data &&
              currentCase.data.userId === user?.id &&
              currentCase.data.tenantId ===
                (user?.tenantId ??
                  (["platform_owner", "admin"].includes(user?.role ?? "")
                    ? 0
                    : undefined)) ? (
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
          {(view === "transactions" || view === "statements") && (
            <>
              <div className="sb-page-heading">
                <span className="sb-eyebrow">EVERY STEP, IN ONE PLACE</span>
                <h1>
                  {view === "statements"
                    ? "Sample reports, not bank statements."
                    : "Your money has a story."}
                </h1>
                <p>
                  Track your approval cases and explore the illustrative
                  statement.
                </p>
                {view === "statements" && (
                  <p>
                    The six illustrative entries are unassigned to any account.
                    Reuse the Activity filters and existing local CSV/PDF below.
                    Official account-specific statements, opening/closing
                    balances and bank signatures are unavailable; ask your bank
                    through its verified channel.
                  </p>
                )}
              </div>
              <Activity data={data} prefix={prefix} view={activityView} />
            </>
          )}
        </>
      )}
      {service && view && (
        <CustomerServices
          key={`${prefix}/${view}`}
          view={view}
          prefix={prefix}
          data={data}
        />
      )}
      {!view && (
        <section className="sb-services sb-panel">
          <h1>This customer page does not exist.</h1>
          <p>
            Choose a known destination. No instruction or bank action was
            submitted.
          </p>
          <div className="sb-actions">
            <Link href={`${prefix}/${mobile ? "home" : "dashboard"}`}>
              Return home
            </Link>
            <Link href={`${prefix}/services`}>Open Services</Link>
            <Link href={`${prefix}/help`}>Get help</Link>
          </div>
        </section>
      )}
      {help && data && (
        <div className="sb-help-page">
          <div className="sb-page-heading">
            <span className="sb-eyebrow">CLEAR ANSWERS. HUMAN CONTROL.</span>
            <h1>A little clarity goes a long way.</h1>
            <p>
              SmartBank helps you prepare and understand. Your bank retains
              authority over your account.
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
          <div className="sb-services">
            <p>
              Internal experience guidance v2 · last reviewed 2026-12-10. This
              is not bank policy. Live bank support is unavailable; no emergency
              response is promised.
            </p>
            <Link className="sb-button" href={`${prefix}/support`}>
              Prepare internal support summary
            </Link>
          </div>
          {data.mode === "sandbox" ? (
            <Link className="sb-button" href={`${prefix}/assistant`}>
              Ask a banking question <Sparkles size={17} />
            </Link>
          ) : (
            <p>
              Ask is unavailable while live banking is disconnected. Read the
              static guidance above or review the internal support options.
            </p>
          )}
          <ServicesDirectory prefix={prefix} />
        </div>
      )}
    </BankShell>
  );
}
