import type { ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import { trpc } from "@/lib/trpc";
import { useTenantScope } from "@/hooks/useTenantScope";
import { Button } from "@/components/ui/button";

export const inputClass =
  "w-full rounded-md border border-slate-600 bg-slate-950 text-slate-100 px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-cyan-300";

export function TenantSelector() {
  const scope = useTenantScope();
  const [location, navigate] = useLocation();
  const [params] = useSearchParams();
  const tenants = trpc.tenants.list.useQuery(undefined, {
    enabled: scope.isOwner,
    retry: false,
  });
  if (!scope.isOwner)
    return (
      <span className="text-xs text-slate-300">
        Tenant {scope.tenantId ?? "unassigned"}
      </span>
    );
  return (
    <label className="text-xs text-slate-300 space-y-1 block">
      Selected tenant
      <select
        aria-label="Selected tenant"
        className={inputClass}
        value={scope.tenantId ?? ""}
        onChange={event => {
          const next = new URLSearchParams(params);
          if (event.target.value) next.set("tenantId", event.target.value);
          else next.delete("tenantId");
          // Avoid carrying another tenant's selected record or draft reference.
          ["requestId", "rowRef", "reviewKind"].forEach(key =>
            next.delete(key)
          );
          navigate(`${location}${next.size ? `?${next.toString()}` : ""}`);
        }}
      >
        <option value="">Choose a tenant…</option>
        {tenants.data?.map(tenant => (
          <option key={tenant.id} value={tenant.id}>
            {tenant.name} · {tenant.id}
          </option>
        ))}
      </select>
      {tenants.isLoading && (
        <span role="status">Loading authorised tenant choices…</span>
      )}
      {tenants.error && (
        <span role="alert">
          Tenant choices unavailable.{" "}
          <button
            type="button"
            onClick={() => void tenants.refetch()}
            className="underline"
          >
            Retry choices
          </button>
        </span>
      )}
    </label>
  );
}

export function TenantScopeBoundary({ children }: { children: ReactNode }) {
  const scope = useTenantScope();
  if (scope.status === "ready") return <>{children}</>;
  if (scope.status === "loading")
    return (
      <p role="status" className="text-slate-200">
        Loading authenticated tenant scope…
      </p>
    );
  return (
    <section className="rounded-xl border border-slate-700 bg-slate-900 p-6 text-slate-200 space-y-4">
      <h1 className="text-xl font-semibold">
        {scope.status === "selection_required"
          ? "Choose a tenant to continue"
          : "Tenant operations unavailable"}
      </h1>
      <p>
        {scope.status === "selection_required"
          ? "Platform owners must explicitly select a tenant; no demonstration tenant is selected automatically."
          : scope.status === "unauthenticated"
            ? "Sign in with an active staff account to open tenant operations."
            : "An active tenant administrator or analyst membership is required. A tenant URL cannot override your assigned scope."}
      </p>
      {scope.status === "selection_required" && <TenantSelector />}
    </section>
  );
}

export function OperationsPage({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  const scope = useTenantScope();
  return (
    <TenantScopeBoundary>
      <div className="space-y-6 text-slate-200">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-cyan-300 mb-2">
              Tenant {scope.tenantId} · Internal prototype
            </p>
            <h1 className="text-2xl font-semibold text-white">{title}</h1>
            {description && (
              <p className="text-sm text-slate-400 mt-2 max-w-3xl">
                {description}
              </p>
            )}
          </div>
          <Link
            className="text-sm text-cyan-300 underline"
            href={scope.href("/tenant/workspace")}
          >
            Operations workspace
          </Link>
        </header>
        <div className="rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-sm text-amber-200">
          Synthetic/internal records only. Live bank, ML, HSM and regulatory
          filing integrations are disconnected. No screen here authorises a
          customer-impacting decision.
        </div>
        {children}
      </div>
    </TenantScopeBoundary>
  );
}

export function QueryState({
  loading,
  error,
  empty,
  retry,
}: {
  loading: boolean;
  error: unknown;
  empty?: boolean;
  retry: () => unknown;
}) {
  if (error)
    return (
      <div
        role="alert"
        className="rounded-lg border border-red-400/30 p-4 text-red-200"
      >
        Records unavailable; no empty-data or health conclusion can be drawn.{" "}
        <Button variant="outline" onClick={() => void retry()}>
          Retry read
        </Button>
      </div>
    );
  if (loading) return <p role="status">Loading scoped records…</p>;
  if (empty)
    return (
      <p className="rounded-lg border border-dashed border-slate-600 p-5 text-slate-400">
        No records in this loaded scope/page.
      </p>
    );
  return null;
}

export function Panel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-slate-700 bg-slate-900/60 p-5 space-y-4">
      <h2 className="font-semibold text-white">{title}</h2>
      {children}
    </section>
  );
}

export function downloadText(
  filename: string,
  text: string,
  type = "application/json"
) {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename.replace(/[^a-zA-Z0-9_.-]/g, "_");
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
