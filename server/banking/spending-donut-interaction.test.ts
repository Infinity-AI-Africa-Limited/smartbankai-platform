import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  SpendingDonut,
  spendingDonutSegmentAtPoint,
  spendingDonutSnapshotKey,
} from "../../client/src/components/banking/SpendingDonut";
import {
  displayNgn,
  summarizeSampleSpending,
  type SampleActivity,
} from "../../shared/activity-summary";
import {
  buildSpendingDonutGeometry,
  DONUT_PATH_LENGTH,
  type SpendingDonutSegment,
} from "../../shared/spending-donut";

function row(overrides: Partial<SampleActivity> = {}): SampleActivity {
  return {
    id: "sample",
    name: "Sample shop",
    category: "Food",
    date: "2026-12-10",
    direction: "debit",
    amountMinor: "100",
    review: false,
    ...overrides,
  };
}

function segments(rows: readonly SampleActivity[]): SpendingDonutSegment[] {
  return buildSpendingDonutGeometry(summarizeSampleSpending(rows));
}

/** Screen point on the CSS-rotated ring, clockwise from its top. */
function point(position: number, radius = 40): [number, number] {
  const angle = (position / DONUT_PATH_LENGTH) * Math.PI * 2;
  return [50 + Math.sin(angle) * radius, 50 - Math.cos(angle) * radius];
}

function html(rows: readonly SampleActivity[], constraints: string[] = []) {
  return renderToStaticMarkup(
    createElement(SpendingDonut, { rows, constraints })
  );
}

describe("dashboard donut pointer geometry", () => {
  const quarters = segments([
    row({ category: "A" }),
    row({ category: "B" }),
    row({ category: "C" }),
    row({ category: "D" }),
  ]);

  it("starts at the top after CSS rotate(-90deg), then proceeds clockwise", () => {
    expect(spendingDonutSegmentAtPoint(quarters, 50, 10)?.label).toBe("A");
    expect(spendingDonutSegmentAtPoint(quarters, 90, 50)?.label).toBe("B");
    expect(spendingDonutSegmentAtPoint(quarters, 50, 90)?.label).toBe("C");
    expect(spendingDonutSegmentAtPoint(quarters, 10, 50)?.label).toBe("D");
  });

  it("selects the actual angle rather than whichever full circle is last in the SVG", () => {
    for (const segment of quarters) {
      for (const offset of [1, 1000, 125000, 249999]) {
        expect(
          spendingDonutSegmentAtPoint(
            quarters,
            ...point(segment.start + offset)
          )?.label
        ).toBe(segment.label);
      }
    }
  });

  it.each([0, 15, 33.999, 46.001, 60])(
    "ignores unpainted points at radius %s",
    radius => {
      expect(
        spendingDonutSegmentAtPoint(quarters, ...point(125000, radius))
      ).toBeNull();
    }
  );

  it.each([34, 40, 46])(
    "accepts the existing painted ring at radius %s",
    radius => {
      expect(
        spendingDonutSegmentAtPoint(quarters, ...point(0, radius))?.label
      ).toBe("A");
    }
  );

  it.each([
    [NaN, 10],
    [50, NaN],
    [Infinity, 10],
    [50, -Infinity],
  ])("rejects nonfinite point %j", (x, y) => {
    expect(spendingDonutSegmentAtPoint(quarters, x, y)).toBeNull();
  });

  it("handles the full single-category ring without an arc seam", () => {
    const single = segments([row({ category: "Only", amountMinor: "1" })]);
    for (const position of [0, 1, 125000, 250000, 500000, 750000, 999999]) {
      expect(
        spendingDonutSegmentAtPoint(single, ...point(position))?.label
      ).toBe("Only");
    }
  });

  it("uses exact existing geometry for unequal categories and near-zero shares", () => {
    const uneven = segments([
      row({ category: "Large", amountMinor: "99999999" }),
      row({ category: "Tiny", amountMinor: "1" }),
    ]);
    expect(uneven[1]).toMatchObject({
      start: 999999,
      end: DONUT_PATH_LENGTH,
      basisPoints: 0,
    });
    expect(spendingDonutSegmentAtPoint(uneven, ...point(999998))?.label).toBe(
      "Large"
    );
    expect(spendingDonutSegmentAtPoint(uneven, ...point(999999.5))?.label).toBe(
      "Tiny"
    );
  });

  it("skips collapsed zero-length segments instead of inventing a hit target", () => {
    const values = segments([
      row({ category: "A", amountMinor: "999999999999999999999" }),
      row({ category: "B", amountMinor: "2" }),
      row({ category: "C", amountMinor: "1" }),
    ]);
    expect(values[1].start).toBe(values[1].end);
    expect(spendingDonutSegmentAtPoint(values, ...point(999999.5))?.label).toBe(
      "C"
    );
  });

  it.each([
    { rows: [] },
    { rows: [row({ amountMinor: "0" })] },
    { rows: [row({ direction: "credit" })] },
    { rows: [row({ amountMinor: "0" }), row({ direction: "credit" })] },
  ])(
    "has no hit targets for empty, zero or credits-only snapshots: %j",
    ({ rows }) => {
      expect(spendingDonutSegmentAtPoint(segments(rows), 50, 10)).toBeNull();
    }
  );
});

