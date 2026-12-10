import { useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  OwnerGate,
  PageHeading,
  Panel,
  ReadState,
  ReasonDialog,
  TenantPicker,
  fieldClass,
  useOwnerTenant,
} from "@/components/owner/OwnerUI";
import {
  downloadCsv,
  formatMinor,
  invoiceActions,
  invoiceCsv,
  newCommandKey,
  scopedHref,
  validMajorAmount,
  type InvoiceAction,
  type InvoiceRow,
} from "@/components/owner/model";

type CreateDraft = {
  tenantId: number;
  period: string;
  amount: string;
  idempotencyKey: string;
};
type TransitionDraft = {
  invoice: InvoiceRow;
  action: InvoiceAction;
  idempotencyKey: string;
};
export default function Billing() {
  return (
    <OwnerGate>
      <BillingLedger />
    </OwnerGate>
  );
}
function BillingLedger() {
  const tenantId = useOwnerTenant();
  const [, navigate] = useLocation();
  return (
    <div className="space-y-6">
      <PageHeading title="Prototype invoice ledger">
        Synthetic/internal billing records only. No card charge, collection,
        real revenue recognition or customer-bank settlement is connected.
      </PageHeading>
      <TenantPicker
        value={tenantId}
        onChange={id => navigate(scopedHref("/billing", id))}
      />
      <ScopedLedger key={tenantId ?? "global"} tenantId={tenantId} />
    </div>
  );
}
function ScopedLedger({ tenantId }: { tenantId?: number }) {
  const ledger = trpc.servicing.billing.list.useQuery(
    { tenantId },
    { retry: false }
  );
  const [status, setStatus] = useState("");
  const [periodFilter, setPeriodFilter] = useState("");
  const [period, setPeriod] = useState("");
  const [amount, setAmount] = useState("");
  const [creation, setCreation] = useState<CreateDraft | null>(null);
  const [transition, setTransition] = useState<TransitionDraft | null>(null);
  const [notice, setNotice] = useState("");
  const [exportError, setExportError] = useState(false);
  const create = trpc.servicing.billing.create.useMutation({
    retry: false,
    networkMode: "always",
    onSuccess: async result => {
      setNotice(
        `Stored draft ${result.id} at version ${result.version}; re-reading SQL ledger.`
      );
      setCreation(null);
      setPeriod("");
      setAmount("");
      await ledger.refetch();
    },
  });
  const change = trpc.servicing.billing.transition.useMutation({
    retry: false,
    networkMode: "always",
    onSuccess: async result => {
      setNotice(
        `Stored ${result.id}: ${result.status}, version ${result.version}. ${result.status === "settled_sample" ? "Sample marker only; no funds collected." : "No bank or collection command was sent."}`
      );
      setTransition(null);
      await ledger.refetch();
    },
  });
  const rows = (ledger.data?.items ?? []).filter(
    row =>
      (!status || row.status === status) &&
      (!periodFilter || row.period === periodFilter)
  );
  const canExport =
    !ledger.isError && !ledger.isFetching && Boolean(rows.length);
  return (
    <>
      <Panel title="Ledger scope & exact totals">
        <ReadState query={ledger}>
          <p className="text-sm">Coverage: {ledger.data?.coverage}</p>
          <div className="grid sm:grid-cols-3 gap-4">
            {ledger.data &&
              [
                ["Draft sample amount", ledger.data.totalsMinor.draft],
                ["Issued sample amount", ledger.data.totalsMinor.issued],
                [
                  "Sample-settled amount (not revenue)",
                  ledger.data.totalsMinor.settled,
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="text-xs text-slate-400">{label}</p>
                  <p className="font-semibold mt-1">{formatMinor(value)}</p>
                </div>
              ))}
          </div>
          <p className="text-xs text-slate-400">
            Totals cover the server's selected ledger scope, before the local
            status/period filters below. Exact minor-unit strings are retained;
            no floating-point monetary conversion.
          </p>
        </ReadState>
        <Button
          variant="outline"
          disabled={ledger.isFetching}
          onClick={() => void ledger.refetch()}
        >
          Refresh SQL ledger
        </Button>
      </Panel>
      {notice && (
        <p role="status" className="text-blue-200 break-words">
          {notice}
        </p>
      )}
      <Panel title="Invoice records">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">
            Status filter
            <select
              className={`${fieldClass} mt-1`}
              value={status}
              onChange={e => setStatus(e.target.value)}
            >
              <option value="">All statuses</option>
              {["draft", "issued", "settled_sample", "cancelled"].map(value => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Period filter
            <input
              type="month"
              className={`${fieldClass} mt-1`}
              value={periodFilter}
              onChange={e => setPeriodFilter(e.target.value)}
            />
          </label>
          <Button
            className="self-end"
            variant="outline"
            disabled={!canExport}
            onClick={() => {
              setExportError(false);
              try {
                downloadCsv(
                  "prototype-invoices-filtered.csv",
                  invoiceCsv(rows)
                );
              } catch {
                setExportError(true);
              }
            }}
          >
            Export visible invoice CSV
          </Button>
        </div>
        {exportError && (
          <p role="alert" className="text-amber-200">
            CSV download failed. No invoice was changed.
          </p>
        )}
        <ReadState query={ledger} empty={!rows.length}>
          <p className="text-xs text-slate-400">
            Showing {rows.length} matching / {ledger.data?.items.length} loaded
            prototype invoices. Export contains exactly these matching rows and
            allowlisted fields.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {[
                    "Invoice",
                    "Tenant",
                    "Period",
                    "Exact NGN amount",
                    "State / version",
                    "Actions",
                  ].map(label => (
                    <th key={label} className="py-3 pr-4">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(invoice => (
                  <tr key={invoice.id} className="border-t border-slate-700">
                    <td className="py-3 pr-4 font-mono text-xs break-all max-w-48">
                      {invoice.id}
                    </td>
                    <td className="pr-4">#{invoice.tenantId}</td>
                    <td className="pr-4">{invoice.period}</td>
                    <td className="pr-4 whitespace-nowrap">
                      {formatMinor(invoice.amountMinor)}
                    </td>
                    <td className="pr-4">
                      {invoice.status}
                      <span className="block text-xs text-slate-400">
                        v{invoice.version}
                      </span>
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-2">
                        {invoiceActions(invoice.status).map(action => (
                          <Button
                            key={action}
                            size="sm"
                            variant="outline"
                            disabled={ledger.isFetching || change.isPending}
                            onClick={() => {
                              change.reset();
                              setTransition({
                                invoice,
                                action,
                                idempotencyKey:
                                  newCommandKey("invoice-transition"),
                              });
                            }}
                          >
                            {action === "settle_sample"
                              ? "Record sample settlement"
                              : action === "issue"
                                ? "Review issue"
                                : "Review cancel"}
                          </Button>
                        ))}
                      </div>
                      {!invoiceActions(invoice.status).length && (
                        <span className="text-slate-400">
                          Terminal prototype state
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ReadState>
      </Panel>
      <Panel title="Create a prototype invoice draft">
        {tenantId ? (
          <form
            className="space-y-4"
            onSubmit={e => {
              e.preventDefault();
              if (
                !validMajorAmount(amount) ||
                !/^(20\d{2})-(0[1-9]|1[0-2])$/.test(period)
              )
                return;
              create.reset();
              setCreation({
                tenantId,
                period,
                amount,
                idempotencyKey: newCommandKey("invoice-create"),
              });
            }}
          >
            <p className="text-sm">
              Tenant #{tenantId}. One invoice per tenant and month; amount is a
              positive NGN decimal with at most two fractional digits.
            </p>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="text-sm">
                Invoice month
                <input
                  type="month"
                  required
                  min="2000-01"
                  max="2099-12"
                  className={`${fieldClass} mt-1`}
                  value={period}
                  disabled={Boolean(creation) || create.isPending}
                  onChange={e => setPeriod(e.target.value)}
                />
              </label>
              <label className="text-sm">
                Amount in NGN (exact decimal)
                <input
                  inputMode="decimal"
                  required
                  pattern="(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?"
                  maxLength={13}
                  placeholder="e.g. 1250.50"
                  className={`${fieldClass} mt-1`}
                  value={amount}
                  disabled={Boolean(creation) || create.isPending}
                  onChange={e => setAmount(e.target.value)}
                />
              </label>
            </div>
            <Button
              type="submit"
              disabled={
                !validMajorAmount(amount) ||
                !period ||
                create.isPending ||
                Boolean(creation)
              }
            >
              Review draft invoice
            </Button>
          </form>
        ) : (
          <p className="text-sm">
            Select one tenant above before creating a draft. Global ledger
            viewing cannot implicitly choose a tenant.
          </p>
        )}
      </Panel>
      {creation && (
        <Panel title="Review new draft">
          <p>
            Tenant #{creation.tenantId} · {creation.period} · NGN{" "}
            {creation.amount}. This persists a prototype draft only. No issue,
            collection or bank settlement occurs.
          </p>
          {create.isError && (
            <p role="alert" className="text-amber-200">
              Draft creation not confirmed. Refresh the ledger; duplicate
              tenant/month or changed-payload conflicts require review. Retry
              preserves the same command key.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={create.isPending}
              onClick={() => create.mutate(creation)}
            >
              {create.isPending ? "Saving…" : "Confirm prototype draft"}
            </Button>
            <Button
              variant="outline"
              disabled={create.isPending}
              onClick={() => setCreation(null)}
            >
              Discard review
            </Button>
          </div>
        </Panel>
      )}
      {transition && (
        <ReasonDialog
          key={`${transition.invoice.id}:${transition.action}`}
          title={`Review invoice ${transition.action}`}
          open
          pending={change.isPending}
          error={change.isError}
          safeErrorCode={change.error?.data?.code}
          onValidationCorrection={() => {
            setTransition({
              ...transition,
              idempotencyKey: newCommandKey("invoice-transition"),
            });
            change.reset();
          }}
          onClose={() => setTransition(null)}
          onConfirm={reason =>
            change.mutate({
              id: transition.invoice.id,
              expectedVersion: transition.invoice.version,
              action: transition.action,
              reason,
              idempotencyKey: transition.idempotencyKey,
            })
          }
        >
          <p className="break-words text-sm">
            Invoice {transition.invoice.id} · tenant #
            {transition.invoice.tenantId} · period {transition.invoice.period}
          </p>
          <p className="text-sm">
            {formatMinor(transition.invoice.amountMinor)} · current{" "}
            {transition.invoice.status} · expected version{" "}
            {transition.invoice.version}
          </p>
          <p className="text-amber-200 text-sm">
            {transition.action === "settle_sample"
              ? "Record a synthetic sample-settlement marker only. No payment is received, no collection is attempted, and this is not real revenue."
              : transition.action === "issue"
                ? "Mark this internal sample draft as issued. No bill is emailed and no external collection is initiated."
                : "Cancel this unsettled internal prototype invoice. This is not a bank refund or financial reversal."}
          </p>
        </ReasonDialog>
      )}
    </>
  );
}
