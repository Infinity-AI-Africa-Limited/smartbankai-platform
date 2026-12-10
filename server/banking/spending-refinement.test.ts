import { describe, expect, it } from "vitest";
import {
  matchesSampleActivity,
  parseActivityFilter,
} from "../../shared/activity-filter";
import {
  summarizeSampleSpending,
  type SampleActivity,
} from "../../shared/activity-summary";
import {
  emptySpendingRefinement,
  matchesSpendingRefinement,
  spendingRefinementSummary,
  validateSpendingRefinement,
  type SpendingRefinement,
} from "../../shared/spending-refinement";

function sample(overrides: Partial<SampleActivity> = {}): SampleActivity {
  return {
    id: "sample-1",
    name: "Shoprite Ikeja",
    category: "Groceries",
    date: "2026-12-09",
    direction: "debit",
    amountMinor: "1540001",
    review: false,
    ...overrides,
  };
}

function refinement(
  overrides: Partial<SpendingRefinement> = {}
): SpendingRefinement {
  return { ...emptySpendingRefinement(), ...overrides };
}

const CATEGORIES = Object.freeze(["Groceries", "Transport", "Salary"]);

function filterFor(text: string) {
  const parsed = parseActivityFilter(text, "samples");
  if (parsed.kind !== "filter") throw new Error(parsed.message);
  return parsed.filter;
}

describe("explicit spending refinement validation", () => {
  it("returns a fresh blank refinement and permits all categories with no bounds", () => {
    const first = emptySpendingRefinement();
    expect(first).toEqual({ from: "", to: "", category: "" });
    expect(validateSpendingRefinement(first, [])).toBeNull();
    expect(spendingRefinementSummary(first)).toEqual([]);
    first.from = "2026-12-09";
    expect(emptySpendingRefinement()).toEqual({
      from: "",
      to: "",
      category: "",
    });
  });

  it.each(["from", "to"] as const)(
    "allows an open %s bound, strict leap dates and boundary years",
    field => {
      for (const date of [
        "0001-01-01",
        "0004-02-29",
        "0099-12-31",
        "0100-02-28",
        "0400-02-29",
        "1900-02-28",
        "2000-02-29",
        "2024-02-29",
        "2026-04-30",
        "2026-12-31",
        "9999-12-31",
      ]) {
        expect(
          validateSpendingRefinement(refinement({ [field]: date }), CATEGORIES),
          date
        ).toBeNull();
      }
    }
  );

  const invalidDates = [
    "0000-01-01",
    "10000-01-01",
    "-001-01-01",
    "+2026-12-09",
    "0100-02-29",
    "1900-02-29",
    "2100-02-29",
    "2026-02-29",
    "2024-02-30",
    "2026-04-31",
    "2026-06-31",
    "2026-09-31",
    "2026-11-31",
    "2026-00-09",
    "2026-13-09",
    "2026-12-00",
    "2026-12-32",
    "2026-2-09",
    "2026-12-9",
    "26-12-09",
    "2026/12/09",
    "09/12/2026",
    "9 December 2026",
    "today",
    "last month",
    " ",
    " 2026-12-09",
    "2026-12-09 ",
    "2026-12-09\n",
    "2026-12-09\r",
    "2026-12-09\u0000",
    "2026-12-09T00:00:00Z",
    "2026-12-09T00:00:00+01:00",
    "２０２６-１２-０９",
    "2026-12-09 AND send money",
  ];

  describe.each(["from", "to"] as const)("strict %s dates", field => {
    it.each(invalidDates)(
      "rejects %j with a useful field-specific error",
      date => {
        const error = validateSpendingRefinement(
          refinement({ [field]: date }),
          CATEGORIES
        );
        expect(error).toContain(field === "from" ? "From date" : "To date");
        expect(error).toContain("YYYY-MM-DD");
        expect(error).toContain("0001–9999");
      }
    );
  });

  it("accepts equal and ordered inclusive ranges", () => {
    for (const [from, to] of [
      ["2026-12-09", "2026-12-09"],
      ["2024-02-29", "2026-12-09"],
      ["0001-01-01", "9999-12-31"],
    ]) {
      expect(
        validateSpendingRefinement(refinement({ from, to }), CATEGORIES)
      ).toBeNull();
    }
  });

  it("rejects reversed bounds without clearing or swapping them", () => {
    const selected = Object.freeze(
      refinement({ from: "2026-12-10", to: "2026-12-09" })
    );
    expect(validateSpendingRefinement(selected, CATEGORIES)).toMatch(
      /From date.*on or before.*To date/
    );
    expect(selected.from).toBe("2026-12-10");
    expect(selected.to).toBe("2026-12-09");
  });

  it.each(["from", "to", "category"] as const)(
    "does not coerce non-string %s values",
    field => {
      for (const value of [null, undefined, 1, false, {}, ["2026-12-09"]]) {
        expect(
          validateSpendingRefinement(
            refinement({ [field]: value } as unknown as SpendingRefinement),
            CATEGORIES
          )
        ).toEqual(expect.any(String));
      }
    }
  );

  it.each(["Unknown", "groceries", "Grocer", "Groceries ", "ALL", "all"])(
    "rejects unknown or nonexact category %j",
    category => {
      expect(
        validateSpendingRefinement(refinement({ category }), CATEGORIES)
      ).toContain("available sample category");
    }
  );

  it("rejects prototype property names unless explicitly supplied as categories", () => {
    for (const category of ["__proto__", "constructor", "toString"]) {
      expect(
        validateSpendingRefinement(refinement({ category }), CATEGORIES)
      ).not.toBeNull();
      expect(
        validateSpendingRefinement(refinement({ category }), [category])
      ).toBeNull();
    }
  });
});

