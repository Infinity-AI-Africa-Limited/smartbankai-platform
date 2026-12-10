import React, { useState } from "react";
import { Link } from "wouter";
import { formatMoney } from "@shared/banking";
import type { SampleActivity } from "@shared/activity-summary";
import { supportHref } from "./CustomerSupport";

/** Recognition is a session-only acknowledgement, never a fraud disposition or banking command. */
export function CustomerTransactionDetails({
  row,
  prefix,
}: {
  row: SampleActivity;
  prefix: string;
}) {
  const [recognised, setRecognised] = useState(false);
  return (
    <details className="sb-services sb-entry-details">
      <summary>Details & help for {row.name}</summary>
      <div className="sb-service-review">
        <h3>{row.name} · illustrative entry</h3>
        <dl className="sb-evidence-list">
          <div>
            <dt>Reference</dt>
            <dd>{row.id}</dd>
          </div>
          <div>
            <dt>Amount</dt>
            <dd>
              {row.direction} · {formatMoney(row.amountMinor)}
            </dd>
          </div>
          <div>
            <dt>Date / category</dt>
            <dd>
              {row.date} · {row.category}
            </dd>
          </div>
          <div>
            <dt>Review marker</dt>
            <dd>
              {row.review
                ? "Sample flag only, not a fraud finding"
                : "No sample review flag; this does not establish safety"}
            </dd>
          </div>
          <div>
            <dt>Scope</dt>
            <dd>
              Unassigned six-entry illustrative set, 5–9 December 2026. Not
              linked to an account or simulator execution.
            </dd>
          </div>
        </dl>
        <div className="sb-actions">
          <button
            type="button"
            className="sb-button secondary"
            onClick={() => setRecognised(true)}
          >
            I recognise this
          </button>
          <Link
            className="sb-button secondary"
            href={supportHref(prefix, {
              sampleEntryId: row.id,
              recognition: "unrecognised",
            })}
          >
            I do not recognise this
          </Link>
          <Link href={supportHref(prefix, { sampleEntryId: row.id })}>
            Get help with this entry
          </Link>
        </div>
        {recognised && (
          <p role="status">
            Recognition noted on this screen only. No bank flag is cleared, no
            investigation is closed and no transaction is changed.
          </p>
        )}
        <p>
          Help opens an editable support draft. You must review and explicitly
          confirm any internal record; nothing is sent to a bank.
        </p>
      </div>
    </details>
  );
}
