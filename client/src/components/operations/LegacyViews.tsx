import { useState } from "react";
import { Link, useRoute } from "wouter";
import { trpc } from "@/lib/trpc";
import { useTenantScope } from "@/hooks/useTenantScope";
import { Button } from "@/components/ui/button";
import {
  OperationsPage,
  Panel,
  QueryState,
  TenantScopeBoundary,
  inputClass,
} from "./OperationsUI";
import { displayDate, maskIdentifier } from "./model";
import { ReadinessPanel } from "@/pages/tenant/OperationsWorkspace";

const readOptions = { retry: false };
const tableClass =
  "w-full text-left text-sm [&_th]:p-3 [&_td]:p-3 [&_th]:font-medium [&_th]:text-slate-400 [&_tr]:border-b [&_tr]:border-slate-700";
function ReviewLink({
  kind,
  rowRef,
}: {
  kind: "fraud_review" | "aml_review" | "credit_review";
  rowRef: string;
}) {
  const scope = useTenantScope();
  return (
    <Link
      className="text-cyan-300 underline"
      href={scope.href(
        `/tenant/workspace?tab=review&reviewKind=${kind}&rowRef=${encodeURIComponent(rowRef)}`
      )}
    >
      Open internal review for {rowRef}
    </Link>
  );
}

export function OverviewView({
  title = "Tenant overview",
}: {
  title?: string;
}) {
  const scope = useTenantScope();
  const query = trpc.tenantOverview.summary.useQuery(
    { tenantId: scope.tenantId ?? 0 },
    { ...readOptions, enabled: scope.status === "ready" }
  );
  return (
    <OperationsPage
      title={title}
      description="Observed counts from the selected tenant's SQL prototype records. Historical data is synthetic, not a live banking feed."
    >
      <QueryState
        loading={query.isLoading}
        error={query.error}
        retry={query.refetch}
      />
      {query.data && !query.error && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Stored customers", query.data.customerStats.total],
            ["Active customer records", query.data.customerStats.active],
            ["Stored transactions", query.data.txStats.total],
            ["Flagged sample records", query.data.txStats.flagged],
            [
              "Historical channel sessions",
              query.data.channelStats.totalSessions,
            ],
            ["SME customer records", query.data.customerStats.sme],
          ].map(([label, value]) => (
            <Panel title={String(label)} key={String(label)}>
              <p className="text-2xl font-semibold">{value}</p>
            </Panel>
          ))}
        </div>
      )}
      <Panel title="Working internal operations">
        <div className="flex gap-4 flex-wrap">
          {[
            "review",
            "support",
            "settings",
            "reports",
            "inbox",
            "readiness",
          ].map(tab => (
            <Link
              key={tab}
              className="text-cyan-300 underline"
              href={scope.href(`/tenant/workspace?tab=${tab}`)}
            >
              {tab}
            </Link>
          ))}
        </div>
      </Panel>
      <Button variant="outline" onClick={() => void query.refetch()}>
        Refresh observed counts
      </Button>
    </OperationsPage>
  );
}

