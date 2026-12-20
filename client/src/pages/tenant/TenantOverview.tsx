import { trpc } from "@/lib/trpc";
import { DEMO_TENANT_ID } from "@/components/TenantLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Users,
  Activity,
  Cpu,
  TrendingUp,
  Globe,
  AlertTriangle,
  CheckCircle,
  Clock,
  RefreshCw,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { formatDistanceToNow } from "date-fns";
import {
  formatOverviewMoney,
  formatOverviewNumber,
  overviewReadCounts,
  overviewReadState,
  type OverviewRead,
} from "@/lib/overview-state";

const AGENT_COLORS: Record<string, string> = {
  Conversational: "#00D4FF",
  "Fraud Detection": "#FF4D4D",
  "Credit Risk": "#FFB800",
  Personalization: "#00FF88",
  "Predictive Analytics": "#A855F7",
  "Compliance & Reporting": "#F47558",
  "Data Aggregation": "#3B82F6",
  "Smart Dashboard": "#EC4899",
};

const txTrend = [
  { time: "00:00", volume: 1240, flagged: 12 },
  { time: "04:00", volume: 890, flagged: 8 },
  { time: "08:00", volume: 3420, flagged: 34 },
  { time: "12:00", volume: 5670, flagged: 56 },
  { time: "16:00", volume: 4890, flagged: 48 },
  { time: "20:00", volume: 3210, flagged: 31 },
  { time: "24:00", volume: 2840, flagged: 28 },
];

const channelPie = [
  { name: "Mobile App", value: 58, color: "#00D4FF" },
  { name: "Web Banking", value: 24, color: "#0066FF" },
  { name: "USSD", value: 13, color: "#F47558" },
  { name: "Branch", value: 5, color: "#8892A4" },
];