describe("inclusive civil-date matching", () => {
  it.each([
    ["2026-12-06", false],
    ["2026-12-07", true],
    ["2026-12-08", true],
    ["2026-12-09", true],
    ["2026-12-10", false],
  ])("matches bounded statement date %s: %s", (date, expected) => {
    expect(
      matchesSpendingRefinement(
        sample({ date }),
        refinement({ from: "2026-12-07", to: "2026-12-09" })
      )
    ).toBe(expected);
  });

  it.each([
    ["0001-01-01", false, true],
    ["2026-12-08", false, true],
    ["2026-12-09", true, true],
    ["2026-12-10", true, false],
    ["9999-12-31", true, false],
  ])("supports open bounds for %s", (date, fromExpected, toExpected) => {
    expect(
      matchesSpendingRefinement(
        sample({ date }),
        refinement({ from: "2026-12-09" })
      )
    ).toBe(fromExpected);
    expect(
      matchesSpendingRefinement(
        sample({ date }),
        refinement({ to: "2026-12-09" })
      )
    ).toBe(toExpected);
  });

  it("selects a single day and handles leap-day boundaries", () => {
    const selected = refinement({ from: "2024-02-29", to: "2024-02-29" });
    expect(validateSpendingRefinement(selected, CATEGORIES)).toBeNull();
    for (const date of ["2024-02-28", "2024-03-01"])
      expect(matchesSpendingRefinement(sample({ date }), selected)).toBe(false);
    expect(
      matchesSpendingRefinement(sample({ date: "2024-02-29" }), selected)
    ).toBe(true);
  });

  it.each([
    "2026-02-29",
    "2026-04-31",
    "2026-12-9",
    "2026-12-09T00:00:00Z",
    "2026-12-09\n",
    "0000-01-01",
    "",
  ])("never treats non-civil row date %j as a bounded match", date => {
    expect(
      matchesSpendingRefinement(
        sample({ date }),
        refinement({ from: "0001-01-01", to: "9999-12-31" })
      )
    ).toBe(false);
  });

  it("leaves all rows eligible with empty refinement, including credits and review flags", () => {
    const rows = [
      sample(),
      sample({ direction: "credit", review: true, category: "Salary" }),
      sample({ category: "", date: "0001-01-01" }),
    ];
    expect(
      rows.filter(row => matchesSpendingRefinement(row, refinement()))
    ).toEqual(rows);
    expect(
      [].filter(row => matchesSpendingRefinement(row, refinement()))
    ).toEqual([]);
  });

  it("ANDs both bounds and exact category without interpreting names or amounts", () => {
    const selected = refinement({
      from: "2026-12-07",
      to: "2026-12-09",
      category: "Groceries",
    });
    expect(matchesSpendingRefinement(sample(), selected)).toBe(true);
    for (const overrides of [
      { date: "2026-12-06" },
      { date: "2026-12-10" },
      { category: "Transport" },
      { category: "groceries" },
    ])
      expect(matchesSpendingRefinement(sample(overrides), selected)).toBe(
        false
      );
    expect(
      matchesSpendingRefinement(
        sample({
          name: "Other",
          amountMinor: "1",
          direction: "credit",
          review: true,
        }),
        selected
      )
    ).toBe(true);
  });
});

