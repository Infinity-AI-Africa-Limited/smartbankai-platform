import type { ComponentProps } from "react";
import { trpc } from "@/lib/trpc";
import { StatCard } from "@/components/ui/stat-card";
import { AgentBadge, AgentName } from "@/components/AgentBadge";
import {
  Building2,
  Users,
  Activity,
  ShieldAlert,
  DollarSign,
  Cpu,
  AlertTriangle,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  formatOverviewMoney,
  formatOverviewNumber,
  overviewReadState,
  type OverviewRead,
} from "@/lib/overview-state";

const txTrend = [
  { time: "00:00", tx: 1200, fraud: 12 },
  { time: "04:00", tx: 980, fraud: 8 },
  { time: "08:00", tx: 2400, fraud: 18 },
  { time: "12:00", tx: 3800, fraud: 31 },
  { time: "16:00", tx: 3200, fraud: 24 },
  { time: "20:00", tx: 2100, fraud: 15 },
  { time: "24:00", tx: 2800, fraud: 20 },
];

const revenueData = [
  { month: "Jan", mrr: 32000 },
  { month: "Feb", mrr: 35000 },
  { month: "Mar", mrr: 38000 },
  { month: "Apr", mrr: 41000 },
  { month: "May", mrr: 44500 },
  { month: "Jun", mrr: 48500 },
];

type ReadQuery = OverviewRead & { refetch: () => unknown };

function ReadNotice({
  query,
  empty = false,
}: {
  query: ReadQuery;
  empty?: boolean;
}) {
  const state = overviewReadState(query, empty);
  return (
    <div
      className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400"
      role="status"
    >
      <span>{state.message}</span>
      {state.retry && (
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs"
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch();
          }}
        >
          Retry
        </Button>
      )}
    </div>
  );
}

function FetchedStat({
  query,
  ...props
}: ComponentProps<typeof StatCard> & { query?: ReadQuery }) {
  return (
    <div
      className="min-w-0 rounded-xl border border-[#1E2A3A]"
      style={{ background: "#111827" }}
    >
      <StatCard {...props} className="border-0 hover:shadow-none" />
      {query && (
        <div className="px-5 pb-4">
          <ReadNotice query={query} />
        </div>
      )}
    </div>
  );
}

