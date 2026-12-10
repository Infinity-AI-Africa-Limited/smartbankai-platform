import { useLocation } from "wouter";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import {
  OwnerGate,
  PageHeading,
  Panel,
  ReadState,
  TenantPicker,
  linkClass,
  useOwnerTenant,
} from "@/components/owner/OwnerUI";
import { scopedHref } from "@/components/owner/model";

const panels = [
  ["Conversational", "/agents/conversational"],
  ["Fraud Detection", "/agents/fraud"],
  ["Credit Risk", "/agents/credit"],
  ["Personalization", "/agents/personalization"],
  ["Predictive Analytics", "/agents/predictive"],
  ["Compliance & Reporting", "/agents/compliance"],
  ["Data Aggregation", "/agents/data"],
  ["Smart Dashboard", "/agents/smartdashboard"],
] as const;
export default function AgentControlCenter() {
  return (
    <OwnerGate>
      <AgentConfiguration />
    </OwnerGate>
  );
}
function AgentConfiguration() {
  const tenantId = useOwnerTenant();
  const [, navigate] = useLocation();
  return (
    <div className="space-y-6">
      <PageHeading title="Agent control center">
        Stored configuration only. Live agent activation is disconnected and
        cannot be enabled from this prototype.
      </PageHeading>
      <TenantPicker
        value={tenantId}
        allowGlobal={false}
        onChange={id => navigate(scopedHref("/agents", id))}
      />
      {tenantId ? (
        <TenantAgentRecords key={tenantId} tenantId={tenantId} />
      ) : (
        <Panel title="Choose an explicit tenant">
          <p className="text-sm">
            No default or hard-coded tenant is selected. Select a tenant to read
            its SQL agent configuration and open the correct panel scope.
          </p>
        </Panel>
      )}
    </div>
  );
}
function TenantAgentRecords({ tenantId }: { tenantId: number }) {
  const query = trpc.agents.forTenant.useQuery({ tenantId }, { retry: false });
  return (
    <>
      <Panel title={`Tenant #${tenantId} · stored agent configuration`}>
        <ReadState query={query} empty={!query.data?.length}>
          <p className="text-sm">
            {query.data?.filter(agent => agent.isEnabled).length} configured
            enabled / {query.data?.length} returned agent configurations.
            Enabled configuration is not a live-health or runtime-activation
            claim.
          </p>
          <div className="grid md:grid-cols-2 gap-4">
            {panels.map(([name, route]) => {
              const row = query.data?.find(agent => agent.agentName === name);
              return (
                <article
                  className="rounded-lg bg-slate-950 p-4 space-y-3"
                  key={name}
                >
                  <h2 className="text-white font-medium">{name}</h2>
                  <p className="text-sm text-slate-300">
                    Stored flag:{" "}
                    {row
                      ? row.isEnabled
                        ? "enabled (configuration only)"
                        : "disabled"
                      : "not returned"}
                    . Runtime: unavailable / not activated.
                  </p>
                  <Link
                    className={linkClass}
                    href={scopedHref(route, tenantId)}
                  >
                    Open {name} panel for tenant #{tenantId}
                  </Link>
                </article>
              );
            })}
          </div>
        </ReadState>
      </Panel>
      <Panel title="Activation boundary">
        <p className="text-sm text-amber-200">
          No switch here can enable ML, change banking policy or authorise a
          customer-impacting action. Live activation remains subject to the
          unchanged bank UAT, security and model-governance gates.
        </p>
        <div className="flex flex-wrap gap-4">
          <Link
            className={linkClass}
            href={scopedHref("/tenant/workspace", tenantId)}
          >
            Internal review and support settings
          </Link>
          <Link
            className={linkClass}
            href={scopedHref("/tenant/approval-cases", tenantId)}
          >
            Read-only approval-case evidence
          </Link>
          <Link
            className={linkClass}
            href={scopedHref("/settings?view=readiness", tenantId)}
          >
            Capability readiness
          </Link>
        </div>
      </Panel>
    </>
  );
}
