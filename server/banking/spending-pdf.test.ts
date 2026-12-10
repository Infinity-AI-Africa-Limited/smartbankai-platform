import { describe, expect, it, vi } from "vitest";
import { jsPDF } from "jspdf";
import {
  buildSampleSpendingPdf,
  safePdfText,
} from "../../client/src/lib/spending-pdf";
import type { SampleActivity } from "../../shared/activity-summary";
import {
  reportFontBase64,
  reportFontCodepoints,
} from "../../shared/spending-pdf-font";

const generatedAt = new Date("2026-12-10T13:28:41.123+01:00");
function sample(overrides: Partial<SampleActivity> = {}): SampleActivity {
  return {
    id: "PRIVATE-SAMPLE-ID",
    name: "Shoprite Ikeja",
    category: "Groceries",
    date: "2026-12-09",
    direction: "debit",
    amountMinor: "1540001",
    review: false,
    ...overrides,
  };
}
function build(
  rows: readonly SampleActivity[] = [sample()],
  constraints: readonly string[] = []
) {
  return buildSampleSpendingPdf({ rows, constraints, generatedAt });
}

type TextRun = { text: string; x: number; y: number; size: number };
/**
 * Small independent reader for this renderer's uncompressed PDF subset. Reads
 * actual output text through its embedded ToUnicode CMap, not a mocked writer
 * or a second projection. No Poppler/browser/system executable needed in CI.
 */
function inspect(data: ArrayBuffer) {
  expect(data).toBeInstanceOf(ArrayBuffer);
  const raw = Buffer.from(data).toString("latin1");
  expect(raw.startsWith("%PDF-1.3\n")).toBe(true);
  expect(raw.endsWith("%%EOF")).toBe(true);
  const xrefOffset = Number(/startxref\n(\d+)\n%%EOF$/.exec(raw)![1]);
  expect(raw.slice(xrefOffset, xrefOffset + 4)).toBe("xref");
  const xref = /^xref\n0 (\d+)\n([\s\S]*?)trailer\n/.exec(
    raw.slice(xrefOffset)
  )!;
  expect(xref).not.toBeNull();
  const entries = xref[2].trimEnd().split("\n");
  expect(entries).toHaveLength(Number(xref[1]));
  const objects: string[] = [];
  for (let id = 1; id < entries.length; id++) {
    const offset = Number(entries[id].slice(0, 10));
    expect(raw.slice(offset, offset + `${id} 0 obj`.length)).toBe(
      `${id} 0 obj`
    );
    objects.push(raw.slice(offset, raw.indexOf("endobj", offset) + 6));
  }
  const streams = objects.flatMap(object => {
    const marker = "stream\n";
    const start = object.indexOf(marker);
    if (start === -1) return [];
    const length = Number(/\/Length (\d+)/.exec(object.slice(0, start))![1]);
    const content = object.slice(
      start + marker.length,
      start + marker.length + length
    );
    expect(object.slice(start + marker.length + length)).toMatch(
      /^\nendstream/
    );
    return [content];
  });
  const cmap = streams.find(stream => stream.includes("begincmap"))!;
  expect(cmap).toBeTruthy();
  const unicode = new Map<string, string>();
  for (const block of cmap.matchAll(/beginbfchar\n([\s\S]*?)endbfchar/g)) {
    for (const pair of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)) {
      unicode.set(
        pair[1].toLowerCase(),
        String.fromCharCode(parseInt(pair[2], 16))
      );
    }
  }
  const contents = streams.filter(stream => /BT\n/.test(stream));
  const pages = objects.filter(object => /\/Type \/Page\b/.test(object));
  expect(contents).toHaveLength(pages.length);
  pages.forEach(page =>
    expect(page).toContain("/MediaBox [0 0 595.28 841.89]")
  );
  const runs = contents.map(content =>
    Array.from(content.matchAll(/BT\n([\s\S]*?)\nET/g), match => {
      const block = match[1];
      const hex = /<([0-9a-f]*)> Tj/i.exec(block)![1];
      expect(hex.length % 4).toBe(0);
      const text = Array.from(hex.matchAll(/.{4}/g), glyph => {
        const char = unicode.get(glyph[0].toLowerCase());
        expect(
          char,
          `glyph ${glyph[0]} must have a Unicode mapping`
        ).toBeDefined();
        return char!;
      }).join("");
      const position = /([-\d.]+) ([-\d.]+) Td/.exec(block)!;
      return {
        text,
        x: Number(position[1]),
        y: Number(position[2]),
        size: Number(/\/F\d+ ([\d.]+) Tf/.exec(block)![1]),
      } satisfies TextRun;
    })
  );
  return {
    raw,
    objects,
    contents,
    runs,
    pages: pages.length,
    text: runs
      .flat()
      .map(run => run.text)
      .join("\n"),
  };
}

