import { useEffect, useId, useRef, useState } from "react";
import {
  displayNgn,
  summarizeSampleSpending,
  type SampleActivity,
} from "@shared/activity-summary";

/** Hover/focus content stays available under the pointer; touch and Enter can toggle it. */
function CategoryDetails({
  label,
  basisPoints,
  rows,
}: {
  label: string;
  basisPoints: number;
  rows: readonly SampleActivity[];
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const hovering = useRef(false);
  const pointer = useRef<{ type: string; wasOpen: boolean } | null>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div
      ref={root}
      className="sb-category-detail"
      onPointerEnter={event => {
        if (event.pointerType === "mouse") {
          hovering.current = true;
          setOpen(true);
        }
      }}
      onPointerLeave={() => {
        hovering.current = false;
        if (!root.current?.contains(document.activeElement)) setOpen(false);
      }}
      onBlurCapture={event => {
        if (
          !hovering.current &&
          !event.currentTarget.contains(event.relatedTarget as Node | null)
        )
          setOpen(false);
      }}
    >
      <button
        type="button"
        className="sb-category-trigger"
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={open ? id : undefined}
        aria-label={`Transaction details for ${label}`}
        onFocus={() => setOpen(true)}
        onPointerDown={event => {
          pointer.current = { type: event.pointerType, wasOpen: open };
        }}
        onClick={event => {
          if (event.detail === 0) setOpen(value => !value);
          else if (pointer.current?.type !== "mouse")
            setOpen(!pointer.current?.wasOpen);
          else setOpen(true);
          pointer.current = null;
        }}
      >
        <span>
          {label}
          <small aria-hidden="true">View details</small>
        </span>
        <span className="sb-spending-track" aria-hidden="true">
          <span style={{ width: `${basisPoints / 100}%` }} />
        </span>
      </button>
      {open && (
        <div id={id} className="sb-chart-tooltip" role="tooltip">
          <strong>{label} · filtered sample debits</strong>
          <ul>
            {rows.map(row => (
              <li key={row.id}>
                <span>{row.name}</span>
                <span>
                  {row.date} · {displayNgn(row.amountMinor)}
                  {row.review ? " · Marked for review" : ""}
                </span>
              </li>
            ))}
          </ul>
          <small>
            Hover or focus to read. Tap or press Enter to toggle; Escape
            dismisses. No payment action.
          </small>
        </div>
      )}
    </div>
  );
}

/** Deterministic bars use integer basis points; the readable table retains exact cents. */
export function SpendingSummary({ rows }: { rows: readonly SampleActivity[] }) {
  const summary = summarizeSampleSpending(rows);
  return (
    <figure
      className="sb-spending"
      aria-labelledby="sb-spending-title"
      data-testid="spending-summary"
    >
      <div className="sb-spending-head">
        <div>
          <span className="sb-eyebrow">APPLIED RESULTS · SAMPLE STATEMENT</span>
          <h3 id="sb-spending-title">Spending by category</h3>
        </div>
        <div
          className="sb-spending-total"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          <strong data-testid="spending-total">
            {displayNgn(summary.totalMinor)}
          </strong>
          <small>
            {summary.debitCount} sample debits · {summary.creditCount} credits
            excluded
          </small>
        </div>
      </div>
      <figcaption>
        NGN principal only, excluding fees. Bars show each category’s share of
        the filtered sample debit total. This is not live account spending.
        Hover, focus or tap a category for its matching transaction details.
      </figcaption>
      {summary.debitCount === 0 ? (
        <p className="sb-spending-empty">
          No sample debit spending in these results. Credits do not count as
          spending.
        </p>
      ) : (
        <table className="sb-spending-table">
          <caption className="sb-sr-only">
            Exact filtered sample spending by category, in NGN
          </caption>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Debits</th>
              <th scope="col">Principal (NGN)</th>
            </tr>
          </thead>
          <tbody>
            {summary.groups.map(group => (
              <tr key={group.label}>
                <th scope="row">
                  <CategoryDetails
                    key={JSON.stringify(
                      rows
                        .filter(
                          row =>
                            row.direction === "debit" &&
                            row.category === group.label
                        )
                        .map(
                          ({
                            id,
                            name,
                            date,
                            category,
                            direction,
                            amountMinor,
                            review,
                          }) => [
                            id,
                            name,
                            date,
                            category,
                            direction,
                            amountMinor,
                            review,
                          ]
                        )
                    )}
                    label={group.label}
                    basisPoints={group.basisPoints}
                    rows={rows.filter(
                      row =>
                        row.direction === "debit" &&
                        row.category === group.label
                    )}
                  />
                </th>
                <td>{group.count}</td>
                <td>{displayNgn(group.amountMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </figure>
  );
}
