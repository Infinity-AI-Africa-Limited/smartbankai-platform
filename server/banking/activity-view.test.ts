import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  sampleViewError,
  sampleViewRows,
  type ActivityViewState,
} from "../../client/src/hooks/useActivityViewState";
import { SpendingDonut } from "../../client/src/components/banking/SpendingDonut";
import { parseActivityFilter } from "../../shared/activity-filter";
import { emptySpendingRefinement } from "../../shared/spending-refinement";
import {
  sampleActivityCsv,
  summarizeSampleSpending,
  type SampleActivity,
} from "../../shared/activity-summary";

const rows: SampleActivity[] = [
  {
    id: "a",
    name: "Shoprite",
    category: "Groceries",
    amountMinor: "1540000",
    date: "2026-12-09",
    direction: "debit",
    review: false,
  },
  {
    id: "b",
    name: "Salary",
    category: "Income",
    amountMinor: "45000000",
    date: "2026-12-08",
    direction: "credit",
    review: false,
  },
  {
    id: "c",
    name: "DSTV subscription",
    category: "Entertainment",
    amountMinor: "2450000",
    date: "2026-12-07",
    direction: "debit",
    review: false,
  },
  {
    id: "d",
    name: "MTN",
    category: "Connectivity",
    amountMinor: "500000",
    date: "2026-12-07",
    direction: "debit",
    review: false,
  },
];
function view(patch: Partial<ActivityViewState> = {}): ActivityViewState {
  return {
    source: "samples",
    draft: "",
    applied: undefined,
    clarification: "",
    refinement: emptySpendingRefinement(),
    badDateInput: { from: false, to: false },
    dateInputVersion: 0,
    keyword: "",
    sort: "original",
    ...patch,
  } as ActivityViewState;
}
function applied(text: string) {
  const result = parseActivityFilter(text, "samples");
  if (result.kind !== "filter") throw new Error(result.message);
  return { filter: result.filter, summary: result.summary };
}
describe("shared customer sample view snapshot", () => {
  it("ANDs applied NLP, inclusive date, exact category and literal keyword", () => {
    const state = view({
      applied: applied("Show debits over ₦10,000"),
      refinement: {
        from: "2026-12-07",
        to: "2026-12-07",
        category: "Entertainment",
      },
      keyword: "SUBSCRIPTION",
      sort: "amount-desc",
    });
    expect(sampleViewRows(rows, state).map(row => row.id)).toEqual(["c"]);
    const selected = sampleViewRows(rows, state);
    expect(summarizeSampleSpending(selected).totalMinor).toBe("2450000");
    expect(sampleActivityCsv(selected)).toContain("DSTV subscription");
    const html = renderToStaticMarkup(
      createElement(SpendingDonut, { rows: selected })
    );
    expect(html).toContain('data-total-minor="2450000"');
    expect(html).toContain('data-end="1000000"');
    expect(html).toContain("24,500.00");
    expect(html).not.toContain("Shoprite");
  });
  it("unapplied draft text does not change any results", () => {
    expect(
      sampleViewRows(rows, view({ draft: "send money or Show credits" }))
    ).toEqual(rows);
  });
  it("stable sort retains duplicate-date source order and exact amounts", () => {
    expect(
      sampleViewRows(rows, view({ sort: "date-asc" })).map(row => row.id)
    ).toEqual(["c", "d", "b", "a"]);
    expect(
      sampleViewRows(rows, view({ sort: "amount-desc" })).map(row => row.id)
    ).toEqual(["b", "c", "a", "d"]);
    expect(
      summarizeSampleSpending(
        sampleViewRows(rows, view({ sort: "amount-desc" }))
      ).totalMinor
    ).toBe("4490000");
  });
  it.each(["from", "to"] as const)(
    "native partial %s date blocks the whole snapshot",
    field => {
      const state = view({
        badDateInput: { from: field === "from", to: field === "to" },
      });
      expect(sampleViewError(rows, state)).toContain("incomplete date");
      expect(sampleViewRows(rows, state)).toEqual([]);
    }
  );
  it.each([
    { from: "2026-12-09", to: "2026-12-07", category: "" },
    { from: "2026-02-30", to: "", category: "" },
    { from: "", to: "", category: "groceries" },
  ])("invalid date/category refinement blocks results: %j", refinement => {
    expect(sampleViewError(rows, view({ refinement }))).toBeTruthy();
    expect(sampleViewRows(rows, view({ refinement }))).toEqual([]);
  });
  it("clarification blocks a previous snapshot", () => {
    expect(
      sampleViewRows(rows, view({ clarification: "Clarify your search" }))
    ).toEqual([]);
  });
  it("oversized keyword blocks rather than silently truncating", () => {
    expect(sampleViewError(rows, view({ keyword: "a".repeat(101) }))).toContain(
      "100"
    );
    expect(sampleViewRows(rows, view({ keyword: "a".repeat(101) }))).toEqual(
      []
    );
  });
  it("credit-only view contains no debit geometry and explicitly excludes credits", () => {
    const selected = sampleViewRows(rows, view({ keyword: "Income" }));
    const html = renderToStaticMarkup(
      createElement(SpendingDonut, { rows: selected })
    );
    expect(html).toContain('data-total-minor="0"');
    expect(html).toContain("No sample spending in these results.");
    expect(html).not.toContain("data-category=");
    expect(html).toContain("1 credit");
  });
  it("zero-value debits show an empty ring rather than invented spending", () => {
    const html = renderToStaticMarkup(
      createElement(SpendingDonut, { rows: [{ ...rows[0], amountMinor: "0" }] })
    );
    expect(html).toContain("No sample spending in these results.");
    expect(html).not.toContain("data-category=");
  });
  it("no match is different from the unavailable state", () => {
    expect(sampleViewError(rows, view({ keyword: "missing" }))).toBeNull();
    expect(sampleViewRows(rows, view({ keyword: "missing" }))).toEqual([]);
  });
  it("does not mutate frozen source samples", () => {
    const frozen = Object.freeze(rows.map(row => Object.freeze({ ...row })));
    const before = JSON.stringify(frozen);
    sampleViewRows(frozen, view({ keyword: "t", sort: "amount-desc" }));
    expect(JSON.stringify(frozen)).toBe(before);
  });
});
