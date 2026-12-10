import React from "react";
import {
  displayNgn,
  summarizeSampleSpending,
  type SampleActivity,
} from "@shared/activity-summary";
import {
  buildSpendingDonutGeometry,
  displayBasisPoints,
  spendingCategoryColor,
} from "@shared/spending-donut";

export type SpendingDonutProps = {
  rows: readonly SampleActivity[];
  constraints?: string[];
};

export function SpendingDonut({ rows, constraints = [] }: SpendingDonutProps) {
  const summary = summarizeSampleSpending(rows);
  const segments = buildSpendingDonutGeometry(summary);
  const headingId = "sb-donut-heading";
  const hasDebits = BigInt(summary.totalMinor) > BigInt(0);
  const constraintText =
    constraints.length > 0
      ? ` Applied filters: ${constraints.join(", ")}.`
      : "";

  return (
    <section
      className="sb-donut-panel"
      aria-labelledby={headingId}
      data-testid="dashboard-donut"
      data-total-minor={summary.totalMinor}
    >
      <div className="sb-donut-layout">
        <div className="sb-donut-graphic">
          <h2 id={headingId}>Spending by category</h2>
          {hasDebits ? (
            <div className="sb-donut-center-node">
              <span>Total sample spending</span>
              <strong>{displayNgn(summary.totalMinor)}</strong>
            </div>
          ) : (
            <p className="sb-donut-empty">
              No sample spending in these results.
              {summary.creditCount > 0 && (
                <>
                  {" "}
                  {summary.creditCount} credit
                  {summary.creditCount === 1 ? "" : "s"} excluded.
                </>
              )}
            </p>
          )}
          <svg
            className="sb-donut"
            viewBox="0 0 100 100"
            role="img"
            aria-hidden="true"
          >
            <circle
              className="sb-donut-track"
              cx="50"
              cy="50"
              r="40"
              pathLength="1000000"
            />
            {segments.map(segment => (
              <circle
                key={segment.label}
                className="sb-donut-slice"
                cx="50"
                cy="50"
                r="40"
                pathLength="1000000"
                stroke={spendingCategoryColor(segment.label)}
                strokeDasharray={`${segment.end - segment.start} ${1000000 - (segment.end - segment.start)}`}
                strokeDashoffset={-segment.start}
                data-category={segment.label}
                data-amount-minor={segment.amountMinor}
                data-start={segment.start}
                data-end={segment.end}
              />
            ))}
          </svg>
        </div>

        <div className="sb-donut-legend">
          <p className="sb-donut-disclosure">
            Filtered sample statement: debit principal only; credits are
            excluded from spending.{constraintText} This is not live account
            spending.
          </p>
          {hasDebits ? (
            <table>
              <caption className="sb-sr-only">
                Exact sample spending by category
              </caption>
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Share</th>
                </tr>
              </thead>
              <tbody>
                {segments.map(segment => (
                  <tr key={segment.label}>
                    <th scope="row">
                      <span
                        className="sb-donut-swatch"
                        aria-hidden="true"
                        style={{
                          backgroundColor: spendingCategoryColor(segment.label),
                        }}
                      />
                      {segment.label}
                    </th>
                    <td>{displayNgn(segment.amountMinor)}</td>
                    <td>{displayBasisPoints(segment.basisPoints)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="sb-donut-counts">
              {summary.creditCount} credit{summary.creditCount === 1 ? "" : "s"}{" "}
              excluded from the debit total.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