export function CustomersView() {
  const scope = useTenantScope();
  return (
    <TenantScopeBoundary>
      <CustomersScoped key={scope.tenantId} />
    </TenantScopeBoundary>
  );
}
function CustomersScoped() {
  const scope = useTenantScope();
  const [offset, setOffset] = useState(0);
  const [search, setSearch] = useState("");
  const query = trpc.tenantCustomers.list.useQuery(
    { tenantId: scope.tenantId ?? 0, offset, limit: 50 },
    { ...readOptions, enabled: scope.status === "ready" }
  );
  const rows = query.data?.filter(row =>
    `${row.customerId} ${row.firstName} ${row.lastName} ${row.segment ?? ""} ${row.state ?? ""}`
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase())
  );
  return (
    <OperationsPage
      title="Customer records"
      description="Minimised synthetic customer records. Search is local to this loaded page and excludes BVN, NIN, account numbers and contact information."
    >
      <label className="block text-sm">
        Find customer reference, masked name, segment or state
        <input
          className={inputClass}
          maxLength={80}
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
      </label>
      <QueryState
        loading={query.isLoading}
        error={query.error}
        empty={rows?.length === 0}
        retry={query.refetch}
      />
      {rows && !query.error && (
        <>
          <p className="text-xs text-slate-400">
            {rows.length} matching of {query.data?.length} loaded rows · offset{" "}
            {offset} · at most 50 per page. Not an account-wide search.
          </p>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <caption className="sr-only">
                Scoped minimised synthetic customers
              </caption>
              <thead>
                <tr>
                  <th>Reference / masked name</th>
                  <th>Account</th>
                  <th>Segment</th>
                  <th>Stored risk rating</th>
                  <th>Active record</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id}>
                    <td>
                      <Link
                        className="text-cyan-300 underline"
                        href={scope.href(`/tenant/customers/${row.id}`)}
                      >
                        {row.customerId} · {row.firstName} {row.lastName}
                      </Link>
                    </td>
                    <td>{maskIdentifier(row.accountNumber)}</td>
                    <td>{row.segment ?? "Not recorded"}</td>
                    <td>{row.riskRating ?? "Not recorded"}</td>
                    <td>{row.isActive ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <div className="flex gap-3">
        <Button
          variant="outline"
          disabled={offset === 0 || query.isFetching}
          onClick={() => {
            setOffset(value => Math.max(0, value - 50));
            setSearch("");
          }}
        >
          Previous 50
        </Button>
        <Button
          variant="outline"
          disabled={!query.data || query.data.length < 50 || query.isFetching}
          onClick={() => {
            setOffset(value => value + 50);
            setSearch("");
          }}
        >
          Next 50
        </Button>
        <Button variant="outline" onClick={() => void query.refetch()}>
          Refresh customers
        </Button>
      </div>
    </OperationsPage>
  );
}

export function CustomerDetailView() {
  const scope = useTenantScope();
  const [, params] = useRoute("/tenant/customers/:id");
  const id = params?.id && /^[1-9]\d*$/.test(params.id) ? Number(params.id) : 0;
  const query = trpc.tenantCustomers.byId.useQuery(
    { id, tenantId: scope.tenantId },
    {
      ...readOptions,
      enabled: scope.status === "ready" && Number.isSafeInteger(id) && id > 0,
    }
  );
  const row = query.data;
  return (
    <OperationsPage
      title="Customer record"
      description="Stored synthetic details only; no invented churn, engagement or fraud scores and no calculated spending history."
    >
      <Link
        className="text-cyan-300 underline"
        href={scope.href("/tenant/customers")}
      >
        Back to customers
      </Link>
      {!id && <p role="alert">Invalid customer record reference.</p>}
      <QueryState
        loading={query.isLoading}
        error={query.error}
        empty={id > 0 && !query.isLoading && !query.error && !query.data}
        retry={query.refetch}
      />
      {row && row.tenantId === scope.tenantId && !query.error && (
        <Panel title={`${row.customerId} · ${row.firstName} ${row.lastName}`}>
          <dl className="grid gap-4 sm:grid-cols-2 text-sm">
            {[
              ["Masked account", maskIdentifier(row.accountNumber)],
              ["Account type", row.accountType],
              ["Segment", row.segment],
              ["Stored KYC tier (not verification)", row.kycLevel],
              ["Stored risk rating (synthetic)", row.riskRating],
              [
                "Stored credit score (synthetic, unvalidated)",
                row.creditScore ?? "Not recorded",
              ],
              ["Active record", row.isActive ? "Yes" : "No"],
              ["Preferred channel", row.preferredChannel],
              ["State", row.state],
              ["Created", displayDate(row.createdAt)],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt className="text-slate-400">{label}</dt>
                <dd className="mt-1">{value ?? "Not recorded"}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
      {row && row.tenantId !== scope.tenantId && (
        <p role="alert">
          This record is outside the selected tenant; details withheld.
        </p>
      )}
    </OperationsPage>
  );
}

export function TransactionsView({
  fraudOnly = false,
}: {
  fraudOnly?: boolean;
}) {
  const scope = useTenantScope();
  return (
    <TenantScopeBoundary>
      <TransactionsScoped key={scope.tenantId} fraudOnly={fraudOnly} />
    </TenantScopeBoundary>
  );
}
function TransactionsScoped({ fraudOnly }: { fraudOnly: boolean }) {
  const scope = useTenantScope();
  const [search, setSearch] = useState("");
  const query = trpc.tenantCustomers.transactions.useQuery(
    { tenantId: scope.tenantId ?? 0, limit: 100 },
    { ...readOptions, enabled: scope.status === "ready" }
  );
  const rows = query.data?.filter(
    row =>
      (!fraudOnly || row.fraudStatus !== "clean") &&
      `${row.transactionRef} ${row.channel} ${row.status} ${row.fraudStatus}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase())
  );
  return (
    <OperationsPage
      title={
        fraudOnly ? "Fraud Detection · internal review" : "Transaction records"
      }
      description="Latest 100 stored synthetic transactions at most; local filtering narrows only this loaded coverage. Stored risk/status values are not verified fraud findings or live payment outcomes."
    >
      <label className="block text-sm">
        Search loaded transaction reference, channel or status
        <input
          className={inputClass}
          value={search}
          maxLength={80}
          onChange={event => setSearch(event.target.value)}
        />
      </label>
      <QueryState
        loading={query.isLoading}
        error={query.error}
        empty={rows?.length === 0}
        retry={query.refetch}
      />
      {rows && !query.error && (
        <>
          <p className="text-xs text-slate-400">
            {rows.length} matching of {query.data?.length} loaded records. Not a
            live feed or complete ledger.
          </p>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <caption className="sr-only">
                Stored synthetic transactions
              </caption>
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Amount</th>
                  <th>Channel / date</th>
                  <th>Stored status</th>
                  <th>Stored fraud marker</th>
                  <th>Internal action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.id}>
                    <td className="break-all">{row.transactionRef}</td>
                    <td>
                      {row.currency ?? "NGN"} {row.amount}
                    </td>
                    <td>
                      {row.channel}
                      <br />
                      <span className="text-xs text-slate-400">
                        {displayDate(row.createdAt)}
                      </span>
                    </td>
                    <td>{row.status}</td>
                    <td>
                      {row.fraudStatus} · score{" "}
                      {row.riskScore ?? "Not recorded"}
                    </td>
                    <td>
                      <ReviewLink
                        kind="fraud_review"
                        rowRef={`transaction-${row.id}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Button variant="outline" onClick={() => void query.refetch()}>
        Refresh stored transactions
      </Button>
    </OperationsPage>
  );
}

export function AMLView({
  title = "AML · internal review",
}: {
  title?: string;
}) {
  const scope = useTenantScope();
  const query = trpc.compliance.amlAlerts.useQuery(
    { tenantId: scope.tenantId },
    { ...readOptions, enabled: scope.status === "ready" }
  );
  return (
    <OperationsPage
      title={title}
      description="Stored synthetic AML alert records. Opening a review creates a separate reasoned internal request; it does not resolve this source alert, file a SAR or make a regulatory decision."
    >
      <QueryState
        loading={query.isLoading}
        error={query.error}
        empty={query.data?.length === 0}
        retry={query.refetch}
      />
      {query.data && !query.error && (
        <>
          <p className="text-xs text-slate-400">
            Loaded {query.data.length} stored alert records; latest bounded
            backend coverage, not a regulatory register.
          </p>
          <div className="space-y-3">
            {query.data.map(row => (
              <Panel
                key={row.id}
                title={`Alert ${row.id} · ${row.alertType ?? "Type not recorded"}`}
              >
                <p className="text-sm">
                  Stored severity {row.severity} · source status {row.status}
                </p>
                <p className="text-xs text-slate-400">
                  Transaction reference {row.transactionRef ?? "Not recorded"} ·{" "}
                  {displayDate(row.createdAt)}
                </p>
                <ReviewLink kind="aml_review" rowRef={`aml-alert-${row.id}`} />
              </Panel>
            ))}
          </div>
        </>
      )}
      <Link
        className="block text-cyan-300 underline"
        href={scope.href("/tenant/workspace?tab=reports")}
      >
        Create an actual internal servicing report
      </Link>
      <Button variant="outline" onClick={() => void query.refetch()}>
        Refresh stored alerts
      </Button>
    </OperationsPage>
  );
}

export function CreditView() {
  const scope = useTenantScope();
  const query = trpc.credit.applications.useQuery(
    { tenantId: scope.tenantId },
    { ...readOptions, enabled: scope.status === "ready" }
  );
  return (
    <OperationsPage
      title="Credit Risk · internal review"
      description="Stored synthetic application records only. Historical labels are unvalidated sample data, not this system's approval or decline. No score computation, loan decision or disbursement is available here."
    >
      <QueryState
        loading={query.isLoading}
        error={query.error}
        empty={query.data?.length === 0}
        retry={query.refetch}
      />
      {query.data && !query.error && (
        <>
          <p className="text-xs text-slate-400">
            {query.data.length} applications in the backend's bounded
            stored-record coverage.
          </p>
          <div className="overflow-x-auto">
            <table className={tableClass}>
              <caption className="sr-only">
                Stored synthetic credit applications
              </caption>
              <thead>
                <tr>
                  <th>Application</th>
                  <th>Requested NGN</th>
                  <th>Stored score</th>
                  <th>Historical sample label</th>
                  <th>Internal action</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map(row => (
                  <tr key={row.id}>
                    <td>{row.applicationRef}</td>
                    <td>{row.requestedAmount ?? "Not recorded"}</td>
                    <td>{row.creditScore ?? "Not recorded"} (unvalidated)</td>
                    <td>{row.status}</td>
                    <td>
                      <ReviewLink
                        kind="credit_review"
                        rowRef={`credit-application-${row.id}`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Button variant="outline" onClick={() => void query.refetch()}>
        Refresh stored applications
      </Button>
    </OperationsPage>
  );
}

export function ChannelsView() {
  const scope = useTenantScope();
  const query = trpc.tenantChannels.sessions.useQuery(
    { tenantId: scope.tenantId ?? 0, limit: 50 },
    { ...readOptions, enabled: scope.status === "ready" }
  );
  return (
    <OperationsPage
      title="Channel session records"
      description="Latest 50 historical synthetic session records. An 'active' stored label is not a present connection or current-user count. No device identifiers or IP addresses are displayed."
    >
      <QueryState
        loading={query.isLoading}
        error={query.error}
        empty={query.data?.length === 0}
        retry={query.refetch}
      />
      {query.data && !query.error && (
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <caption className="sr-only">
              Historical synthetic channel sessions
            </caption>
            <thead>
              <tr>
                <th>Channel</th>
                <th>Stored status</th>
                <th>Duration (seconds)</th>
                <th>Transactions recorded</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {query.data.map(row => (
                <tr key={row.id}>
                  <td>{row.channel}</td>
                  <td>{row.status}</td>
                  <td>{row.duration ?? "Not recorded"}</td>
                  <td>{row.transactionCount ?? "Not recorded"}</td>
                  <td>{displayDate(row.startedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Button variant="outline" onClick={() => void query.refetch()}>
        Refresh session records
      </Button>
    </OperationsPage>
  );
}

export function EventsView() {
  const scope = useTenantScope();
  const query = trpc.tenantAgentEvents.list.useQuery(
    { tenantId: scope.tenantId ?? 0, limit: 100 },
    { ...readOptions, enabled: scope.status === "ready" }
  );
  return (
    <OperationsPage
      title="Agent event records"
      description="Latest 100 historical synthetic events, not a live model feed. Stored durations and statuses describe these records only; they do not attest to connected or healthy agents. Raw input/output payloads are withheld."
    >
      <QueryState
        loading={query.isLoading}
        error={query.error}
        empty={query.data?.length === 0}
        retry={query.refetch}
      />
      {query.data && !query.error && (
        <div className="overflow-x-auto">
          <table className={tableClass}>
            <caption className="sr-only">
              Historical synthetic agent events
            </caption>
            <thead>
              <tr>
                <th>Agent</th>
                <th>Event type</th>
                <th>Stored status</th>
                <th>Recorded processing ms</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {query.data.map(row => (
                <tr key={row.id}>
                  <td>{row.agentName}</td>
                  <td>{row.eventType}</td>
                  <td>{row.status}</td>
                  <td>{row.processingTimeMs ?? "Not recorded"}</td>
                  <td>{displayDate(row.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Button variant="outline" onClick={() => void query.refetch()}>
        Refresh stored events
      </Button>
    </OperationsPage>
  );
}

export function SourcesView() {
  const scope = useTenantScope();
  const query = trpc.tenantDataSources.list.useQuery(
    { tenantId: scope.tenantId ?? 0 },
    { ...readOptions, enabled: scope.status === "ready" }
  );
  return (
    <OperationsPage
      title="Data Aggregation · source inventory"
      description="Stored prototype source metadata. Every adapter remains disconnected. Refresh only reloads this SQL inventory; no sync or external connection is initiated."
    >
      <QueryState
        loading={query.isLoading}
        error={query.error}
        empty={query.data?.length === 0}
        retry={query.refetch}
      />
      {query.data && !query.error && (
        <div className="grid gap-4 md:grid-cols-2">
          {query.data.map(row => (
            <Panel key={row.id} title={row.name}>
              <p className="text-sm">
                {row.type} · provider {row.provider ?? "Not recorded"}
              </p>
              <p className="text-amber-200 text-sm">
                Adapter disconnected · no live connectivity attestation
              </p>
              <p className="text-xs text-slate-400">
                Historical stored ingestion count{" "}
                {row.recordsIngested ?? "Not recorded"} · last recorded sync{" "}
                {displayDate(row.lastSyncAt)}
              </p>
            </Panel>
          ))}
        </div>
      )}
      <Button variant="outline" onClick={() => void query.refetch()}>
        Refresh stored inventory
      </Button>
    </OperationsPage>
  );
}

export function ReadinessView({
  title = "Deployment readiness",
}: {
  title?: string;
}) {
  return (
    <OperationsPage
      title={title}
      description="Read-only capability inventory. This portal cannot deploy services, connect a bank, activate ML or measure infrastructure health."
    >
      <ReadinessPanel />
    </OperationsPage>
  );
}

export function BoundedAgentView({
  name,
  purpose,
  tab = "readiness",
}: {
  name: string;
  purpose: string;
  tab?: "support" | "reports" | "readiness";
}) {
  const scope = useTenantScope();
  return (
    <OperationsPage title={name} description={purpose}>
      <Panel title="Not connected">
        <p className="text-sm text-slate-300">
          Live model inference, personal recommendations and production
          validation are unavailable. No simulated performance metrics or
          regulatory/customer-impacting decisions are presented as real.
        </p>
        <Link
          className="text-cyan-300 underline"
          href={scope.href(`/tenant/workspace?tab=${tab}`)}
        >
          {tab === "support"
            ? "Open durable internal support"
            : tab === "reports"
              ? "Create an internal servicing report"
              : "Inspect current prototype capabilities"}
        </Link>
      </Panel>
    </OperationsPage>
  );
}
