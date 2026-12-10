import { Link, useLocation, useSearch } from "wouter";
import {
  OwnerGate,
  PageHeading,
  TenantPicker,
  linkClass,
  useOwnerTenant,
} from "@/components/owner/OwnerUI";
import { scopedHref } from "@/components/owner/model";
import OwnerAudit from "@/components/owner/OwnerAudit";
import OwnerSettings from "@/components/owner/OwnerSettings";
import OwnerInbox from "@/components/owner/OwnerInbox";
import OwnerReadiness from "@/components/owner/OwnerReadiness";

export type OwnerView = "audit" | "settings" | "inbox" | "readiness";
export default function OwnerWorkspace({ view }: { view?: OwnerView }) {
  return (
    <OwnerGate>
      <Workspace view={view} />
    </OwnerGate>
  );
}
function Workspace({ view }: { view?: OwnerView }) {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const tenantId = useOwnerTenant();
  const queryView = new URLSearchParams(search).get("view");
  const current: OwnerView =
    queryView === "readiness"
      ? "readiness"
      : (view ??
        (location.startsWith("/notifications")
          ? "inbox"
          : location.startsWith("/audit")
            ? "audit"
            : "settings"));
  const paths: Record<OwnerView, string> = {
    audit: "/audit",
    settings: "/settings",
    inbox: "/notifications",
    readiness: "/settings?view=readiness",
  };
  return (
    <div className="space-y-6">
      <PageHeading title={`Owner workspace · ${current}`}>
        Durable internal records and disconnected-integration readiness. No
        external notification, regulatory filing or banking policy is enabled
        here.
      </PageHeading>
      <nav
        aria-label="Owner workspace views"
        className="flex gap-4 flex-wrap border-b border-slate-700 pb-4"
      >
        {(["audit", "settings", "inbox", "readiness"] as const).map(tab => (
          <Link
            key={tab}
            className={`${linkClass} text-sm ${tab === current ? "font-bold" : ""}`}
            aria-current={tab === current ? "page" : undefined}
            href={scopedHref(paths[tab], tenantId)}
          >
            {tab === "inbox"
              ? "My inbox"
              : tab === "audit"
                ? "Audit & reports"
                : tab === "readiness"
                  ? "Readiness"
                  : "Tenant settings"}
          </Link>
        ))}
      </nav>
      {current !== "inbox" && (
        <TenantPicker
          value={tenantId}
          allowGlobal={current !== "settings"}
          onChange={id => navigate(scopedHref(paths[current], id))}
        />
      )}
      {current === "audit" && (
        <OwnerAudit key={tenantId ?? "global"} tenantId={tenantId} />
      )}
      {current === "settings" && (
        <OwnerSettings key={tenantId ?? "none"} tenantId={tenantId} />
      )}
      {current === "inbox" && <OwnerInbox />}
      {current === "readiness" && <OwnerReadiness tenantId={tenantId} />}
    </div>
  );
}
