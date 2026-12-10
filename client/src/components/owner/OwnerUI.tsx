import { useState, type ReactNode } from "react";
import { Link, useSearch } from "wouter";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  canUseOwnerWorkspace,
  ownerReasonError,
  parseTenantSelection,
  validateOwnerReason,
} from "./model";

export const fieldClass =
  "w-full rounded-md border border-slate-600 bg-slate-950 text-slate-100 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400";
export const linkClass =
  "text-blue-300 underline underline-offset-4 hover:text-blue-200";

export function OwnerGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const search = useSearch();
  if (auth.loading)
    return (
      <p role="status" className="p-6 text-slate-300">
        Checking owner access…
      </p>
    );
  if (auth.error)
    return (
      <div role="alert" className="p-6 text-amber-200">
        Owner access could not be verified.{" "}
        <Button variant="outline" onClick={() => void auth.refresh()}>
          Retry access check
        </Button>
      </div>
    );
  if (!auth.user)
    return (
      <div className="p-6 space-y-3 text-slate-200">
        <h1 className="text-xl font-semibold">Owner sign-in required</h1>
        <Button
          onClick={() => {
            window.location.href = getLoginUrl();
          }}
        >
          Sign in
        </Button>
      </div>
    );
  if (!canUseOwnerWorkspace(auth.user))
    return (
      <div role="alert" className="p-6 space-y-3 text-slate-200">
        <h1 className="text-xl font-semibold">Owner access required</h1>
        <p>This workspace is restricted to active platform owners.</p>
        <Link
          className={linkClass}
          href={
            auth.user.role === "user" ? "/banking/home" : "/tenant/overview"
          }
        >
          Return to your workspace
        </Link>
      </div>
    );
  const params = new URLSearchParams(search);
  if (params.has("tenantId") && !parseTenantSelection(params.get("tenantId")))
    return (
      <div role="alert" className="p-6 space-y-3 text-slate-200">
        <h1 className="text-xl font-semibold">Invalid tenant scope</h1>
        <p>An invalid explicit tenant reference cannot become a global read.</p>
        <Link className={linkClass} href="/tenants">
          Select a valid tenant
        </Link>
      </div>
    );
  return <>{children}</>;
}

export function PageHeading({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="space-y-2">
      <p className="text-xs uppercase tracking-widest text-blue-300">
        Internal prototype · SQL records
      </p>
      <h1 className="text-2xl font-semibold text-white">{title}</h1>
      {children && <div className="text-sm text-slate-300">{children}</div>}
    </header>
  );
}
export function Panel({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-slate-700 bg-slate-900 p-4 md:p-5 space-y-4 text-slate-200">
      {title && <h2 className="font-semibold text-white">{title}</h2>}
      {children}
    </section>
  );
}
export function ReadState({
  query,
  empty,
  children,
}: {
  query: {
    isLoading: boolean;
    isError: boolean;
    isFetching?: boolean;
    data: unknown;
    refetch: () => unknown;
    dataUpdatedAt?: number;
  };
  empty?: boolean;
  children: ReactNode;
}) {
  if (query.isLoading) return <p role="status">Loading SQL records…</p>;
  if (query.isError)
    return (
      <div role="alert" className="space-y-2 text-amber-200">
        <p>SQL records unavailable. No empty or zero result can be inferred.</p>
        <Button variant="outline" onClick={() => query.refetch()}>
          Retry read
        </Button>
      </div>
    );
  if (query.data === undefined)
    return <p role="status">Records not yet loaded.</p>;
  return (
    <div className="space-y-3">
      {query.isFetching && (
        <p role="status" className="text-sm text-blue-200">
          Refreshing; displaying last-loaded records.
        </p>
      )}
      {query.dataUpdatedAt ? (
        <p className="text-xs text-slate-400">
          Read at {new Date(query.dataUpdatedAt).toLocaleString()}. Not a
          live-health assertion.
        </p>
      ) : null}
      {empty ? <p>No matching stored records in this coverage.</p> : children}
    </div>
  );
}
export function useOwnerTenant() {
  const search = useSearch();
  return parseTenantSelection(new URLSearchParams(search).get("tenantId"));
}
export function TenantPicker({
  value,
  onChange,
  allowGlobal = true,
}: {
  value?: number;
  onChange: (id?: number) => void;
  allowGlobal?: boolean;
}) {
  const tenants = trpc.tenants.list.useQuery(undefined, { retry: false });
  return (
    <div className="space-y-2">
      <label className="block text-sm text-slate-300">
        Tenant scope
        <select
          aria-label="Tenant scope"
          className={`${fieldClass} mt-1 max-w-sm`}
          value={value ?? ""}
          onChange={event => onChange(parseTenantSelection(event.target.value))}
        >
          <option value="">
            {allowGlobal ? "All tenants (owner scope)" : "Select a tenant"}
          </option>
          {(tenants.data ?? []).map(tenant => (
            <option key={tenant.id} value={tenant.id}>
              {tenant.name} · #{tenant.id}
            </option>
          ))}
        </select>
      </label>
      {tenants.isError && (
        <p role="alert" className="text-amber-200 text-sm">
          Tenant choices unavailable.{" "}
          <button className={linkClass} onClick={() => void tenants.refetch()}>
            Retry tenants
          </button>
        </p>
      )}
      {value &&
        tenants.data &&
        !tenants.data.some(tenant => tenant.id === value) && (
          <p role="alert" className="text-amber-200">
            Selected tenant was not found in the current directory.
          </p>
        )}
    </div>
  );
}