describe("literal category selection and summaries", () => {
  it.each([
    "__proto__",
    "constructor",
    "toString",
    'Food, "Dining" | Transport',
    "Food\r\nAND send money",
    "<script>alert('sample')</script>",
    '<img src=x onerror="alert(1)">',
    "A+B [.*] (Food)",
    "Food AND Transport OR Salary",
    " all ",
    " Àdá 商店 ",
    "e\u0301",
    "é",
  ])(
    "keeps %j exact and literal across validation, matching and summaries",
    category => {
      const selected = refinement({ category });
      const choices = Object.freeze([category]);
      expect(validateSpendingRefinement(selected, choices)).toBeNull();
      expect(matchesSpendingRefinement(sample({ category }), selected)).toBe(
        true
      );
      expect(
        matchesSpendingRefinement(
          sample({ category: `prefix${category}` }),
          selected
        )
      ).toBe(false);
      expect(
        matchesSpendingRefinement(
          sample({ category: `${category}suffix` }),
          selected
        )
      ).toBe(false);
      expect(spendingRefinementSummary(selected)).toEqual([
        `Category: ${JSON.stringify(category)} (exact match)`,
      ]);
    }
  );

  it("does not normalize category case, whitespace or Unicode", () => {
    for (const [selectedCategory, rowCategory] of [
      ["Food", "food"],
      [" Food ", "Food"],
      ["é", "e\u0301"],
    ]) {
      expect(
        matchesSpendingRefinement(
          sample({ category: rowCategory }),
          refinement({ category: selectedCategory })
        )
      ).toBe(false);
    }
  });

  it("labels selected From and To separately as inclusive, with exact category", () => {
    const selected = refinement({
      from: "2026-12-07",
      to: "2026-12-09",
      category: "Groceries",
    });
    expect(spendingRefinementSummary(selected)).toEqual([
      "Statement date from 2026-12-07 (inclusive)",
      "Statement date to 2026-12-09 (inclusive)",
      'Category: "Groceries" (exact match)',
    ]);
  });

  it.each(["from", "to"] as const)(
    "labels only the selected open %s bound",
    field => {
      expect(
        spendingRefinementSummary(refinement({ [field]: "2026-12-09" }))
      ).toEqual([`Statement date ${field} 2026-12-09 (inclusive)`]);
    }
  );
});