function assertPassive(report: ReturnType<typeof inspect>) {
  for (const forbidden of [
    /\/OpenAction\b/,
    /\/JavaScript\b/,
    /\/JS\b/,
    /\/URI\b/,
    /\/Filespec\b/,
    /\/EmbeddedFile\b/,
    /\/AcroForm\b/,
    /\/Annots\b/,
    /\/Launch\b/,
    /\/AA\b/,
    /\/RichMedia\b/,
    /\/Subtype \/Image\b/,
  ])
    expect(report.raw).not.toMatch(forbidden);
}

function assertInsidePage(report: ReturnType<typeof inspect>) {
  const measure = new jsPDF({ unit: "pt" });
  measure.addFileToVFS("report.ttf", reportFontBase64);
  measure.addFont("report.ttf", "Report", "normal");
  measure.setFont("Report");
  for (const page of report.runs) {
    for (const run of page) {
      measure.setFontSize(run.size);
      const width = measure.getTextWidth(run.text);
      expect(run.x).toBeGreaterThanOrEqual(44);
      expect(run.x + width).toBeLessThanOrEqual(553);
      expect(run.y).toBeGreaterThanOrEqual(17);
      expect(run.y).toBeLessThanOrEqual(820);
    }
  }
}

function columnText(report: ReturnType<typeof inspect>, xMillimetres: number) {
  return report.runs
    .flat()
    .filter(run => Math.abs(run.x - (xMillimetres * 72) / 25.4) < 0.01)
    .map(run => run.text)
    .join("");
}

