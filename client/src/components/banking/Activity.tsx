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
import {
  emptySpendingRefinement,
  spendingRefinementSummary,
  type SpendingRefinement,
} from "@shared/spending-refinement";
import { SpendingSummary } from "./SpendingSummary";
import { formatMoney, statusLabels } from "@shared/banking";
import {
  parseActivityFilter,
  matchesApprovalCase,
} from "@shared/activity-filter";
import { ErrorNotice, type Bootstrap } from "./TaskCards";
import {
  useActivityViewState,
  sampleViewError,
  sampleViewRows,
  type ActivityViewState,
} from "@/hooks/useActivityViewState";
import {
  activityNavigationSummary,
  matchesCaseKeyword,
  sortApprovalCases,
} from "@shared/activity-navigation";
import { ActivityNavigation } from "./ActivityNavigation";
import { useBrowserOnline } from "@/hooks/useBrowserOnline";
import { useGuidanceMotion } from "@/hooks/useGuidanceMotion";
import { customerReadErrorMessage } from "@shared/customer-availability";
import { CustomerTransactionDetails } from "./CustomerTransactionDetails";

/** Search only the supplied sample rows or the authenticated, bounded case read. No command mutation is imported. */
export function Activity({
  data,
  prefix,
  compact = false,
  view: suppliedView,
}: {
  data: Bootstrap;
  prefix: string;
  compact?: boolean;
  view?: ActivityViewState;
}) {
  const localView = useActivityViewState();
  const view = suppliedView ?? localView;
  const {
    source,
    setSource,
    draft,
    setDraft,
    applied,
    setApplied,
    clarification,
    setClarification,
    refinement,
    setRefinement,
    badDateInput,
    setBadDateInput,
    dateInputVersion,
    setDateInputVersion,
    keyword,
    setKeyword,
    sort,
    setSort,
  } = view;
  const online = useBrowserOnline();
  const { reduced } = useGuidanceMotion();
  const [downloadNotice, setDownloadNotice] = useState("");
  const categories = Array.from(
    new Set(data.activity.map(row => row.category))
  ).sort();
  const refinementError =
    source === "samples"
      ? sampleViewError(data.activity, view)
      : keyword.length > 100
        ? "Use a keyword of 100 characters or fewer."
        : null;
  const navigationSummary = activityNavigationSummary(keyword, sort);
  const refinementSummary =
    source === "samples" ? spendingRefinementSummary(refinement) : [];
  const hasRefinement = !!(
    refinement.from ||
    refinement.to ||
    refinement.category ||
    badDateInput.from ||
    badDateInput.to
  );
  const [pdfPending, setPdfPending] = useState(false);
  const pdfInFlight = useRef(false);
  const mounted = useRef(true);
  const downloadUrls = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      downloadUrls.current.forEach((timer, url) => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
      });
      downloadUrls.current.clear();
    };
  }, []);
  const cases = trpc.banking.cases.useQuery(undefined, {
    enabled: !compact && source === "cases",
    retry: false,
    refetchOnReconnect: false,
  });
  const sampleRows = sampleViewRows(data.activity, view);
  const caseRows =
    keyword.length > 100
      ? []
      : sortApprovalCases(
          (cases.data ?? []).filter(
            c =>
              (!applied || matchesApprovalCase(c, applied.filter)) &&
              matchesCaseKeyword(c, keyword)
          ),
          sort
        );
  const loaded =
    source === "samples" ? data.activity.length : (cases.data?.length ?? 0);
  const count = source === "samples" ? sampleRows.length : caseRows.length;
  const resetRefinement = () => {
    setRefinement(emptySpendingRefinement());
    setBadDateInput({ from: false, to: false });
    // Native date controls can retain incomplete segments while value is blank.
    setDateInputVersion(version => version + 1);
    setDownloadNotice("");
  };
  const clear = () => {
    setDraft("");
    setKeyword("");
    setSort("original");
    setApplied(undefined);
    setClarification("");
    setDownloadNotice("");
    resetRefinement();
  };
  const refine = (next: SpendingRefinement) => {
    setRefinement(next);
    setDownloadNotice("");
  };
  const changeDate = (field: "from" | "to", input: HTMLInputElement) => {
    const badInput = input.validity.badInput;
    setBadDateInput(previous => ({ ...previous, [field]: badInput }));
    refine({ ...refinement, [field]: input.value });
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
  const loadingCases =
    source === "cases" && cases.isPending && cases.fetchStatus !== "paused";
  const unavailableCases =
    source === "cases" &&
    !cases.data &&
    (cases.fetchStatus === "paused" || !online);
  const failedCases = source === "cases" && !!cases.error;
  const showResults =
    !clarification &&
    !refinementError &&
    !loadingCases &&
    !failedCases &&
    !unavailableCases;
  // Also used after lazy PDF code loads: never download an out-of-date result set.
  const snapshotKey = JSON.stringify({
    source,
    applied: applied?.summary,
    refinement,
    keyword,
    sort,
    clarification,
    refinementError,
    rows:
      source === "samples"
        ? sampleRows.map(
            ({ id, name, date, category, direction, amountMinor, review }) => [
              id,
              name,
              date,
              category,
              direction,
              amountMinor,
              review,
            ]
          )
        : caseRows.map(c => [c.id, c.version]),
    showResults,
  });
  const latestSnapshot = useRef(snapshotKey);
  latestSnapshot.current = snapshotKey;
  const canExport =
    showResults && count > 0 && !(source === "cases" && cases.isFetching);
  const saveBlob = (blob: Blob, filename: string) => {
    let url: string | undefined;
    const anchor = document.createElement("a");
    try {
      url = URL.createObjectURL(blob);
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      const createdUrl = url;
      const timer = setTimeout(() => {
        URL.revokeObjectURL(createdUrl);
        downloadUrls.current.delete(createdUrl);
      }, 1000);
      downloadUrls.current.set(createdUrl, timer);
    } catch (error) {
      if (url) URL.revokeObjectURL(url);
      throw error;
    } finally {
      anchor.remove();
    }
  };
  const download = () => {
    if (!canExport) return;
    try {
      // The exact rendered snapshot is exported locally. No fetch or command is involved.
      const csv =
        source === "samples"
          ? sampleActivityCsv(sampleRows)
          : approvalCasesCsv(caseRows);
      saveBlob(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
        `smartbank-${source === "samples" ? "sample-statement" : "simulated-approval-cases"}-${new Date().toISOString().slice(0, 10)}.csv`
      );
      setDownloadNotice(
        `CSV download started for ${count} ${source === "samples" ? "sample entries" : "simulated approval cases"}. Keep this file private.`
      );
    } catch {
      setDownloadNotice(
        "CSV download could not start. Please try again. No payment action was taken."
      );
    }
  };
  const downloadPdf = async () => {
    if (!canExport || source !== "samples" || pdfInFlight.current) return;
    const startedKey = snapshotKey;
    const rows = sampleRows.map(
      ({ id, name, category, date, direction, amountMinor, review }) => ({
        id,
        name,
        category,
        date,
        direction,
        amountMinor,
        review,
      })
    );
    const constraints = [
      ...(applied?.summary ?? ["All sample entries"]),
      ...refinementSummary,
      ...navigationSummary,
    ];
    const generatedAt = new Date();
    pdfInFlight.current = true;
    setPdfPending(true);
    setDownloadNotice("Preparing PDF spending report…");
    try {
      const { buildSampleSpendingPdf } = await import("@/lib/spending-pdf");
      if (!mounted.current) return;
      if (latestSnapshot.current !== startedKey) {
        setDownloadNotice(
          "Results changed while preparing the PDF. Download again for the current results."
        );
        return;
      }
      const pdf = buildSampleSpendingPdf({ rows, constraints, generatedAt });
      saveBlob(
        new Blob([pdf], { type: "application/pdf" }),
        `smartbank-sample-spending-${generatedAt.toISOString().slice(0, 10)}.pdf`
      );
      setDownloadNotice(
        `PDF download started for ${rows.length} sample entries, with the filtered spending summary. Keep this file private.`
      );
    } catch {
      if (mounted.current)
        setDownloadNotice(
          "PDF download could not start. Please try again. No payment action was taken."
        );
    } finally {
      pdfInFlight.current = false;
      if (mounted.current) setPdfPending(false);
    }
  };
  return (
    <section
      className={`sb-panel sb-activity${compact ? " sb-activity-compact" : ""}`}
      data-motion={compact ? (reduced ? "reduced" : "full") : undefined}
    >
      <div className="sb-section-head">
        <div>
          <span className="sb-eyebrow">
            {compact ? "A QUICK LOOK" : "YOUR ACCOUNT STORY"}
          </span>
          <h2>{compact ? "Recent activity" : "Activity & approval cases"}</h2>
        </div>
        <div className="sb-activity-head-actions">
          <details
            className="sb-export-menu"
            key={`export:${snapshotKey}`}
            onKeyDown={event => {
              if (event.key === "Escape" && event.currentTarget.open) {
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }
            }}
          >
            <summary>Export transactions</summary>
            <div className="sb-export-menu-options">
              <p>
                {showResults
                  ? source === "samples"
                    ? `${count} matching sample entries.`
                    : `${count} matching simulated cases.`
                  : "Results unavailable. Correct the filters or refresh read-only history before exporting."}{" "}
                Export the applied filters and visible sort order.
                {compact && source === "samples"
                  ? " Includes all matching samples, not just the three recent rows."
                  : ""}
              </p>
              <button
                type="button"
                className="sb-button secondary"
                disabled={!canExport}
                onClick={download}
              >
                Export CSV file
              </button>
              <button
                type="button"
                className="sb-button secondary"
                disabled={!canExport || source !== "samples" || pdfPending}
                onClick={() => {
                  void downloadPdf();
                }}
                aria-busy={pdfPending}
              >
                Export PDF file
              </button>
              {source === "cases" && (
                <small>
                  Case history is CSV-only. Proposed simulator amounts are not a
                  bank spending statement.
                </small>
              )}
              <small>Keep exported financial information private.</small>
            </div>
          </details>
          {compact && (
            <Link href={`${prefix}/transactions`}>
              View all <ArrowUpRight size={15} />
            </Link>
          )}
        </div>
      </div>
      {compact && (
        <p className="sb-download-notice" role="status" aria-live="polite">
          {downloadNotice}
        </p>
      )}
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
          <ActivityNavigation
            view={view}
            onChange={() => setDownloadNotice("")}
          />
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
          {source === "samples" && (
            <fieldset
              className="sb-spending-refinement"
              aria-describedby="sb-refinement-help"
            >
              <legend>Refine spending results</legend>
              <p id="sb-refinement-help">
                Narrow the applied search by inclusive statement dates or
                category. Chart, listed entries, CSV and PDF update together.
                Sample dates: 5–9 December 2026.
              </p>
              <div className="sb-refinement-fields">
                <label>
                  From date
                  <input
                    key={`from-${dateInputVersion}`}
                    type="date"
                    value={refinement.from}
                    min="0001-01-01"
                    max="9999-12-31"
                    onInput={e => changeDate("from", e.currentTarget)}
                    aria-invalid={!!refinementError}
                    aria-describedby={
                      refinementError ? "sb-refinement-error" : undefined
                    }
                  />
                </label>
                <label>
                  To date
                  <input
                    key={`to-${dateInputVersion}`}
                    type="date"
                    value={refinement.to}
                    min="0001-01-01"
                    max="9999-12-31"
                    onInput={e => changeDate("to", e.currentTarget)}
                    aria-invalid={!!refinementError}
                    aria-describedby={
                      refinementError ? "sb-refinement-error" : undefined
                    }
                  />
                </label>
                <label>
                  Transaction category
                  <select
                    aria-label="Transaction category"
                    value={refinement.category}
                    onChange={e =>
                      refine({ ...refinement, category: e.target.value })
                    }
                  >
                    <option value="">All categories</option>
                    {categories.map(category => (
                      <option key={category} value={category}>
                        {category}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {hasRefinement && (
                <button
                  type="button"
                  className="sb-text-button"
                  onClick={resetRefinement}
                >
                  Reset date & category
                </button>
              )}
              {refinementError && (
                <p id="sb-refinement-error" role="alert">
                  {refinementError}
                </p>
              )}
            </fieldset>
          )}
          <div className="sb-filter-summary">
            <div role="status" aria-live="polite">
              {refinementError ? (
                <p>
                  Results unavailable. Correct the date or category refinement.
                </p>
              ) : clarification ? (
                <p>No filter applied. Clarify your search below.</p>
              ) : unavailableCases ? (
                <p>
                  You're offline. Your approval cases have not been loaded; no
                  history or result count is available.
                </p>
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
                  {applied || hasRefinement || keyword.trim()
                    ? " match"
                    : " shown"}
                  .
                </p>
              )}
              {applied && !clarification && (
                <div className="sb-filter-chips">
                  {applied.summary.map((s, i) => (
                    <span key={`${i}:${s}`}>{s}</span>
                  ))}
                </div>
              )}
              {navigationSummary.length > 0 && (
                <div className="sb-filter-chips">
                  {navigationSummary.map(item => (
                    <span key={item}>{item}</span>
                  ))}
                </div>
              )}
              {!refinementError && refinementSummary.length > 0 && (
                <div className="sb-filter-chips">
                  {refinementSummary.map(item => (
                    <span key={item}>{item}</span>
                  ))}
                </div>
              )}
            </div>
            {(draft ||
              applied ||
              clarification ||
              hasRefinement ||
              keyword ||
              sort !== "original") && (
              <button type="button" className="sb-text-button" onClick={clear}>
                <X size={14} /> Clear filter
              </button>
            )}
          </div>
          <div className="sb-export-row">
            <p id="sb-export-help">
              Chart, CSV and PDF follow the applied results and date/category
              refinements, quick keyword and visible sort order, not unapplied
              natural-language text. Downloads contain only visible sample
              entries or allowlisted case fields; no signing credentials or
              challenge data. PDF spending reports cover the sample statement
              only.
            </p>
            <div className="sb-export-actions">
              <button
                type="button"
                className="sb-button secondary"
                onClick={download}
                disabled={!canExport}
                aria-describedby="sb-export-help"
              >
                Download CSV
              </button>
              <button
                type="button"
                className="sb-button secondary"
                onClick={() => {
                  void downloadPdf();
                }}
                disabled={!canExport || source !== "samples" || pdfPending}
                aria-describedby="sb-export-help"
                aria-busy={pdfPending}
              >
                {pdfPending ? "Preparing PDF…" : "Download PDF report"}
              </button>
            </div>
          </div>
          <p className="sb-download-notice" role="status" aria-live="polite">
            {downloadNotice}
          </p>
          {showResults && source === "samples" && (
            <SpendingSummary key={snapshotKey} rows={sampleRows} />
          )}
          {showResults && source === "cases" && (
            <p className="sb-spending-case-note">
              Spending chart unavailable for approval cases. Proposed, pending,
              unknown and even simulator-confirmed cases are not actual bank
              debits. Exported amounts are proposed principal, not money spent.
            </p>
          )}
          {clarification && <ErrorNotice message={clarification} />}
          {unavailableCases && (
            <p className="sb-offline-inline" role="status">
              Reconnect, then refresh read-only case status. An unread history
              is not an empty history; do not prepare a replacement payment.
            </p>
          )}
          {!online && source === "cases" && !!cases.data && (
            <p className="sb-offline-inline" role="status">
              These are the last loaded cases. Current status is unverified
              while offline; never resend a payment.
            </p>
          )}
          {failedCases && (
            <ErrorNotice
              message={customerReadErrorMessage(
                "cases",
                online,
                cases.error?.data?.code
              )}
              retry={
                online
                  ? () => {
                      void cases.refetch();
                    }
                  : undefined
              }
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
      {showResults && source === "samples" && (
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
              <CustomerTransactionDetails row={a} prefix={prefix} />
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
      {compact && source === "cases" && (
        <p className="sb-empty">
          Approval cases are not bank spending. Open Activity to inspect their
          existing status, or choose sample spending above.
        </p>
      )}
      {compact && !showResults && (
        <p className="sb-empty">
          Sample results are unavailable until you correct the applied filters
          in Activity.
        </p>
      )}
      {showResults && source === "samples" && compact && (
        <p className="sb-filter-coverage">
          Showing up to 3 of {sampleRows.length} filtered sample entries. The
          donut uses all matching entries.
        </p>
      )}
      {showResults && count === 0 && (
        <div className="sb-empty">
          <ShieldCheck size={24} />
          <p>
            {applied || hasRefinement || keyword.trim()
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
