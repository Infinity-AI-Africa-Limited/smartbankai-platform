import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  ListFilter,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { sampleActivityCsv, approvalCasesCsv } from "@shared/activity-summary";
import { SpendingSummary } from "./SpendingSummary";
import { formatMoney, statusLabels } from "@shared/banking";
import {
  parseActivityFilter,
  matchesSampleActivity,
  matchesApprovalCase,
  type ActivitySource,
  type ActivityFilter,
} from "@shared/activity-filter";
import { ErrorNotice, type Bootstrap } from "./TaskCards";

/** Search only the supplied sample rows or the authenticated, bounded case read. No command mutation is imported. */
export function Activity({
  data,
  prefix,
  compact = false,
}: {
  data: Bootstrap;
  prefix: string;
  compact?: boolean;
}) {
  const [source, setSource] = useState<ActivitySource>("samples");
  const [draft, setDraft] = useState("");
  const [applied, setApplied] = useState<{
    filter: ActivityFilter;
    summary: string[];
  }>();
  const [clarification, setClarification] = useState("");
  const [downloadNotice, setDownloadNotice] = useState("");
  const downloadUrls = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(
    () => () => {
      downloadUrls.current.forEach((timer, url) => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
      });
      downloadUrls.current.clear();
    },
    []
  );
  const cases = trpc.banking.cases.useQuery(undefined, {
    enabled: !compact && source === "cases",
    retry: false,
  });
  const sampleRows = data.activity.filter(
    a => !applied || matchesSampleActivity(a, applied.filter)
  );
  const caseRows = (cases.data ?? []).filter(
    c => !applied || matchesApprovalCase(c, applied.filter)
  );
  const loaded =
    source === "samples" ? data.activity.length : (cases.data?.length ?? 0);
  const count = source === "samples" ? sampleRows.length : caseRows.length;
  const clear = () => {
    setDraft("");
    setApplied(undefined);
    setClarification("");
    setDownloadNotice("");
  };
  const apply = (text: string) => {
    const result = parseActivityFilter(text, source);
    setDownloadNotice("");
    setDraft(text);
    if (result.kind === "clarification") {
      setClarification(result.message);
      setApplied(undefined);
      return;
    }
    setClarification("");
    setApplied({ filter: result.filter, summary: result.summary });
  };
  const loadingCases = source === "cases" && cases.isLoading;
  const failedCases = source === "cases" && !!cases.error;
  const showResults = !clarification && !loadingCases && !failedCases;
  const canExport =
    showResults && count > 0 && !(source === "cases" && cases.isFetching);
  const download = () => {
    if (!canExport) return;
    let url: string | undefined;
    const anchor = document.createElement("a");
    try {
      // The exact rendered snapshot is exported locally. No fetch or command is involved.
      const csv =
        source === "samples"
          ? sampleActivityCsv(sampleRows)
          : approvalCasesCsv(caseRows);
      url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" })
      );
      anchor.href = url;
      anchor.download = `smartbank-${source === "samples" ? "sample-statement" : "simulated-approval-cases"}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      setDownloadNotice(
        `CSV download started for ${count} ${source === "samples" ? "sample entries" : "simulated approval cases"}. Keep this file private.`
      );
      const createdUrl = url;
      const timer = setTimeout(() => {
        URL.revokeObjectURL(createdUrl);
        downloadUrls.current.delete(createdUrl);
      }, 1000);
      downloadUrls.current.set(createdUrl, timer);
    } catch {
      if (url) URL.revokeObjectURL(url);
      setDownloadNotice(
        "CSV download could not start. Please try again. No payment action was taken."
      );
    } finally {
      anchor.remove();
    }
  };
  return (
    <section className="sb-panel sb-activity">
      <div className="sb-section-head">
        <div>
          <span className="sb-eyebrow">
            {compact ? "A QUICK LOOK" : "YOUR ACCOUNT STORY"}
          </span>
          <h2>{compact ? "Recent activity" : "Activity & approval cases"}</h2>
        </div>
        {compact && (
          <Link href={`${prefix}/transactions`}>
            View all <ArrowUpRight size={15} />
          </Link>
        )}
      </div>
      {!compact && (
        <>
          <div
            className="sb-activity-sources"
            role="group"
            aria-label="Activity data source"
          >
            <button
              type="button"
              aria-pressed={source === "samples"}
              onClick={() => {
                setSource("samples");
                clear();
              }}
            >
              Sample statement <span>6 entries</span>
            </button>
            <button
              type="button"
              aria-pressed={source === "cases"}
              onClick={() => {
                setSource("cases");
                clear();
              }}
            >
              My approval cases <span>Latest 50</span>
            </button>
          </div>
          <form
            className="sb-activity-filter"
            onSubmit={e => {
              e.preventDefault();
              apply(draft);
            }}
          >
            <label htmlFor="sb-filter-input">
              <ListFilter size={17} /> Find a transaction in your own words
            </label>
            <div className="sb-filter-compose">
              <textarea
                id="sb-filter-input"
                maxLength={500}
                rows={2}
                value={draft}
                onChange={e => setDraft(e.target.value)}
                placeholder={
                  source === "samples"
                    ? "e.g. Show debits over ₦10,000 at Shoprite"
                    : "e.g. Show cases status confirmed"
                }
                aria-describedby="sb-filter-help"
                aria-invalid={!!clarification}
              />
              <button
                className="sb-button"
                disabled={!draft.trim() || loadingCases}
              >
                <Search size={16} /> Apply filter
              </button>
            </div>
            <p id="sb-filter-help">
              Read-only search. Combine amount, name and explicit dates with
              “and”. NGN principal only, excluding fees.{" "}
              {source === "samples"
                ? "Use marked for review or unmarked; no payment-status inference."
                : "Dates refer to when your case was created, in Africa/Lagos."}
            </p>
          </form>
          <div className="sb-filter-examples" aria-label="Filter examples">
            {(source === "samples"
              ? [
                  "Show debits over ₦10,000",
                  "At Shoprite",
                  "On 7 December 2026",
                ]
              : [
                  "Show cases status confirmed",
                  'Show cases to "Ada"',
                  "Show cases over ₦10,000",
                ]
            ).map(text => (
              <button key={text} type="button" onClick={() => apply(text)}>
                {text}
                <ChevronRight size={12} />
              </button>
            ))}
          </div>
          <div className="sb-filter-summary">
            <div role="status" aria-live="polite">
              {clarification ? (
                <p>No filter applied. Clarify your search below.</p>
              ) : loadingCases ? (
                <p>Loading your approval cases…</p>
              ) : failedCases ? (
                <p>Approval cases unavailable. No result count is available.</p>
              ) : (
                <p>
                  <strong>
                    {count} of {loaded}
                  </strong>{" "}
                  {source === "samples" ? "sample entries" : "loaded cases"}
                  {applied ? " match" : " shown"}.
                </p>
              )}
              {applied && !clarification && (
                <div className="sb-filter-chips">
                  {applied.summary.map((s, i) => (
                    <span key={`${i}:${s}`}>{s}</span>
                  ))}
                </div>
              )}
            </div>
            {(draft || applied || clarification) && (
              <button type="button" className="sb-text-button" onClick={clear}>
                <X size={14} /> Clear filter
              </button>
            )}
          </div>
          <div className="sb-export-row">
            <p id="sb-export-help">
              Chart and CSV follow the applied results, not unapplied text. The
              CSV contains only the visible rows; no signing credentials or
              challenge data.
            </p>
            <button
              type="button"
              className="sb-button secondary"
              onClick={download}
              disabled={!canExport}
              aria-describedby="sb-export-help"
            >
              Download CSV
            </button>
          </div>
          <p className="sb-download-notice" role="status" aria-live="polite">
            {downloadNotice}
          </p>
          {showResults && source === "samples" && (
            <SpendingSummary rows={sampleRows} />
          )}
          {showResults && source === "cases" && (
            <p className="sb-spending-case-note">
              Spending chart unavailable for approval cases. Proposed, pending,
              unknown and even simulator-confirmed cases are not actual bank
              debits. Exported amounts are proposed principal, not money spent.
            </p>
          )}
          {clarification && <ErrorNotice message={clarification} />}
          {failedCases && (
            <ErrorNotice
              message="We could not load your cases. Refresh to read their authoritative status; no replacement payment is prepared."
              retry={() => {
                void cases.refetch();
              }}
            />
          )}
          <h3 className="sb-subhead">
            {source === "samples"
              ? "Sample statement · 5–9 December 2026"
              : "Your approval cases · sandbox only"}
          </h3>
          {source === "cases" && (
            <p className="sb-filter-coverage">
              Search covers only your latest 50 cases by last update, not full
              account history. Date filters use the case creation date in
              Africa/Lagos. A case is not a bank statement transaction.
            </p>
          )}
        </>
      )}
      {showResults && (compact || source === "samples") && (
        <div className="sb-transaction-list" data-testid="sample-results">
          {sampleRows.slice(0, compact ? 3 : sampleRows.length).map(a => (
            <div className="sb-transaction-row" key={a.id}>
              <span
                className={`sb-transaction-icon ${a.direction === "credit" ? "incoming" : ""}`}
              >
                {a.direction === "credit" ? (
                  <ArrowDownLeft size={18} />
                ) : (
                  <ArrowUpRight size={18} />
                )}
              </span>
              <span>
                <strong>{a.name}</strong>
                <small>
                  {a.category} ·{" "}
                  {new Date(`${a.date}T12:00:00Z`).toLocaleDateString("en-GB", {
                    month: "short",
                    day: "numeric",
                  })}
                </small>
              </span>
              <span>
                <strong className={a.direction === "credit" ? "sb-mint" : ""}>
                  {a.direction === "credit" ? "+" : "−"}
                  {formatMoney(a.amountMinor)}
                </strong>
                {a.review && (
                  <small className="sb-amber">Marked for review</small>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      {showResults && !compact && source === "cases" && (
        <div className="sb-case-list" data-testid="case-results">
          {caseRows.map(c => (
            <Link key={c.id} href={`${prefix}/review/${c.id}`}>
              <span className="sb-transaction-icon">
                <ArrowUpRight size={18} />
              </span>
              <span>
                <strong>{c.envelope.beneficiaryName}</strong>
                <small>{statusLabels[c.status]} · sandbox</small>
              </span>
              <span>
                <strong>{formatMoney(c.envelope.amountMinor)}</strong>
                <small>
                  {new Date(c.createdAt).toLocaleDateString("en-GB", {
                    timeZone: "Africa/Lagos",
                  })}
                </small>
              </span>
              <ChevronRight size={16} />
            </Link>
          ))}
        </div>
      )}
      {showResults && !compact && count === 0 && (
        <div className="sb-empty">
          <ShieldCheck size={24} />
          <p>
            {applied
              ? "No matches in this data source. Change a constraint or clear the filter."
              : source === "cases"
                ? "No approval cases yet. A transfer starts with a review, never an AI action."
                : "No sample entries available."}
          </p>
        </div>
      )}
      <small className="sb-statement-note">
        Sample transactions are separate from simulated transfer cases. The
        simulator does not debit these balances. Filtering never prepares,
        approves or sends a payment.
      </small>
    </section>
  );
}
