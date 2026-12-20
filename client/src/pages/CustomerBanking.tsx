import { useEffect, useRef, useState } from "react";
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
import { type IntentResult } from "@shared/banking";
import { BankShell } from "@/components/banking/BankShell";
import { displayNgn } from "@shared/activity-summary";
import { serverClockOffset } from "@shared/server-clock";
import {
  AskComposer,
  ErrorNotice,
  Insight,
  TransferForm,
  type Bootstrap,
} from "@/components/banking/TaskCards";
import { ReviewPanel } from "@/components/banking/ReviewPanel";
import { Activity } from "@/components/banking/Activity";
import { ActivityNavigation } from "@/components/banking/ActivityNavigation";
import { SpendingDonut } from "@/components/banking/SpendingDonut";
import { ConnectionNotice } from "@/components/banking/ConnectionNotice";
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

function AccountPanel({
  data,
  prefix,
  visible,
  toggleVisible,
}: {
  data: Bootstrap;
  prefix: string;
  visible: boolean;
  toggleVisible: () => void;
}) {
  const total = data.accounts.reduce(
    (sum, a) => sum + BigInt(a.balanceMinor),
    BigInt(0)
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
            aria-pressed={!visible}
            onClick={toggleVisible}
          >
            {visible ? <Eye size={17} /> : <EyeOff size={17} />}
          </button>
        </div>
        <small>Total sample balance</small>
        <strong className="sb-balance">
          {visible ? displayNgn(String(total)) : "₦ ••••••"}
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
              <strong>{visible ? displayNgn(a.balanceMinor) : "••••••"}</strong>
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
function useCustomerBootstrap(enabled: boolean) {
  return trpc.banking.bootstrap.useQuery(undefined, {
    enabled,
    retry: false,
    refetchOnReconnect: false,
  });
}
export default function CustomerBanking() {
  const { user } = useAuth();
  const bootstrap = useCustomerBootstrap(!!user);
  return (
    <BankShell
      notice={
        bootstrap.data?.notice ??
        (bootstrap.error
          ? "Workspace status unavailable · refresh to check; live bank status is unverified."
          : undefined)
      }
    >
      {/* Reset principal-owned state without resetting the shell's sign-out guard. */}
      <CustomerWorkspace key={user?.id ?? "signed-out"} bootstrap={bootstrap} />
    </BankShell>
  );
}
function CustomerWorkspace({
  bootstrap,
}: {
  bootstrap: ReturnType<typeof useCustomerBootstrap>;
}) {
  const [location, navigate] = useLocation();
  const { user } = useAuth();
  const online = useBrowserOnline();
  const activityView = useActivityViewState();
  const [balancesVisible, setBalancesVisible] = useState(true);
  const [intentPending, setIntentPending] = useState(false);
  const [preparePending, setPreparePending] = useState(false);
  const [conversationCleared, setConversationCleared] = useState(false);
  const mobile = location.startsWith("/app");
  const prefix = mobile ? "/app" : "/banking";
  const view = location.split("/")[2] ?? "dashboard";
  const caseId = view === "review" ? location.split("/")[3] : undefined;
  const currentCase = trpc.banking.case.useQuery(
    { caseId: caseId ?? "00000000-0000-4000-8000-000000000000" },
    {
      enabled: !!user && !!caseId,
      retry: false,
      refetchOnReconnect: false,
      refetchInterval: caseId ? 12_000 : false,
    }
  );
  type Answer = { result: IntentResult; original: string; key: number };
  const [conversation, setConversation] = useState<{
    answer: Answer | null;
    previous: { original: string; message: string }[];
  }>({ answer: null, previous: [] });
  const answer = conversation.answer;
  const nextAnswer = useRef(0);
  const responseHeading = useRef<HTMLHeadingElement>(null);
  const receiveAnswer = (result: IntentResult, original: string) => {
    setConversationCleared(false);
    const key = ++nextAnswer.current;
    setConversation(previous => ({
      answer: { result, original, key },
      previous: previous.answer
        ? [
            ...previous.previous,
            {
              original: previous.answer.original,
              message: previous.answer.result.message,
            },
          ].slice(-3)
        : previous.previous,
    }));
  };
  useEffect(() => {
    if (answer) responseHeading.current?.focus();
  }, [answer?.key]);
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
      <h2 className="sb-response-heading" tabIndex={-1} ref={responseHeading}>
        Let's work through that
      </h2>
      {conversation.previous.length > 0 && (
        <details className="sb-conversation-history">
          <summary>
            Earlier in this conversation ({conversation.previous.length})
          </summary>
          <p>
            On this screen only. Earlier replies are context, not active payment
            instructions.
          </p>
          <ol>
            {conversation.previous.map((turn, index) => (
              <li key={index}>
                <strong>You: {turn.original}</strong>
                <p>SmartBank: {turn.message}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
      <div className="sb-customer-request">
        <span>You asked</span>
        <p>{answer.original}</p>
        <button
          aria-label="Clear conversation on this screen"
          disabled={intentPending || preparePending}
          onClick={event => {
            if (intentPending || preparePending) return;
            const composer = event.currentTarget
              .closest("main")
              ?.querySelector<HTMLTextAreaElement>(
                'textarea[aria-label="Ask SmartBank"]'
              );
            setConversation({ answer: null, previous: [] });
            setConversationCleared(true);
            composer?.focus();
          }}
        >
          ×
        </button>
      </div>
      <div className="sb-answer-intro" role="status">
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
          disabled={intentPending}
          onPendingChange={setPreparePending}
        />
      ) : (
        answer.result.card && (
          <>
            <Insight card={answer.result.card} />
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
  return (
    <>
      {bootstrap.isLoading && online && (
        <div className="sb-loading" role="status">
          Loading your banking workspace…
        </div>
      )}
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
      <p className="sb-sr-only" role="status">
        {conversationCleared
          ? "Conversation cleared from this screen. You can start a new request."
          : ""}
      </p>
      {data?.mode === "disconnected" && !help && (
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
                  <section
                    className="sb-mobile-balance"
                    aria-label="Your sample accounts"
                  >
                    <div>
                      <small>Total sample balance</small>
                      <strong>
                        {balancesVisible
                          ? displayNgn(
                              data.accounts
                                .reduce(
                                  (sum, a) => sum + BigInt(a.balanceMinor),
                                  BigInt(0)
                                )
                                .toString()
                            )
                          : "₦ ••••••"}
                      </strong>
                      <Link href={`${prefix}/transactions`}>
                        View sample activity <ChevronRight size={14} />
                      </Link>
                    </div>
                    <button
                      type="button"
                      className="sb-icon-button"
                      aria-label={
                        balancesVisible ? "Hide balances" : "Show balances"
                      }
                      aria-pressed={!balancesVisible}
                      onClick={() => setBalancesVisible(value => !value)}
                    >
                      {balancesVisible ? (
                        <Eye size={19} />
                      ) : (
                        <EyeOff size={19} />
                      )}
                    </button>
                  </section>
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
                      onResult={receiveAnswer}
                      disabled={preparePending}
                      onPendingChange={setIntentPending}
                    />
                  </section>
                  <nav
                    className="sb-quick-actions"
                    aria-label="Everyday banking tasks"
                  >
                    <Link href={`${prefix}/transfer`}>
                      <ArrowUpRight size={20} />
                      <span>Send money</span>
                    </Link>
                    <Link href={`${prefix}/transactions`}>
                      <ReceiptText size={20} />
                      <span>Find a transaction</span>
                    </Link>
                    <Link href={`${prefix}/payments`}>
                      <Landmark size={20} />
                      <span>
                        Bills & payments<small>Not connected</small>
                      </span>
                    </Link>
                    <Link href={`${prefix}/help`}>
                      <CircleHelp size={20} />
                      <span>Get help</span>
                    </Link>
                  </nav>
                  {result}
                  <section
                    className="sb-panel sb-dashboard-spending-controls"
                    aria-label="Dashboard spending filters"
                  >
                    {activityView.source === "samples" ? (
                      <>
                        <details className="sb-spending-options">
                          <summary>Refine sample spending</summary>
                          <p>
                            Shared with Activity. All matching sample debits
                            appear in the chart.
                          </p>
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
                        </details>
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
                  {!result && (
                    <>
                      <div className="sb-section-head sb-explore-heading">
                        <h2>A little help with your day</h2>
                        <span>Explore sample insights</span>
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
                    </>
                  )}
                  <Activity
                    data={data}
                    prefix={prefix}
                    compact
                    view={activityView}
                  />
                </div>
                <AccountPanel
                  data={data}
                  prefix={prefix}
                  visible={balancesVisible}
                  toggleVisible={() => setBalancesVisible(value => !value)}
                />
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
                onResult={receiveAnswer}
                disabled={preparePending}
                onPendingChange={setIntentPending}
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
            ) : currentCase.data ? (
              <ReviewPanel
                key={currentCase.data.id}
                state={currentCase.data}
                data={data}
                prefix={prefix}
                serverClockOffsetMs={serverClockOffset(
                  bootstrap.data?.serverNow,
                  bootstrap.dataUpdatedAt
                )}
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
              <Activity data={data} prefix={prefix} view={activityView} />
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
    </>
  );
}