function ReadNotice({
  query,
  empty = false,
  className = "mb-3",
}: {
  query: OverviewRead & { refetch: () => unknown };
  empty?: boolean;
  className?: string;
}) {
  const state = overviewReadState(query, empty);
  return (
    <div
      className={`flex flex-wrap items-center gap-2 text-xs text-slate-400 ${className}`}
      role="status"
    >
      <span>{state.message}</span>
      {state.retry && (
        <Button
          size="sm"
          variant="outline"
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

export default function TenantOverview() {
  const summaryQuery = trpc.tenantOverview.summary.useQuery(
    { tenantId: DEMO_TENANT_ID },
    { refetchInterval: 30000 }
  );
  const agentsQuery = trpc.tenantOverview.agentNetwork.useQuery(
    { tenantId: DEMO_TENANT_ID },
    { refetchInterval: 15000 }
  );
  const activityQuery = trpc.tenantOverview.recentActivity.useQuery(
    { tenantId: DEMO_TENANT_ID },
    { refetchInterval: 10000 }
  );
  const summary = summaryQuery.data;
  const agentNetwork = agentsQuery.data;
  const recentActivity = activityQuery.data;
  const queries = [summaryQuery, agentsQuery, activityQuery];
  const readCounts = overviewReadCounts(queries);
  const refreshing = readCounts.fetching > 0;
  const refresh = () => {
    void Promise.allSettled([
      summaryQuery.refetch(),
      agentsQuery.refetch(),
      activityQuery.refetch(),
    ]);
  };

  const kpis = [
    {
      label: "Total Customers",
      value: formatOverviewNumber(summary?.customerStats.total),
      sub: `${formatOverviewNumber(summary?.customerStats.newThisMonth)} new this month`,
      icon: <Users size={18} />,
      color: "#00D4FF",
    },
    {
      label: "Transactions Today",
      value: formatOverviewNumber(summary?.txStats.today),
      sub: "Count · API reporting day",
      icon: <Activity size={18} />,
      color: "#00FF88",
    },
    {
      label: "Successful Volume",
      value: "—",
      sub: "Withheld · aggregate currency units unverified",
      icon: <TrendingUp size={18} />,
      color: "#FFB800",
    },
    {
      label: "Recorded Sessions",
      value: formatOverviewNumber(summary?.channelStats.totalSessions),
      sub: `${formatOverviewNumber(summary?.channelStats.mobile)} mobile · all-time count`,
      icon: <Globe size={18} />,
      color: "#A855F7",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: "#FFFFFF" }}>
            {summary?.tenant?.name ?? `Demo tenant ${DEMO_TENANT_ID}`}
          </h1>
          <p className="text-sm mt-0.5" style={{ color: "#8892A4" }}>
            SmartBank AI Tenant Operations Dashboard · Demo tenant{" "}
            {DEMO_TENANT_ID}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge
            className="px-3 py-1"
            style={{
              background: "#F4755822",
              color: "#F47558",
              border: "1px solid #F4755844",
            }}
          >
            Demonstration
          </Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={refresh}
            disabled={refreshing}
            style={{
              borderColor: "#1A2744",
              color: "#8892A4",
              background: "transparent",
            }}
          >
            <RefreshCw
              size={14}
              className={refreshing ? "mr-2 animate-spin" : "mr-2"}
            />
            {refreshing ? "Refreshing…" : "Refresh"}
          </Button>
        </div>
      </div>
      <p className="text-xs text-slate-400" role="status">
        {refreshing ? `${readCounts.fetching} of 3 reads in flight. ` : ""}
        {readCounts.paused > 0
          ? `${readCounts.paused} of 3 reads paused; connect, then retry. `
          : ""}
        {readCounts.failed > 0
          ? `${readCounts.failed} of 3 reads failed; other sections remain visible. Retry within the affected card. `
          : ""}
        Demo records and labelled sample charts are not bank telemetry.
        Aggregate zeroes and empty lists may also indicate an unavailable
        database; source health is not provided.
      </p>

      {/* KPI Cards */}
      <div className="space-y-2">
        <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-4">
          {kpis.map(kpi => (
            <Card
              key={kpi.label}
              className="min-w-0"
              style={{ background: "#0D1527", border: "1px solid #1A2744" }}
            >
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <span
                    className="text-xs font-medium"
                    style={{ color: "#8892A4" }}
                  >
                    {kpi.label}
                  </span>
                  <div
                    className="p-1.5 rounded-lg"
                    style={{ background: `${kpi.color}22` }}
                  >
                    <span style={{ color: kpi.color }}>{kpi.icon}</span>
                  </div>
                </div>
                <div
                  className="text-2xl font-bold mb-1"
                  style={{ color: "#FFFFFF" }}
                >
                  {kpi.value}
                </div>
                <div className="text-xs" style={{ color: "#8892A4" }}>
                  {kpi.sub}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
          <p>Source: tenantOverview.summary · demo records</p>
          <ReadNotice query={summaryQuery} className="mb-0" />
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Transaction Volume Chart */}
        <Card
          className="lg:col-span-2"
          style={{ background: "#0D1527", border: "1px solid #1A2744" }}
        >
          <CardHeader className="pb-2">
            <CardTitle
              className="text-sm font-semibold"
              style={{ color: "#FFFFFF" }}
            >
              Sample Transaction Counts — 24 hours
            </CardTitle>
            <p className="text-xs text-slate-400">
              Source: static illustration · counts, not NGN or today's activity
            </p>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={180}>
              <AreaChart data={txTrend}>
                <defs>
                  <linearGradient id="volGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#00D4FF" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#00D4FF" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="flagGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#FF4D4D" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#FF4D4D" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#1A2744" />
                <XAxis
                  dataKey="time"
                  tick={{ fill: "#8892A4", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  width={44}
                  tickFormatter={formatOverviewNumber}
                  tick={{ fill: "#8892A4", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={value => formatOverviewNumber(value)}
                  contentStyle={{
                    background: "#0D1527",
                    border: "1px solid #1A2744",
                    borderRadius: 8,
                  }}
                  labelStyle={{ color: "#FFFFFF" }}
                  itemStyle={{ color: "#8892A4" }}
                />
                <Area
                  type="monotone"
                  dataKey="volume"
                  stroke="#00D4FF"
                  fill="url(#volGrad)"
                  strokeWidth={2}
                  name="Transactions"
                />
                <Area
                  type="monotone"
                  dataKey="flagged"
                  stroke="#FF4D4D"
                  fill="url(#flagGrad)"
                  strokeWidth={2}
                  name="Flagged"
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        {/* Channel Distribution */}
        <Card style={{ background: "#0D1527", border: "1px solid #1A2744" }}>
          <CardHeader className="pb-2">
            <CardTitle
              className="text-sm font-semibold"
              style={{ color: "#FFFFFF" }}
            >
              Sample Channel Distribution
            </CardTitle>
            <p className="text-xs text-slate-400">
              Source: static illustration · sample percentages, not measured
              sessions
            </p>
          </CardHeader>
          <CardContent>
            <div className="flex justify-center mb-4">
              <PieChart width={140} height={140}>
                <Pie
                  data={channelPie}
                  cx={65}
                  cy={65}
                  innerRadius={40}
                  outerRadius={65}
                  dataKey="value"
                  strokeWidth={0}
                >
                  {channelPie.map(entry => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
              </PieChart>
            </div>
            <div className="space-y-2">
              {channelPie.map(c => (
                <div
                  key={c.name}
                  className="flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2">
                    <div
                      className="w-2 h-2 rounded-full"
                      style={{ background: c.color }}
                    />
                    <span style={{ color: "#8892A4" }}>{c.name}</span>
                  </div>
                  <span className="font-medium" style={{ color: "#FFFFFF" }}>
                    {c.value}%
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* AI Agent Network */}
      <Card style={{ background: "#0D1527", border: "1px solid #1A2744" }}>
        <CardHeader className="pb-3">
          <CardTitle
            className="text-sm font-semibold flex items-center gap-2"
            style={{ color: "#FFFFFF" }}
          >
            <Cpu size={16} style={{ color: "#00D4FF" }} />
            AI Agent Network · Demo configuration
          </CardTitle>
          <p className="text-xs text-slate-400">
            Source: tenantOverview.agentNetwork · configuration and recorded
            events. Health is unverified; generated status is not telemetry.
          </p>
        </CardHeader>
        <CardContent>
          <ReadNotice query={agentsQuery} empty={agentNetwork?.length === 0} />
          {agentsQuery.isPending && agentsQuery.isFetching ? (
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton
                  key={i}
                  className="h-20"
                  style={{ background: "#1A2744" }}
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 lg:grid-cols-4 gap-3">
              {(agentNetwork ?? []).map(agent => {
                const color = AGENT_COLORS[agent.name] ?? "#8892A4";
                return (
                  <div
                    key={agent.name}
                    className="p-3 rounded-xl"
                    style={{
                      background: "#0A1628",
                      border: `1px solid ${color}22`,
                    }}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs" style={{ color: "#8892A4" }}>
                        {agent.isEnabled
                          ? "Configured enabled"
                          : "Configured disabled"}
                      </span>
                    </div>
                    <div
                      className="text-xs font-semibold mb-1 leading-tight"
                      style={{ color: "#FFFFFF" }}
                    >
                      {agent.name}
                    </div>
                    <div className="text-xs" style={{ color: "#8892A4" }}>
                      {formatOverviewNumber(agent.totalEvents)} recorded events
                      · health —
                    </div>
                    {agent.totalEvents > 0 && (
                      <p className="mt-2 text-xs" style={{ color }}>
                        {formatOverviewNumber(agent.successRate)}% recorded
                        event success
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent Transactions */}
        <Card style={{ background: "#0D1527", border: "1px solid #1A2744" }}>
          <CardHeader className="pb-2">
            <CardTitle
              className="text-sm font-semibold"
              style={{ color: "#FFFFFF" }}
            >
              Recent Transactions
            </CardTitle>
            <p className="text-xs text-slate-400">
              Source: tenantOverview.recentActivity · demo records · latest six
              returned
            </p>
          </CardHeader>
          <CardContent>
            <ReadNotice
              query={activityQuery}
              empty={recentActivity?.transactions.length === 0}
            />
            {activityQuery.isPending && activityQuery.isFetching ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton
                    key={i}
                    className="h-10"
                    style={{ background: "#1A2744" }}
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {(recentActivity?.transactions ?? []).slice(0, 6).map(tx => (
                  <div
                    key={tx.id}
                    className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg"
                    style={{ background: "#0A1628" }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className="w-6 h-6 flex-shrink-0 rounded-full flex items-center justify-center"
                        style={{
                          background:
                            tx.fraudStatus !== "clean"
                              ? "#FF4D4D22"
                              : "#00FF8822",
                        }}
                      >
                        {tx.fraudStatus !== "clean" ? (
                          <AlertTriangle
                            size={10}
                            style={{ color: "#FF4D4D" }}
                          />
                        ) : (
                          <CheckCircle size={10} style={{ color: "#00FF88" }} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div
                          className="text-xs font-medium break-all"
                          style={{ color: "#FFFFFF" }}
                        >
                          {tx.transactionRef}
                        </div>
                        <div className="text-xs" style={{ color: "#8892A4" }}>
                          {tx.channel?.replace("_", " ")}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className="text-xs font-semibold"
                        style={{ color: "#FFFFFF" }}
                      >
                        {formatOverviewMoney(tx.amount, tx.currency)}
                      </div>
                      <div
                        className="text-xs"
                        style={{
                          color:
                            tx.fraudStatus !== "clean" ? "#FF4D4D" : "#8892A4",
                        }}
                      >
                        {tx.fraudStatus?.replace("_", " ")}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* AML Alerts */}
        <Card style={{ background: "#0D1527", border: "1px solid #1A2744" }}>
          <CardHeader className="pb-2">
            <CardTitle
              className="text-sm font-semibold flex items-center gap-2"
              style={{ color: "#FFFFFF" }}
            >
              <AlertTriangle size={14} style={{ color: "#FF4D4D" }} />
              Recent AML Alerts
            </CardTitle>
            <p className="text-xs text-slate-400">
              Source: tenantOverview.recentActivity · demo records · latest five
              returned, not an active-alert total
            </p>
          </CardHeader>
          <CardContent>
            <ReadNotice
              query={activityQuery}
              empty={recentActivity?.alerts.length === 0}
            />
            {activityQuery.isPending && activityQuery.isFetching ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton
                    key={i}
                    className="h-12"
                    style={{ background: "#1A2744" }}
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {(recentActivity?.alerts ?? []).slice(0, 5).map(alert => {
                  const sevColor =
                    alert.severity === "critical"
                      ? "#FF4D4D"
                      : alert.severity === "high"
                        ? "#FFB800"
                        : alert.severity === "medium"
                          ? "#F47558"
                          : "#8892A4";
                  return (
                    <div
                      key={alert.id}
                      className="p-2 rounded-lg"
                      style={{
                        background: "#0A1628",
                        border: `1px solid ${sevColor}22`,
                      }}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className="text-xs font-medium"
                          style={{ color: "#FFFFFF" }}
                        >
                          {alert.alertType}
                        </span>
                        <Badge
                          className="text-xs px-1.5 py-0"
                          style={{
                            background: `${sevColor}22`,
                            color: sevColor,
                            border: `1px solid ${sevColor}44`,
                          }}
                        >
                          {alert.severity}
                        </Badge>
                      </div>
                      <div
                        className="text-xs truncate"
                        style={{ color: "#8892A4" }}
                      >
                        {alert.description}
                      </div>
                      <div
                        className="flex items-center gap-1 mt-1 text-xs"
                        style={{ color: "#8892A4" }}
                      >
                        <Clock size={10} />
                        {alert.createdAt &&
                        Number.isFinite(new Date(alert.createdAt).getTime())
                          ? formatDistanceToNow(new Date(alert.createdAt), {
                              addSuffix: true,
                            })
                          : "Time unavailable"}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