export default function Dashboard() {
  const statsQuery = trpc.platform.stats.useQuery();
  const metricsQuery = trpc.platform.agentMetrics.useQuery();
  const billingSummary = trpc.billing.summary.useQuery();

  const stats = statsQuery.data;
  const metrics = metricsQuery.data ?? [];

  // This endpoint generates mock metrics; successful reads are not health evidence.
  const healthyCount = metrics.filter(m => m.status === "healthy").length;

  return (
    <div className="space-y-6 animate-fade-up">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">Platform Overview</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            SmartBank AI — Agentic Financial Intelligence Platform
          </p>
          <p className="text-xs text-slate-400 mt-1">
            Mixed sources: query results and labelled samples. No verified live
            health feed.
          </p>
        </div>
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full border border-[#1E2A3A]">
          <span className="text-xs text-slate-400 font-medium">
            Health unverified
          </span>
        </div>
      </div>

      {/* KPI Stats */}
      <div className="space-y-2">
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-4">
          <FetchedStat
            title="Total Tenants"
            value={formatOverviewNumber(stats?.tenantCount)}
            subtitle="Source: platform.stats · returned total"
            icon={Building2}
            color="blue"
          />
          <FetchedStat
            title="Platform Users"
            value={formatOverviewNumber(stats?.userCount)}
            subtitle="Source: platform.stats · returned total"
            icon={Users}
            color="cyan"
          />
          <FetchedStat
            title="Total Transactions"
            value={formatOverviewNumber(stats?.txCount)}
            subtitle="Source: platform.stats · count, not NGN"
            icon={Activity}
            color="green"
          />
          <FetchedStat
            title="AML Alerts"
            value={formatOverviewNumber(stats?.alertCount)}
            subtitle="Source: platform.stats · all returned alerts"
            icon={AlertTriangle}
            color="gold"
          />
        </div>
        <ReadNotice query={statsQuery} />
        <p className="text-xs text-slate-400">
          Aggregate API values may include development data or zero fallbacks;
          the contract does not distinguish an unavailable database from zero
          records.
        </p>
      </div>

      {/* Second row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <FetchedStat
          query={billingSummary}
          title="Monthly Recurring Revenue"
          value={formatOverviewMoney(billingSummary.data?.mrr, "USD")}
          subtitle="Sample · billing.summary · USD fixture"
          icon={DollarSign}
          color="gold"
        />
        <FetchedStat
          query={metricsQuery}
          title="Sample Healthy Agents"
          value={metrics.length ? `${healthyCount}/${metrics.length}` : "—"}
          subtitle="Sample · platform.agentMetrics · simulated health"
          icon={Cpu}
          color="cyan"
        />
        <StatCard
          title="Fraud Blocked Today"
          value="—"
          subtitle="Unavailable · no verified execution/value source"
          icon={ShieldAlert}
          color="red"
        />
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Transaction volume */}
        <div
          className="min-w-0 rounded-xl border border-[#1E2A3A] p-4 sm:p-5"
          style={{ background: "#111827" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Sample Transaction Counts (24h)
              </h3>
              <p className="text-xs text-slate-400">
                Source: static illustration · counts, not NGN or today's
                activity
              </p>
            </div>
            <Badge className="bg-blue-500/10 text-blue-400 border-blue-500/20 text-[10px]">
              Sample
            </Badge>
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <AreaChart data={txTrend}>
              <defs>
                <linearGradient id="txGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563EB" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="fraudGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#EF4444" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#EF4444" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E2A3A" />
              <XAxis
                dataKey="time"
                tick={{ fill: "#64748b", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                width={44}
                tickFormatter={formatOverviewNumber}
                tick={{ fill: "#64748b", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                formatter={value => formatOverviewNumber(value)}
                contentStyle={{
                  background: "#111827",
                  border: "1px solid #1E2A3A",
                  borderRadius: "8px",
                  color: "#fff",
                  fontSize: 11,
                }}
              />
              <Area
                type="monotone"
                dataKey="tx"
                stroke="#2563EB"
                strokeWidth={2}
                fill="url(#txGrad)"
                name="Transactions"
              />
              <Area
                type="monotone"
                dataKey="fraud"
                stroke="#EF4444"
                strokeWidth={2}
                fill="url(#fraudGrad)"
                name="Flagged"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* MRR trend */}
        <div
          className="min-w-0 rounded-xl border border-[#1E2A3A] p-4 sm:p-5"
          style={{ background: "#111827" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Monthly Recurring Revenue
              </h3>
              <p className="text-xs text-slate-400">
                Source: static illustration · USD, six sample months
              </p>
            </div>
            <Badge className="bg-amber-500/10 text-amber-400 border-amber-500/20 text-[10px]">
              Sample
            </Badge>
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={revenueData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1E2A3A" />
              <XAxis
                dataKey="month"
                tick={{ fill: "#64748b", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: "#64748b", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={v => formatOverviewMoney(v, "USD", true)}
              />
              <Tooltip
                contentStyle={{
                  background: "#111827",
                  border: "1px solid #1E2A3A",
                  borderRadius: "8px",
                  color: "#fff",
                  fontSize: 11,
                }}
                formatter={v => [formatOverviewMoney(v, "USD"), "Sample MRR"]}
              />
              <Bar dataKey="mrr" fill="#F59E0B" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Agent health grid */}
      <div
        className="rounded-xl border border-[#1E2A3A] p-5"
        style={{ background: "#111827" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="text-sm font-semibold text-white">
            Sample AI Agent Health
          </h3>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-400 inline-block" />{" "}
              Healthy
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-400 inline-block" />{" "}
              Degraded
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-red-400 inline-block" />{" "}
              Down
            </span>
          </div>
        </div>
        <p className="text-xs text-slate-400 mb-3">
          Source: platform.agentMetrics · generated demonstration, not
          operational telemetry.
        </p>
        <div className="mb-3">
          <ReadNotice query={metricsQuery} empty={metrics.length === 0} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {metrics.length > 0
            ? metrics.map(m => (
                <div
                  key={m.agentName}
                  className="flex items-center justify-between p-3 rounded-lg bg-white/3 border border-[#1E2A3A]"
                >
                  <AgentBadge name={m.agentName as AgentName} size="sm" />
                  <div className="text-right ml-2">
                    <div
                      className={cn(
                        "text-xs font-semibold",
                        m.status === "healthy"
                          ? "text-emerald-400"
                          : m.status === "degraded"
                            ? "text-amber-400"
                            : "text-red-400"
                      )}
                    >
                      {formatOverviewNumber(m.uptimePercent)}% sample uptime
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {formatOverviewNumber(m.latencyP99Ms)} ms sample p99
                    </div>
                  </div>
                </div>
              ))
            : metricsQuery.isPending && metricsQuery.isFetching
              ? Array.from({ length: 8 }, (_, i) => (
                  <div
                    key={i}
                    className="h-14 rounded-lg bg-white/3 border border-[#1E2A3A] animate-pulse"
                  />
                ))
              : null}
        </div>
      </div>
    </div>
  );
}
