import { useState } from "react";
import {
  matchesSampleActivity,
  type ActivityFilter,
  type ActivitySource,
} from "@shared/activity-filter";
import {
  emptySpendingRefinement,
  matchesSpendingRefinement,
  validateSpendingRefinement,
  type SpendingRefinement,
} from "@shared/spending-refinement";
import {
  matchesSampleKeyword,
  sortSampleActivity,
  type ActivitySort,
} from "@shared/activity-navigation";
import type { SampleActivity } from "@shared/activity-summary";

/** Session-only read-only view state. No banking data is written to browser storage. */
export function useActivityViewState() {
  const [source, setSource] = useState<ActivitySource>("samples");
  const [draft, setDraft] = useState("");
  const [applied, setApplied] = useState<{
    filter: ActivityFilter;
    summary: string[];
  }>();
  const [clarification, setClarification] = useState("");
  const [refinement, setRefinement] = useState<SpendingRefinement>(
    emptySpendingRefinement
  );
  const [badDateInput, setBadDateInput] = useState({ from: false, to: false });
  const [dateInputVersion, setDateInputVersion] = useState(0);
  const [keyword, setKeyword] = useState("");
  const [sort, setSort] = useState<ActivitySort>("original");
  return {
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
  };
}
export type ActivityViewState = ReturnType<typeof useActivityViewState>;

export function sampleViewError(
  rows: readonly SampleActivity[],
  view: ActivityViewState
): string | null {
  if (view.badDateInput.from || view.badDateInput.to)
    return "Complete each date in full, or clear it. An incomplete date is not an open bound.";
  if (view.keyword.length > 100)
    return "Use a keyword of 100 characters or fewer.";
  return validateSpendingRefinement(
    view.refinement,
    Array.from(new Set(rows.map(row => row.category)))
  );
}
export function sampleViewRows(
  rows: readonly SampleActivity[],
  view: ActivityViewState
): SampleActivity[] {
  if (sampleViewError(rows, view) || view.clarification) return [];
  return sortSampleActivity(
    rows.filter(
      row =>
        (!view.applied || matchesSampleActivity(row, view.applied.filter)) &&
        matchesSpendingRefinement(row, view.refinement) &&
        matchesSampleKeyword(row, view.keyword)
    ),
    view.sort
  );
}