describe("passive sample spending PDF", () => {
  it("returns valid A4 portrait bytes with UTC time, source, disclaimers and privacy footer", () => {
    const report = inspect(build());
    assertPassive(report);
    assertInsidePage(report);
    expect(report.text).toContain("SmartBank AI");
    expect(report.text).toContain("by Infinity AI");
    expect(report.text).toContain("Generated: 2026-12-10 12:28:41.123 UTC");
    expect(report.raw).toContain("/CreationDate (D:20261210122841+00'00')");
    expect(report.text).toContain("Source: Sample statement");
    expect(report.text).toContain(
      "Illustrative sample data only. Not live account spending"
    );
    expect(report.text).toContain("bank receipt");
    expect(report.text).toContain(
      "Privacy: sample fields only; no account identifiers or approval proofs."
    );
    expect(report.text).toContain("Exact total (NGN): ₦15,400.01");
    expect(report.text).toContain("Shoprite Ikeja");
    expect(report.text).toContain("Groceries");
    expect(report.text).toContain("debit");
    expect(report.text).toContain("No");
    expect(report.raw).not.toContain("PRIVATE-SAMPLE-ID");
  });

  it("does not read, enumerate or stringify IDs, hidden accounts or approval evidence", () => {
    const base = sample();
    const allowed = new Set([
      "date",
      "name",
      "category",
      "direction",
      "amountMinor",
      "review",
    ]);
    for (const key of [
      "id",
      "account",
      "accountNumber",
      "proof",
      "execution",
      "signingKey",
      "toJSON",
      "toString",
    ]) {
      Object.defineProperty(base, key, {
        enumerable: true,
        get() {
          throw new Error(`forbidden ${key}`);
        },
      });
    }
    const row = new Proxy(base, {
      get(target, key) {
        if (typeof key !== "string" || !allowed.has(key))
          throw new Error(`forbidden read ${String(key)}`);
        return Reflect.get(target, key);
      },
      ownKeys() {
        throw new Error("must not enumerate row");
      },
    });
    const report = inspect(build([row]));
    expect(report.text).toContain("Shoprite Ikeja");
    expect(report.text).not.toMatch(/PRIVATE-|signingKey|accountNumber/);
    assertPassive(report);
  });

  it("never invokes network, DOM, image, link, form, script or attachment helpers", () => {
    const api = jsPDF.API as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    const methods = [
      "loadFile",
      "html",
      "addImage",
      "addSvgAsImage",
      "link",
      "textWithLink",
      "addJS",
      "addField",
      "createAnnotation",
    ];
    const spies = methods
      .filter(method => typeof api[method] === "function")
      .map(method =>
        vi.spyOn(api, method).mockImplementation(() => {
          throw new Error(`forbidden ${method}`);
        })
      );
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(() => {
      throw new Error("network forbidden");
    });
    try {
      const report = inspect(
        build([
          sample({
            name: "https://example.invalid /JavaScript <script>test</script>",
          }),
        ])
      );
      assertPassive(report);
      expect(report.text).toContain("https://example.invalid");
      expect(report.text).toContain("/JavaScript");
      spies.forEach(spy => expect(spy).not.toHaveBeenCalled());
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      spies.forEach(spy => spy.mockRestore());
      fetchSpy.mockRestore();
    }
  });

  it("uses exact debit-only BigInt totals, inclusive scope, all constraints and all transaction flags", () => {
    const report = inspect(
      build(
        [
          sample({
            name: "First debit",
            date: "2026-12-09",
            category: "Food",
            amountMinor: "9007199254740993",
            review: true,
          }),
          sample({
            name: "Second debit",
            date: "2026-12-05",
            category: "Transport",
            amountMinor: "7",
          }),
          sample({
            name: "Excluded salary",
            date: "2026-12-07",
            category: "Income",
            direction: "credit",
            amountMinor: "999999999999999999999",
          }),
        ],
        [
          "From 2026-12-05 through 2026-12-09 inclusive",
          "Category: Food or Transport",
          "All directions",
        ]
      )
    );
    expect(report.text).toContain("Exact total (NGN): ₦90,071,992,547,410.00");
    expect(report.text).toContain(
      "Sample debits: 2 | Credits excluded: 1 | Matching records: 3"
    );
    expect(report.text).toContain(
      "Matching sample dates (inclusive): 2026-12-05 to 2026-12-09."
    );
    expect(report.text).toContain(
      "From 2026-12-05 through 2026-12-09 inclusive"
    );
    expect(report.text).toContain("Category: Food or Transport");
    expect(report.text).toContain("All directions");
    expect(report.text).toContain("Categories in matching rows: 3.");
    expect(report.text).toContain("₦90,071,992,547,409.93");
    expect(columnText(report, 138)).toContain("₦9,999,999,999,999,999,999.99");
    expect(report.text).toContain("First debit");
    expect(report.text).toContain("Second debit");
    expect(report.text).toContain("Excluded salary");
    expect(report.text).toMatch(/Yes/);
    expect(report.text.indexOf("First debit")).toBeLessThan(
      report.text.indexOf("Second debit")
    );
    expect(report.text.indexOf("Second debit")).toBeLessThan(
      report.text.indexOf("Excluded salary")
    );
  });

  it("uses the exact same floored basis points for bar lengths, displayed shares and category counts", () => {
    const report = inspect(
      build(
        ["C", "A", "B"].map(category => sample({ category, amountMinor: "1" }))
      )
    );
    expect(report.text).toContain("Exact total (NGN): ₦0.03");
    expect(report.text.match(/33\.33%/g)).toHaveLength(3);
    const bars = report.contents.flatMap(content =>
      Array.from(
        content.matchAll(
          /0\.149 0\.5216 0\.4275 rg\n[-\d.]+ [-\d.]+ ([-\d.]+) -7\.0866 re\nf/g
        ),
        match => Number(match[1])
      )
    );
    expect(bars).toHaveLength(3);
    // Track width is 176 mm; fills use exactly 3333 / 10000, not 1/3.
    bars.forEach(width =>
      expect(width).toBeCloseTo((((176 * 72) / 25.4) * 3333) / 10000, 3)
    );
    expect(report.text).toContain("shares may total less than 100%");
    expect(report.text.indexOf("1. A")).toBeLessThan(
      report.text.indexOf("2. B")
    );
    expect(report.text.indexOf("2. B")).toBeLessThan(
      report.text.indexOf("3. C")
    );
  });

  it.each([
    [[], "No sample debit spending in these results.", 0, 0],
    [
      [sample({ direction: "credit" })],
      "No sample debit spending in these results.",
      0,
      1,
    ],
    [
      [sample({ amountMinor: "0" })],
      "all matching debit principals are zero",
      1,
      0,
    ],
  ] as const)(
    "handles zero results, credits-only and zero-value debit results explicitly",
    (rows, message, debits, credits) => {
      const report = inspect(build(rows));
      expect(report.text).toContain("Exact total (NGN): ₦0.00");
      expect(report.text).toContain(message);
      expect(report.text).toContain(
        `Sample debits: ${debits} | Credits excluded: ${credits}`
      );
      assertPassive(report);
      if (!rows.length)
        expect(report.text).toContain("No matching sample transactions.");
      else expect(report.text).toContain("Shoprite Ikeja");
    }
  );

  it("preserves bundled Naira, Latin-extended and Yoruba text after NFC normalisation", () => {
    const name = "Àdá Ọlá Ẹ̀kọ́ Ṣọlá e\u0301";
    const report = inspect(
      build([sample({ name, category: "Ọjà Ìbàdàn" })], ["Àwọn rírà"])
    );
    expect(report.text).toContain(name.normalize("NFC"));
    expect(report.text).toContain("Ọjà Ìbàdàn");
    expect(report.text).toContain("Àwọn rírà");
    expect(report.text).toContain("₦15,400.01");
    expect(report.text).not.toContain("Text compatibility note");
    expect(reportFontCodepoints).toContain(0x20a6);
    expect(safePdfText("e\u0301")).toBe("é");
  });

  it("strips controls/bidi spoofing, visibly escapes unsupported characters and adds an honest note", () => {
    const text =
      "A\u0000\u0001\t\r\n\u007f\u0085\u202e\u202a\u2066\u2069\u200b\ufeffB 商🛒\ud800\ufe0f";
    expect(safePdfText(text)).toBe("AB [U+5546][U+1F6D2][U+D800][U+FE0F]");
    const report = inspect(
      build([sample({ name: text, category: "店" })], ["Filter 🛒"])
    );
    expect(columnText(report, 42)).toContain(
      "AB[U+5546][U+1F6D2][U+D800][U+FE0F]"
    );
    expect(report.text).toContain("[U+5E97]");
    expect(report.text).toContain("Filter [U+1F6D2]");
    expect(report.text).toContain("Text compatibility note");
    expect(report.text).toContain(
      "Unsupported glyphs are shown as literal [U+XXXX]"
    );
    expect(report.text).not.toMatch(
      /[\x00-\x09\x0b-\x1f\x7f-\x9f\u202e\u2066\u2069]/
    );
    assertInsidePage(report);
  });

  it("never mutates frozen rows, constraints or generation date", () => {
    const rows = Object.freeze([
      Object.freeze(sample({ name: "Z first", category: "Z" })),
      Object.freeze(sample({ name: "A second", category: "A" })),
    ]);
    const constraints = Object.freeze(["Z first", "A second"]);
    const date = Object.freeze(new Date(generatedAt));
    const time = date.getTime();
    for (let iteration = 0; iteration < 2; iteration++) {
      const report = inspect(
        buildSampleSpendingPdf({ rows, constraints, generatedAt: date })
      );
      expect(report.text.indexOf("1. Z first")).toBeLessThan(
        report.text.indexOf("2. A second")
      );
    }
    expect(rows[0].name).toBe("Z first");
    expect(rows[1].name).toBe("A second");
    expect(constraints).toEqual(["Z first", "A second"]);
    expect(date.getTime()).toBe(time);
  });

  it("wraps long constraints, categories, names and aggregate amounts across pages without dropping records", () => {
    const rows = [
      sample({
        name: `START${"W".repeat(2026)}END`,
        category: "Long category ".repeat(120),
        amountMinor: "9".repeat(100),
      }),
      sample({
        name: "LAST-RECORD-SENTINEL",
        amountMinor: "9".repeat(100),
        review: true,
      }),
    ];
    const constraints = Array.from(
      { length: 8 },
      (_, index) =>
        `Constraint ${index} ${"Long unbroken text ".repeat(90)} end-${index}`
    );
    const report = inspect(build(rows, constraints));
    expect(report.pages).toBeGreaterThan(5);
    const compact = report.text.replace(/\s/g, "");
    const names = columnText(report, 42).replace(/Name \/ record/g, "");
    expect(names).toContain(`START${"W".repeat(2026)}END`);
    const category = columnText(report, 89)
      .replace(/Category/g, "")
      .replace(/\s/g, "");
    expect(category).toContain("Longcategory".repeat(120));
    constraints.forEach((constraint, index) =>
      expect(compact).toContain(`end-${index}`)
    );
    expect(report.text).toContain("LAST-RECORD-SENTINEL");
    const total = BigInt("9".repeat(100)) * BigInt(2);
    const exact = `₦${(total / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${total % BigInt(100)}`;
    expect(compact).toContain(exact);
    const detailPages = report.runs.filter(page =>
      page.some(run =>
        run.text.startsWith("Matching sample transaction details")
      )
    );
    expect(detailPages.length).toBeGreaterThan(1);
    detailPages.forEach(page => {
      for (const header of [
        "Date",
        "Name / record",
        "Category",
        "Direction",
        "Principal (NGN)",
        "Review?",
      ]) {
        expect(page.some(run => run.text === header)).toBe(true);
      }
    });
    report.runs.forEach((page, index) => {
      expect(page.some(run => run.text === "SmartBank AI")).toBe(true);
      expect(
        page.some(run => run.text === `Page ${index + 1} of ${report.pages}`)
      ).toBe(true);
      expect(page.some(run => run.text.startsWith("Privacy:"))).toBe(true);
    });
    assertInsidePage(report);
    assertPassive(report);
  }, 20_000);

  it("accepts exactly 500 matching rows and retains the final row", () => {
    const rows = Array.from({ length: 500 }, (_, index) =>
      sample({ name: `Boundary-record-${index + 1}`, amountMinor: "1" })
    );
    const report = inspect(
      build(
        rows,
        Array.from(
          { length: 50 },
          (_, index) => `Bounded constraint ${index + 1}`
        )
      )
    );
    expect(report.text).toContain("Matching records: 500");
    expect(report.text).toContain("500. Boundary-record-500");
    expect(report.text).toContain("50. Bounded constraint 50");
    expect(report.text).toContain("Exact total (NGN): ₦5.00");
    assertInsidePage(report);
  }, 20_000);

  it("honestly rejects excess rows/constraints, unbounded strings and invalid dates/flags/amounts", () => {
    const failRow = (overrides: Partial<SampleActivity>) =>
      expect(() => build([sample(overrides)])).toThrow(RangeError);
    expect(() => build(Array.from({ length: 501 }, () => sample()))).toThrow(
      /at most 500/
    );
    expect(() => build([], Array(51).fill("constraint"))).toThrow(/at most 50/);
    expect(() => build([], ["x".repeat(2049)])).toThrow(/at most 2048/);
    expect(() => safePdfText("x".repeat(2049))).toThrow(RangeError);
    failRow({ name: "x".repeat(2049) });
    failRow({ category: "x".repeat(2049) });
    for (const amountMinor of [
      "",
      "-1",
      "1.5",
      "1e2",
      "1\n",
      "9".repeat(101),
      1 as unknown as string,
    ])
      failRow({ amountMinor });
    for (const date of [
      "2026-02-30",
      "2026-13-01",
      "not-a-date",
      "2026-12-09\n",
    ])
      failRow({ date });
    failRow({ direction: "pending" as SampleActivity["direction"] });
    failRow({ review: "yes" as unknown as boolean });
    expect(() =>
      buildSampleSpendingPdf({
        rows: [],
        constraints: [],
        generatedAt: new Date(NaN),
      })
    ).toThrow(RangeError);
    expect(() =>
      buildSampleSpendingPdf({
        rows: [],
        constraints: [],
        generatedAt: new Date("+010000-01-01T00:00:00Z"),
      })
    ).toThrow(RangeError);
  });
});
