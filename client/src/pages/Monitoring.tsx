import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  OwnerGate,
  PageHeading,
  Panel,
  ReadState,
  linkClass,
} from "@/components/owner/OwnerUI";

export default function Monitoring() {
  return (
    <OwnerGate>
      <MonitoringCoverage />
    </OwnerGate>
  );
}
function MonitoringCoverage() {
  const counts = trpc.platform.stats.useQuery(undefined, { retry: false });
  const context = trpc.servicing.context.useQuery(undefined, { retry: false });
  const events = trpc.servicing.audit.list.useQuery(
    { limit: 10, offset: 0 },
    { retry: false }
  );
  return (
    <div className="space-y-6">
      <PageHeading title="Monitoring coverage">
        Read-only SQL observations. A successful query is not a health check for
        a bank, ML model, HSM or production deployment.
      </PageHeading>
      <Panel title="Database observation">
        <ReadState query={counts}>
          <dl className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ["Tenants", counts.data?.tenantCount],
              ["Users", counts.data?.userCount],
              ["Transactions (stored rows)", counts.data?.txCount],
              ["AML alerts (stored rows)", counts.data?.alertCount],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt className="text-sm text-slate-400">{label}</dt>
                <dd className="text-2xl text-white">
                  {value ?? "Unavailable"}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-slate-400">
            All-time owner-scope SQL inventory; may include synthetic fixtures.
            No time-window throughput, bank reconciliation, production liveness
            or daily trend is inferred.
          </p>
        </ReadState>
        <Button
          variant="outline"
          disabled={counts.isFetching}
          onClick={() => void counts.refetch()}
        >
          Refresh observed counts
        </Button>
      </Panel>
      <Panel title="Integration capability register">
        <ReadState query={context}>
          <p className="text-xs text-slate-400">
            Source: {context.data?.source}; server as-of{" "}
            {context.data
              ? new Date(context.data.asOf).toLocaleString()
              : "Unavailable"}
            .
          </p>
          <ul className="space-y-3">
            {context.data?.capabilities.map(capability => (
              <li
                key={capability.name}
                className="border-t border-slate-700 pt-3"
              >
                <h3 className="font-medium text-white">
                  {capability.name}: {capability.status}
                </h3>
                <p className="text-sm text-slate-300">{capability.reason}</p>
              </li>
            ))}
          </ul>
        </ReadState>
      </Panel>
      <Panel title="Recent servicing event coverage">
        <ReadState query={events} empty={!events.data?.items.length}>
          <p className="text-sm">
            Loaded latest {events.data?.items.length} of {events.data?.total}{" "}
            internal SQL servicing events across owner scope.
          </p>
          <ul className="space-y-2 text-sm">
            {events.data?.items.map(event => (
              <li key={event.id}>
                {new Date(event.createdAt).toLocaleString()} · tenant #
                {event.tenantId} · {event.action}
              </li>
            ))}
          </ul>
        </ReadState>
        <Link className={linkClass} href="/audit">
          Inspect and export loaded audit records
        </Link>
      </Panel>
      <Panel title="No verified live telemetry">
        <p className="text-sm text-amber-200">
          Uptime, P99 latency, requests per minute, error rate and model health
          are unavailable. No random metrics, default “healthy” state or
          invented time-series is displayed.
        </p>
        <Link className={linkClass} href="/settings?view=readiness">
          Review disconnected integrations and UAT dependencies
        </Link>
      </Panel>
    </div>
  );
}
