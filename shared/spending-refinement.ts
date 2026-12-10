import type { SampleActivity } from "./activity-summary";

/** Explicit UI refinements; blank fields leave that constraint open. */
export type SpendingRefinement = {
  from: string;
  to: string;
  category: string;
};

export function emptySpendingRefinement(): SpendingRefinement {
  return { from: "", to: "", category: "" };
}

/** Strict Gregorian civil dates, without timezone conversion or Date rollover. */
function isCivilDate(value: string): boolean {
  if (typeof value !== "string" || value.length !== 10) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1)
    return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

/** Categories must come from all supplied samples, not the narrowed results. */
export function validateSpendingRefinement(
  refinement: SpendingRefinement,
  availableCategories: readonly string[]
): string | null {
  if (refinement.from !== "" && !isCivilDate(refinement.from))
    return "Choose a valid From date in YYYY-MM-DD format (years 0001–9999), or leave it blank.";
  if (refinement.to !== "" && !isCivilDate(refinement.to))
    return "Choose a valid To date in YYYY-MM-DD format (years 0001–9999), or leave it blank.";
  if (refinement.from && refinement.to && refinement.from > refinement.to)
    return "The From date must be on or before the To date. Both dates are inclusive.";
  if (
    refinement.category !== "" &&
    !availableCategories.includes(refinement.category)
  )
    return "Choose an available sample category, or choose all categories.";
  return null;
}

/** Callers validate first; combine with the applied activity filter using AND. */
export function matchesSpendingRefinement(
  row: SampleActivity,
  refinement: SpendingRefinement
): boolean {
  return (
    ((!refinement.from && !refinement.to) ||
      (isCivilDate(row.date) &&
        (!refinement.from || row.date >= refinement.from) &&
        (!refinement.to || row.date <= refinement.to))) &&
    (!refinement.category || row.category === refinement.category)
  );
}

/** Plain-text labels only; categories remain literal data, never instructions. */
export function spendingRefinementSummary(
  refinement: SpendingRefinement
): string[] {
  const summary: string[] = [];
  if (refinement.from)
    summary.push(`Statement date from ${refinement.from} (inclusive)`);
  if (refinement.to)
    summary.push(`Statement date to ${refinement.to} (inclusive)`);
  if (refinement.category)
    summary.push(
      `Category: ${JSON.stringify(refinement.category)} (exact match)`
    );
  return summary;
}