describe("dashboard donut accessible SSR", () => {
  it("retains the complete exact-money table and floored two-decimal shares", () => {
    const result = html([
      row({ category: "A", amountMinor: "1" }),
      row({ category: "B", amountMinor: "1" }),
      row({ category: "C", amountMinor: "1" }),
      row({
        category: "Income",
        direction: "credit",
        amountMinor: "999999999999999",
      }),
    ]);
    expect(result).toContain('data-total-minor="3"');
    expect(result.match(/<td>₦0\.01<\/td>/g)).toHaveLength(3);
    expect(result.match(/<td>33\.33%<\/td>/g)).toHaveLength(3);
    expect(result.match(/class="sb-donut-category-button"/g)).toHaveLength(3);
    expect(result.match(/type="button"/g)).toHaveLength(3);
    expect(result.match(/aria-expanded="false"/g)).toHaveLength(3);
    expect(result).toContain('scope="row"');
    expect(result).not.toContain('data-category="Income"');
    expect(result).not.toContain('role="tooltip"');
    expect(result).not.toContain("aria-describedby=");
    expect(result).toContain("Tap or press Enter to toggle; Escape dismisses.");
  });

  it("does not coerce large principal values through floating point", () => {
    const amountMinor = "99999999999999999999999999999999999999";
    const result = html([row({ amountMinor })]);
    expect(result).toContain(displayNgn(amountMinor));
    expect(result).toContain(`<td>${displayNgn(amountMinor)}</td>`);
    expect(result).toContain("<td>100.00%</td>");
    expect(result).toContain(`data-amount-minor="${amountMinor}"`);
  });

  it("keeps the SVG decorative and nonkeyboard, and removes dashed-circle hit overlap", () => {
    const result = html([row(), row({ category: "Other" })]);
    expect(result).toMatch(
      /<svg[^>]*aria-hidden="true"[^>]*focusable="false"[^>]*pointer-events="all"/
    );
    const circles = result.match(/<circle\b[^>]*>/g) ?? [];
    expect(circles).toHaveLength(3);
    expect(
      circles.every(circle => circle.includes('pointer-events="none"'))
    ).toBe(true);
    expect(result).toContain('stroke-dasharray="500000 500000"');
    expect(result).not.toMatch(/<svg[^>]*tabindex=/);
    expect(result).not.toMatch(/<circle[^>]*tabindex=/);
    expect(result).not.toContain("autofocus");
  });

  it("uses distinct headings for multiple instances without fixed IDs", () => {
    const result = renderToStaticMarkup(
      createElement(
        "main",
        null,
        createElement(SpendingDonut, { rows: [row()] }),
        createElement(SpendingDonut, { rows: [row()] })
      )
    );
    const headings = [...result.matchAll(/<h2 id="([^"]+)">/g)].map(
      match => match[1]
    );
    const labels = [...result.matchAll(/aria-labelledby="([^"]+)"/g)].map(
      match => match[1]
    );
    expect(headings).toHaveLength(2);
    expect(new Set(headings).size).toBe(2);
    expect(labels).toEqual(headings);
    expect(result).not.toContain('id="sb-donut-heading"');
  });

  it.each([
    { rows: [] },
    { rows: [row({ direction: "credit" })] },
    { rows: [row({ amountMinor: "0" })] },
  ])(
    "offers no tooltip triggers when there is no debit principal: %j",
    ({ rows }) => {
      const result = html(rows);
      expect(result).toContain("No sample spending in these results.");
      expect(result).not.toContain("sb-donut-category-button");
      expect(result).not.toContain('role="tooltip"');
      expect(result).not.toContain("data-category=");
    }
  );

  it("retains applied constraints and safely renders category text", () => {
    const result = html(
      [row({ category: "<script>bad</script>" })],
      ["From 2026-12-01", "Keyword: <rent>"]
    );
    expect(result).toContain(
      "Applied filters: From 2026-12-01, Keyword: &lt;rent&gt;."
    );
    expect(result).toContain("&lt;script&gt;bad&lt;/script&gt;");
    expect(result).not.toContain("<script>");
    expect(result).toContain("This is not live account");
  });
});

