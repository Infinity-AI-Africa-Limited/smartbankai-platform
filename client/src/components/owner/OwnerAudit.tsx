import { useState } from "react";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Panel, ReadState, fieldClass, linkClass } from "./OwnerUI";
import {
  auditEventDestination,
  auditCsv,
  downloadCsv,
  eventCsv,
  isoDate,
  matchesAudit,
} from "./model";
import OwnerReports from "./OwnerReports";

type Filters = { action: string; from: string; to: string };
function FilterInputs({
  value,
  onChange,
}: {
  value: Filters;
  onChange: (value: Filters) => void;
}) {
  return (
    <div className="grid sm:grid-cols-3 gap-3">
      <label className="text-sm">
        Action contains
        <input
          aria-label="Audit action contains"
          maxLength={80}
          className={`${fieldClass} mt-1`}
          value={value.action}
          onChange={e => onChange({ ...value, action: e.target.value })}
        />
      </label>
      <label className="text-sm">
        From date (UTC, inclusive)
        <input
          type="date"
          aria-label="Audit from date"
          className={`${fieldClass} mt-1`}
          value={value.from}
          onChange={e => onChange({ ...value, from: e.target.value })}
        />
      </label>
      <label className="text-sm">
        Through date (UTC, inclusive)
        <input
          type="date"
          aria-label="Audit through date"
          className={`${fieldClass} mt-1`}
          value={value.to}
          min={value.from || undefined}
          onChange={e => onChange({ ...value, to: e.target.value })}
        />
      </label>
    </div>
  );
}
export default function OwnerAudit({ tenantId }: { tenantId?: number }) {
  const [draft, setDraft] = useState<Filters>({ action: "", from: "", to: "" });
  const [filters, setFilters] = useState(draft);
  const [offset, setOffset] = useState(0);
  const [exportError, setExportError] = useState(false);
  const general = trpc.compliance.auditLogs.useQuery(
    { tenantId, limit: 100 },
    { retry: false }
  );
  const events = trpc.servicing.audit.list.useQuery(
    { tenantId, limit: 25, offset },
    { retry: false }
  );
  const generalRows = (general.data ?? []).filter(row =>
    matchesAudit(row, filters.action, filters.from, filters.to)
  );
  const eventRows = (events.data?.items ?? []).filter(row =>
    matchesAudit(row, filters.action, filters.from, filters.to)
  );
  const invalidDates = Boolean(draft.from && draft.to && draft.from > draft.to);
  const exporting = (kind: "general" | "events") => {
    setExportError(false);
    try {
      downloadCsv(
        kind === "general"
          ? "general-audit-loaded-window.csv"
          : `servicing-events-page-${offset}.csv`,
        kind === "general" ? auditCsv(generalRows) : eventCsv(eventRows)
      );
    } catch {
      setExportError(true);
    }
  };
  return (
    <div className="space-y-6">
      <Panel title="Audit snapshot filters">
        <form
          className="space-y-3"
          onSubmit={e => {
            e.preventDefault();
            if (!invalidDates) setFilters({ ...draft });
          }}
        >
          <FilterInputs value={draft} onChange={setDraft} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={invalidDates}>
              Apply metadata filters
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const empty = { action: "", from: "", to: "" };
                setDraft(empty);
                setFilters(empty);
              }}
            >
              Reset filters
            </Button>
          </div>
          {invalidDates && (
            <p role="alert" className="text-amber-200">
              The through date must not precede the from date.
            </p>
          )}
        </form>
        <p className="text-xs text-slate-400">
          Applied filters: action {filters.action || "any"}; UTC dates{" "}
          {filters.from || "unbounded"} through {filters.to || "unbounded"}.
          Filters apply only to each loaded source window/page, not the full
          historical database. Raw audit details, IPs and unredacted customer
          identifiers are never exported.
        </p>
        {exportError && (
          <p role="alert" className="text-amber-200">
            CSV download could not be created; no audit record was altered.
          </p>
        )}
      </Panel>
      <Panel title="General administration / legacy audit">
        <ReadState query={general} empty={!generalRows.length}>
          <p className="text-xs text-slate-400">
            Latest up to 100 SQL general audit records: {generalRows.length}{" "}
            matching of {general.data?.length} loaded. No claim of complete
            historical coverage. Reason/detail payloads are intentionally not
            exposed by this reader.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {["UTC time", "Event", "Actor", "Tenant", "Resource"].map(
                    label => (
                      <th key={label} className="py-3 pr-4">
                        {label}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {generalRows.map(row => (
                  <tr key={row.id} className="border-t border-slate-700">
                    <td className="py-3 pr-4 whitespace-nowrap">
                      {isoDate(row.createdAt)}
                    </td>
                    <td className="pr-4">
                      {row.action}
                      <span className="block text-xs text-slate-400">
                        #{row.id}
                      </span>
                    </td>
                    <td className="pr-4">{row.userId ?? "not recorded"}</td>
                    <td className="pr-4">
                      {row.tenantId ?? "platform / not recorded"}
                    </td>
                    <td className="break-words">
                      {row.resource ?? "not recorded"} ·{" "}
                      {row.resourceId ?? "not recorded"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ReadState>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={general.isFetching}
            onClick={() => void general.refetch()}
          >
            Refresh general audit
          </Button>
          <Button
            disabled={
              general.isError || general.isFetching || !generalRows.length
            }
            onClick={() => exporting("general")}
          >
            Export matching general audit CSV
          </Button>
        </div>
      </Panel>
      <Panel title="Append-only servicing events">
        <ReadState query={events} empty={!eventRows.length}>
          <p className="text-xs text-slate-400">
            Page offset {offset}, latest-first: {eventRows.length} matching /{" "}
            {events.data?.items.length} loaded / {events.data?.total} scoped SQL
            events. Date/action filters narrow this page only.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  {["UTC time", "Action", "Tenant / actor", "Request"].map(
                    label => (
                      <th key={label} className="py-3 pr-4">
                        {label}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {eventRows.map(row => {
                  const destination = auditEventDestination(row);
                  return (
                    <tr key={row.id} className="border-t border-slate-700">
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {isoDate(row.createdAt)}
                      </td>
                      <td className="pr-4">
                        {row.action}
                        <span className="block text-xs text-slate-400 break-all">
                          {row.id}
                        </span>
                      </td>
                      <td className="pr-4">
                        #{row.tenantId} / #{row.actorUserId}
                      </td>
                      <td className="break-all">
                        {destination.href ? (
                          <Link className={linkClass} href={destination.href}>
                            {row.requestId}
                          </Link>
                        ) : (
                          <span>
                            {row.requestId} ({destination.label})
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ReadState>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!offset || events.isFetching}
            onClick={() => setOffset(Math.max(0, offset - 25))}
          >
            Previous event page
          </Button>
          <Button
            variant="outline"
            disabled={
              events.isError ||
              events.isFetching ||
              !events.data ||
              offset + events.data.items.length >= events.data.total ||
              offset >= 10000
            }
            onClick={() => setOffset(offset + 25)}
          >
            Next event page
          </Button>
          <Button
            variant="outline"
            disabled={events.isFetching}
            onClick={() => void events.refetch()}
          >
            Refresh events
          </Button>
          <Button
            disabled={events.isError || events.isFetching || !eventRows.length}
            onClick={() => exporting("events")}
          >
            Export matching event-page CSV
          </Button>
        </div>
      </Panel>
      <OwnerReports tenantId={tenantId} />
    </div>
  );
}
