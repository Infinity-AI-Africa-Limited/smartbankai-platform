import { describe, expect, it } from "vitest";
import type { SampleActivity } from "../../shared/activity-summary";
import { summarizeSampleSpending } from "../../shared/activity-summary";
import {
  buildSpendingDonutGeometry,
  displayBasisPoints,
  DONUT_PATH_LENGTH,
  spendingCategoryColor,
} from "../../shared/spending-donut";

function row(overrides: Partial<SampleActivity> = {}): SampleActivity {
  return {
    id: "id",
    name: "Sample",
    category: "Food",
    date: "2026-12-10",
    direction: "debit",
    amountMinor: "100",
    review: false,
    ...overrides,
  };
}

describe("spending donut geometry", () => {
  it("reuses exact debit-only summary totals and excludes credits", () => {
    const rows = [
      row({ amountMinor: "99999999999999999999999999999999999999", category: "Bills" }),
      row({ amountMinor: "1", category: "Food" }),
      row({ direction: "credit", amountMinor: "90000000000000000000000000000000000000" }),
    ];
    const summary = summarizeSampleSpending(rows);
    expect(summary.totalMinor).toBe("100000000000000000000000000000000000000");
    expect(summary.creditCount).toBe(1);
    expect(buildSpendingDonutGeometry(summary)).toMatchObject([
      { label: "Bills", amountMinor: "99999999999999999999999999999999999999", start: 0, end: 999999 },
      { label: "Food", amountMinor: "1", start: 999999, end: DONUT_PATH_LENGTH },
    ]);
  });

  it("keeps endpoints bounded and the final endpoint at the complete ring", () => {
    const summary = summarizeSampleSpending([
      row({ category: "A", amountMinor: "1" }),
      row({ category: "B", amountMinor: "1" }),
      row({ category: "C", amountMinor: "1" }),
    ]);
    const segments = buildSpendingDonutGeometry(summary);
    expect(segments.map(segment => [segment.start, segment.end])).toEqual([
      [0, 333333],
      [333333, 666666],
      [666666, DONUT_PATH_LENGTH],
    ]);
    expect(segments.every(segment => segment.start >= 0 && segment.end <= DONUT_PATH_LENGTH)).toBe(true);
  });

  it("does not render zero categories and renders one category as a whole ring", () => {
    const summary = summarizeSampleSpending([
      row({ category: "Zero", amountMinor: "0" }),
      row({ category: "Only", amountMinor: "42" }),
    ]);
    expect(buildSpendingDonutGeometry(summary)).toEqual([
      { label: "Only", amountMinor: "42", count: 1, basisPoints: 10000, start: 0, end: DONUT_PATH_LENGTH },
    ]);
  });

  it("returns no geometry for an empty or credits-only result", () => {
    expect(buildSpendingDonutGeometry(summarizeSampleSpending([]))).toEqual([]);
    expect(buildSpendingDonutGeometry(summarizeSampleSpending([row({ direction: "credit" })]))).toEqual([]);
  });

  it("keeps source rows unchanged and colors stable within a bounded palette", () => {
    const rows = [row({ amountMinor: "5" }), row({ category: "Rent", amountMinor: "7" })];
    const before = JSON.parse(JSON.stringify(rows));
    buildSpendingDonutGeometry(summarizeSampleSpending(rows));
    expect(rows).toEqual(before);
    expect(spendingCategoryColor("Food")).toBe(spendingCategoryColor("Food"));
    expect(spendingCategoryColor("Food")).not.toBe("Food");
    expect(spendingCategoryColor("Food")).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("formats displayed shares from integer basis points", () => {
    expect(displayBasisPoints(0)).toBe("0.00%");
    expect(displayBasisPoints(1)).toBe("0.01%");
    expect(displayBasisPoints(9999)).toBe("99.99%");
    expect(displayBasisPoints(10000)).toBe("100.00%");
  });
});
