import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/_core/hooks/useAuth";
import { ownerRequestDestination } from "@/components/owner/model";
import {
  OwnerGate,
  PageHeading,
  Panel,
  ReadState,
  linkClass,
} from "@/components/owner/OwnerUI";

export default function Dashboard() {
  return (
    <OwnerGate>
      <OwnerOverview />
    </OwnerGate>
  );
}
function OwnerOverview() {
  const { user } = useAuth();
  const counts = trpc.platform.stats.useQuery(undefined, { retry: false });
  const services = trpc.servicing.requests.list.useQuery(
    { limit: 5, offset: 0 },
    { retry: false }
  );
  const inbox = trpc.servicing.notifications.list.useQuery(undefined, {
    retry: false,
  });
  return (
    <div className="space-y-6">
      <PageHeading title="Platform overview">
        Observed prototype SQL records, not bank activity, live ML performance
        or realised revenue.
      </PageHeading>
      <Panel title="Database inventory">
        <ReadState query={counts}>
          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[
              ["Tenant records", counts.data?.tenantCount],
              ["User identities", counts.data?.userCount],
              ["Stored transaction records", counts.data?.txCount],
              ["Stored AML alert records", counts.data?.alertCount],
            ].map(([label, value]) => (
              <div className="rounded-lg bg-slate-950 p-4" key={String(label)}>
                <p className="text-sm text-slate-300">{label}</p>
                <p className="text-2xl font-semibold text-white mt-2">
                  {value === undefined ? "Unavailable" : value}
                </p>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400 mt-4">
            Platform-wide all-time SQL row counts; may include synthetic seed
            data. Not today's throughput, active MAU, confirmed fraud or
            executed bank payments. Cached aggregate coverage is not continuous
            monitoring.
          </p>
        </ReadState>
        <Button
          variant="outline"
          disabled={counts.isFetching}
          onClick={() => void counts.refetch()}
        >
          Refresh database inventory
        </Button>
      </Panel>
      <div className="grid lg:grid-cols-2 gap-4">
        <Panel title="Latest internal servicing records">
          <ReadState query={services} empty={!services.data?.items.length}>
            <p className="text-xs text-slate-400">
              Latest {services.data?.items.length} of {services.data?.total}{" "}
              matching records across owner scope.
            </p>
            <ul className="space-y-3">
              {services.data?.items.map(row => {
                const destination = ownerRequestDestination(row, user);
                return (
                  <li
                    className="border-t border-slate-700 pt-2 text-sm"
                    key={row.id}
                  >
                    {destination.href ? (
                      <Link className={linkClass} href={destination.href}>
                        {row.reference}: {row.subject}
                        <span className="block text-xs">
                          {destination.label}
                        </span>
                      </Link>
                    ) : (
                      <>
                        <p>
                          {row.reference}: {row.subject}
                        </p>
                        <p className="text-amber-200">{destination.label}</p>
                      </>
                    )}
                    <p className="text-slate-400">
                      Tenant #{row.tenantId} · {row.kind} · {row.status}
                    </p>
                  </li>
                );
              })}
            </ul>
          </ReadState>
          <Link className={linkClass} href="/tenant/workspace">
            Open servicing workspace
          </Link>
        </Panel>
        <Panel title="My recipient-only inbox">
          <ReadState query={inbox}>
            <p>
              {inbox.data?.unreadCount} unread across your recipient scope;
              latest {inbox.data?.items.length} SQL notifications loaded.
            </p>
            <p className="text-xs text-slate-400">
              Bounded latest-100 recipient-only coverage. Not external email,
              SMS or push delivery.
            </p>
          </ReadState>
          <Link className={linkClass} href="/notifications">
            Read actual inbox
          </Link>
        </Panel>
      </div>
      <Panel title="Unavailable measurements">
        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          {[
            [
              "Live-bank health",
              "Disconnected; no uptime or successful execution claim.",
            ],
            [
              "Live ML performance",
              "Not activated. Synthetic baselines do not demonstrate bank efficacy.",
            ],
            [
              "Revenue and collections",
              "Not connected. Prototype invoices and sample settlements are not revenue.",
            ],
            [
              "Historical trends",
              "No verified time-series source is exposed here; no invented chart or growth rate.",
            ],
          ].map(([label, text]) => (
            <div key={label}>
              <h3 className="font-semibold text-white">{label}</h3>
              <p className="text-slate-300 mt-1">{text}</p>
            </div>
          ))}
        </div>
        <div className="flex gap-4 flex-wrap">
          <Link className={linkClass} href="/monitoring">
            Monitoring coverage
          </Link>
          <Link className={linkClass} href="/settings?view=readiness">
            Readiness and capability register
          </Link>
          <Link className={linkClass} href="/audit">
            Audit exports
          </Link>
        </div>
      </Panel>
    </div>
  );
}
