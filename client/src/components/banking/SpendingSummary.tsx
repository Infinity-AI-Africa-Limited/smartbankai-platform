import {
  displayNgn,
  summarizeSampleSpending,
  type SampleActivity,
} from "@shared/activity-summary";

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
                  <span>{group.label}</span>
                  <span className="sb-spending-track" aria-hidden="true">
                    <span style={{ width: `${group.basisPoints / 100}%` }} />
                  </span>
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