export function ReasonDialog({
  title,
  open,
  onClose,
  children,
  pending,
  error,
  safeErrorCode,
  onValidationCorrection,
  onConfirm,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  pending: boolean;
  error?: boolean;
  safeErrorCode?: string;
  onValidationCorrection?: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [submittedReason, setSubmittedReason] = useState<string | null>(null);
  const validation = validateOwnerReason(reason);
  const reasonError = reason ? ownerReasonError(reason) : undefined;
  // Only a structured validation rejection proves this command did not commit.
  // Missing codes, conflicts and transport/server failures remain conservative.
  const validationRejected = error && safeErrorCode === "BAD_REQUEST";
  const canEdit = !pending && (submittedReason === null || validationRejected);
  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next && !pending) onClose();
      }}
    >
      <DialogContent className="bg-slate-900 text-slate-100 border-slate-600 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="text-slate-300">
            Review the exact internal change and provide an audit reason. This
            does not execute a bank action.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {children}
          <label className="block text-sm">
            Audit reason (8–500 characters)
            <textarea
              autoFocus
              minLength={8}
              maxLength={500}
              className={`${fieldClass} mt-1`}
              value={reason}
              aria-invalid={Boolean(reasonError)}
              disabled={pending || reviewed}
              onChange={event => {
                if (!pending && !reviewed && submittedReason === null)
                  setReason(event.target.value);
              }}
            />
          </label>
          {reasonError && (
            <p role="alert" className="text-amber-200">
              {reasonError}
            </p>
          )}
          {error && (
            <p role="alert" className="text-amber-200">
              {validationRejected
                ? "The service rejected this change as invalid. Edit the reason to correct it, then review again. Use 8–500 characters without personal identifiers, email addresses or credentials."
                : "Change outcome is not confirmed. A retry preserves the exact reviewed reason and command key where supported. Resolve this outcome before preparing a different change."}
            </p>
          )}
          {reviewed ? (
            <>
              <div className="rounded border border-amber-500 p-3 text-sm">
                Confirm the reviewed change with reason:{" "}
                <strong className="break-words">
                  {submittedReason ?? reason.trim()}
                </strong>
              </div>
              <div className="flex gap-2 flex-wrap">
                <Button
                  variant="outline"
                  disabled={!canEdit}
                  onClick={() => {
                    if (!canEdit) return;
                    if (submittedReason !== null && validationRejected)
                      onValidationCorrection?.();
                    setSubmittedReason(null);
                    setReviewed(false);
                  }}
                >
                  Edit reason
                </Button>
                <Button
                  disabled={
                    pending ||
                    !validation.success ||
                    Boolean(validationRejected)
                  }
                  onClick={() => {
                    const checked = validateOwnerReason(
                      submittedReason ?? reason
                    );
                    if (pending || !checked.success || validationRejected)
                      return;
                    setSubmittedReason(checked.data);
                    onConfirm(checked.data);
                  }}
                >
                  {pending ? "Saving…" : "Confirm reviewed change"}
                </Button>
              </div>
            </>
          ) : (
            <Button
              disabled={!validation.success || pending}
              onClick={() => {
                if (!pending && validateOwnerReason(reason).success)
                  setReviewed(true);
              }}
            >
              Review change
            </Button>
          )}
          <Button variant="ghost" disabled={pending} onClick={onClose}>
            Close without further changes
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