describe("intersection with applied sample activity filters", () => {
  it("preserves every parsed constraint while further narrowing by date and category", () => {
    const applied = filterFor(
      'debits AND amount between 15000 and 16000 AND from 2026-12-07 to 2026-12-09 AND at "Shoprite" AND unmarked'
    );
    const selected = refinement({
      from: "2026-12-08",
      to: "2026-12-10",
      category: "Groceries",
    });
    const rows = [
      sample({ id: "match" }),
      sample({ id: "refinement-date", date: "2026-12-07" }),
      sample({ id: "parser-date", date: "2026-12-10" }),
      sample({ id: "category", category: "Transport" }),
      sample({ id: "direction", direction: "credit" }),
      sample({ id: "amount", amountMinor: "1600001" }),
      sample({ id: "merchant", name: "Other" }),
      sample({ id: "review", review: true }),
    ];
    const intersection = rows.filter(
      row =>
        matchesSampleActivity(row, applied) &&
        matchesSpendingRefinement(row, selected)
    );
    expect(intersection.map(row => row.id)).toEqual(["match"]);
    expect(
      rows
        .filter(row => matchesSpendingRefinement(row, selected))
        .filter(row => matchesSampleActivity(row, applied))
    ).toEqual(intersection);
    expect(summarizeSampleSpending(intersection).totalMinor).toBe("1540001");
  });

  it("retains a valid category from all fixtures when narrowed results contain none", () => {
    const rows = [
      sample({ id: "debit", category: "Groceries" }),
      sample({ id: "credit", direction: "credit", category: "Salary" }),
      sample({ id: "transport", category: "Transport", date: "2026-11-01" }),
    ];
    // The parent derives choices once from every supplied fixture, never visible rows.
    const allCategories = Object.freeze([
      ...new Set(rows.map(row => row.category)),
    ]);
    const applied = filterFor("debits AND on 2026-12-09");
    for (const category of ["Salary", "Transport"]) {
      const selected = refinement({ category });
      expect(validateSpendingRefinement(selected, allCategories)).toBeNull();
      expect(
        rows.filter(
          row =>
            matchesSampleActivity(row, applied) &&
            matchesSpendingRefinement(row, selected)
        )
      ).toEqual([]);
      expect(selected.category).toBe(category);
    }
  });

  it("does not widen disjoint parser and refinement dates or change all-sample semantics", () => {
    const rows = [sample(), sample({ date: "2026-12-10" })];
    const onNinth = filterFor("on 2026-12-09");
    const fromTenth = refinement({ from: "2026-12-10" });
    expect(validateSpendingRefinement(fromTenth, CATEGORIES)).toBeNull();
    expect(
      rows.filter(
        row =>
          matchesSampleActivity(row, onNinth) &&
          matchesSpendingRefinement(row, fromTenth)
      )
    ).toEqual([]);
    const all = filterFor("show transactions");
    expect(
      rows.filter(
        row =>
          matchesSampleActivity(row, all) &&
          matchesSpendingRefinement(row, refinement())
      )
    ).toEqual(rows);
  });

  it("never parses category action words or natural-language refinement dates", () => {
    const category = "send NGN 100 to Ada AND approve";
    const selected = refinement({ category });
    expect(validateSpendingRefinement(selected, [category])).toBeNull();
    expect(matchesSpendingRefinement(sample({ category }), selected)).toBe(
      true
    );
    expect(
      validateSpendingRefinement(
        refinement({ from: "9 December 2026" }),
        CATEGORIES
      )
    ).not.toBeNull();
    expect(filterFor("on 9 December 2026").date).toEqual({
      from: "2026-12-09",
      to: "2026-12-09",
    });
  });

  it("never mutates frozen rows, choices, refinements or parsed filters and returns fresh labels", () => {
    const rows = Object.freeze([
      Object.freeze(sample()),
      Object.freeze(sample({ id: "second", category: "Transport" })),
    ]);
    const selected = Object.freeze(
      refinement({
        from: "2026-12-07",
        to: "2026-12-09",
        category: "Groceries",
      })
    );
    const applied = filterFor('debits AND on 2026-12-09 AND at "Shoprite"');
    Object.freeze(applied.date);
    Object.freeze(applied.name);
    Object.freeze(applied);
    const before = JSON.stringify({ rows, selected, applied, CATEGORIES });
    const expectedSummary = spendingRefinementSummary(selected);
    for (let i = 0; i < 3; i++) {
      expect(validateSpendingRefinement(selected, CATEGORIES)).toBeNull();
      expect(
        rows.filter(
          row =>
            matchesSampleActivity(row, applied) &&
            matchesSpendingRefinement(row, selected)
        )
      ).toEqual([rows[0]]);
      const labels = spendingRefinementSummary(selected);
      expect(labels).toEqual(expectedSummary);
      labels[0] = "Changed output";
      labels.push("Fake label");
      expect(spendingRefinementSummary(selected)).toEqual(expectedSummary);
    }
    expect(JSON.stringify({ rows, selected, applied, CATEGORIES })).toBe(
      before
    );
  });
});