describe("dashboard donut interaction snapshot", () => {
  const original = [row(), row({ id: "second", category: "Other" })];
  const constraints = ["Keyword: shop", "Sort: original"];

  it("is stable for equivalent rows and constraints, with no theme dependency", () => {
    const before = spendingDonutSnapshotKey(original, constraints);
    expect(
      spendingDonutSnapshotKey(
        original.map(value => ({ ...value })),
        [...constraints]
      )
    ).toBe(before);
    const withTheme = original.map(value => ({
      ...value,
      theme: "light",
      extra: "ignored",
    }));
    expect(spendingDonutSnapshotKey(withTheme, constraints)).toBe(before);
  });

  it("changes on ordered-row changes even with identical totals and category shares", () => {
    expect(summarizeSampleSpending([...original].reverse())).toEqual(
      summarizeSampleSpending(original)
    );
    expect(
      spendingDonutSnapshotKey([...original].reverse(), constraints)
    ).not.toBe(spendingDonutSnapshotKey(original, constraints));
  });

  it.each([
    { id: "replacement" },
    { name: "Changed name" },
    { category: "Changed category" },
    { date: "2026-12-09" },
    { direction: "credit" as const },
    { amountMinor: "101" },
    { review: true },
  ])("changes when visible/ordered source content changes: %j", patch => {
    expect(
      spendingDonutSnapshotKey(
        [{ ...original[0], ...patch }, original[1]],
        constraints
      )
    ).not.toBe(spendingDonutSnapshotKey(original, constraints));
  });

  it("changes for constraints-only filters, inserted rows, removed rows and empty results", () => {
    const before = spendingDonutSnapshotKey(original, constraints);
    expect(
      spendingDonutSnapshotKey(original, [...constraints, "To 2026-12-10"])
    ).not.toBe(before);
    expect(
      spendingDonutSnapshotKey(original, [...constraints].reverse())
    ).not.toBe(before);
    expect(
      spendingDonutSnapshotKey([...original, row({ id: "new" })], constraints)
    ).not.toBe(before);
    expect(
      spendingDonutSnapshotKey(original.slice(0, 1), constraints)
    ).not.toBe(before);
    expect(spendingDonutSnapshotKey([], constraints)).not.toBe(before);
  });

  it("leaves frozen input and exported snapshot bytes unchanged", () => {
    const frozen = Object.freeze(
      original.map(value => Object.freeze({ ...value }))
    );
    const frozenConstraints = Object.freeze([...constraints]);
    const before = JSON.stringify([frozen, frozenConstraints]);
    spendingDonutSnapshotKey(frozen, frozenConstraints);
    spendingDonutSegmentAtPoint(segments(frozen), 50, 10);
    renderToStaticMarkup(
      createElement(SpendingDonut, {
        rows: frozen,
        constraints: [...frozenConstraints],
      })
    );
    expect(JSON.stringify([frozen, frozenConstraints])).toBe(before);
  });
});
