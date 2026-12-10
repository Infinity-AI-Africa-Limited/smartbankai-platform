import { jsPDF } from "jspdf";
import {
  summarizeSampleSpending,
  type SampleActivity,
} from "@shared/activity-summary";
import {
  reportFontBase64,
  reportFontCodepoints,
} from "@shared/spending-pdf-font";

const MAX_ROWS = 500;
const MAX_CONSTRAINTS = 50;
const MAX_TEXT_LENGTH = 2048;
const FONT = "SmartBankReport";
const supported = new Set(reportFontCodepoints);
// Remove C0/C1 controls and invisible formatting, including bidi overrides/isolates.
const CONTROL_OR_FORMAT = new RegExp("[\\p{Cc}\\p{Cf}]", "gu");

/** All untrusted text is inert text, never markup, a link or a PDF instruction. */
export function safePdfText(value: string): string {
  if (typeof value !== "string" || value.length > MAX_TEXT_LENGTH) {
    throw new RangeError(
      `Report text must be a string of at most ${MAX_TEXT_LENGTH} UTF-16 units`
    );
  }
  return Array.from(
    value.normalize("NFC").replace(CONTROL_OR_FORMAT, ""),
    char => {
      const code = char.codePointAt(0)!;
      return supported.has(code)
        ? char
        : `[U+${code.toString(16).toUpperCase().padStart(4, "0")}]`;
    }
  ).join("");
}

function boundedText(value: string, field: string): string {
  if (typeof value !== "string" || value.length > MAX_TEXT_LENGTH) {
    throw new RangeError(
      `${field} must be a string of at most ${MAX_TEXT_LENGTH} UTF-16 units`
    );
  }
  return value;
}

// Aggregate totals can exceed the 100-digit bound of an individual principal.
function ngn(minor: string): string {
  const amount = BigInt(minor);
  const whole = (amount / BigInt(100))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `₦${whole}.${(amount % BigInt(100)).toString().padStart(2, "0")}`;
}

function validDate(value: string): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ||
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value
  ) {
    throw new RangeError("Sample dates must be valid ISO YYYY-MM-DD dates");
  }
  return value;
}

/**
 * Local, synchronous sample report. No DOM, network, HTML, image, bank API or
 * download side effects. The caller owns Blob creation and download cleanup.
 * Bounds are rejected, never silently truncated. Only six row fields are read.
 */
export function buildSampleSpendingPdf(input: {
  rows: readonly SampleActivity[];
  constraints: readonly string[];
  generatedAt: Date;
}): ArrayBuffer {
  const { rows, constraints, generatedAt } = input;
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) {
    throw new RangeError(`A report supports at most ${MAX_ROWS} sample rows`);
  }
  if (!Array.isArray(constraints) || constraints.length > MAX_CONSTRAINTS) {
    throw new RangeError(
      `A report supports at most ${MAX_CONSTRAINTS} constraints`
    );
  }
  if (
    !(generatedAt instanceof Date) ||
    !Number.isFinite(generatedAt.getTime())
  ) {
    throw new RangeError("Report generation time must be a valid Date");
  }
  const generatedUtc = generatedAt.toISOString();
  const year = generatedAt.getUTCFullYear();
  if (year < 1 || year > 9999)
    throw new RangeError("Report year must be between 1 and 9999");

  // Explicit projection: do not spread, enumerate, stringify or inspect row IDs,
  // account details, proofs, audit evidence, or any other extra property.
  const projected: SampleActivity[] = Array.from(rows, row => {
    const date = validDate(row.date);
    const name = boundedText(row.name, "Sample name");
    const category = boundedText(row.category, "Sample category");
    const direction = row.direction;
    const amountMinor = row.amountMinor;
    const review = row.review;
    if (direction !== "debit" && direction !== "credit") {
      throw new RangeError("Sample direction must be debit or credit");
    }
    if (typeof review !== "boolean")
      throw new RangeError("Sample review flag must be boolean");
    if (
      typeof amountMinor !== "string" ||
      !/^[0-9]{1,100}$/.test(amountMinor)
    ) {
      throw new RangeError(
        "NGN minor units must be a non-negative digit string of at most 100 digits"
      );
    }
    return { id: "", date, name, category, direction, amountMinor, review };
  });
  const applied = Array.from(constraints, constraint =>
    boundedText(constraint, "Constraint")
  );
  const summary = summarizeSampleSpending(projected);
  let escapedGlyphs = false;
  const clean = (text: string): string => {
    const normalized = text.normalize("NFC").replace(CONTROL_OR_FORMAT, "");
    const safe = safePdfText(text);
    if (safe !== normalized) escapedGlyphs = true;
    return safe;
  };
  const displayRows = projected.map(row => ({
    date: row.date,
    name: clean(row.name) || "(empty name)",
    category: clean(row.category) || "(empty category)",
    direction: row.direction,
    amount: ngn(row.amountMinor),
    review: row.review ? "Yes" : "No",
  }));
  const displayConstraints = applied.map(clean);
  const groups = summary.groups.map(group => ({
    label: clean(group.label) || "(empty category)",
    amount: ngn(group.amountMinor),
    count: group.count,
    basisPoints: group.basisPoints,
  }));
  const categories = Array.from(
    new Set(projected.map(row => row.category))
  ).sort();
  const displayCategories = categories.map(
    category => clean(category) || "(empty category)"
  );
  const dates = projected.map(row => row.date).sort();

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: false,
    putOnlyUsedFonts: true,
    precision: 4,
  });
  pdf.addFileToVFS("smartbank-report.ttf", reportFontBase64);
  pdf.addFont("smartbank-report.ttf", FONT, "normal");
  pdf.setFont(FONT, "normal");
  pdf.setCreationDate(
    `D:${generatedUtc.slice(0, 19).replace(/[-:T]/g, "")}+00'00'`
  );
  pdf.setProperties({
    title: "Sample spending report",
    subject:
      "Illustrative sample statement; not live account spending or a bank receipt",
    author: "SmartBank AI by Infinity AI",
    creator: "SmartBank AI",
    keywords: "sample, illustrative, spending, NGN",
  });

  const LEFT = 16;
  const WIDTH = 178;
  const BOTTOM = 273;
  const NAVY = "#132C47";
  const MINT = "#DDF4EC";
  const GREEN = "#26856D";
  const MUTED = "#52667A";
  let y = 44;
  let section = "";
  let tableHeader: (() => void) | undefined;

  const textAt = (
    text: string,
    x: number,
    baseline: number,
    size = 9,
    color = NAVY
  ) => {
    pdf.setFont(FONT, "normal");
    pdf.setFontSize(size);
    pdf.setTextColor(color);
    pdf.text(text, x, baseline);
  };
  const pageHeader = () => {
    pdf.setFillColor(NAVY);
    pdf.rect(0, 0, 210, 34, "F");
    pdf.setFillColor(GREEN);
    pdf.rect(0, 34, 210, 1.2, "F");
    textAt("SmartBank AI", LEFT, 13, 17, "#FFFFFF");
    textAt("by Infinity AI", LEFT, 20, 9, "#DDF4EC");
    textAt("Sample spending report", LEFT, 28, 12, "#FFFFFF");
    textAt("ILLUSTRATIVE", 157, 13, 8, "#DDF4EC");
  };
  pageHeader();
  const band = (title: string) => {
    pdf.setFillColor(MINT);
    pdf.rect(LEFT, y - 4.5, WIDTH, 8, "F");
    textAt(title, LEFT + 2, y + 0.6, 10);
    y += 10;
  };
  const nextPage = () => {
    pdf.addPage();
    pageHeader();
    y = 44;
    if (section) band(`${section} (continued)`);
    tableHeader?.();
  };
  const ensure = (height: number) => {
    if (y + height > BOTTOM) nextPage();
  };

  // Measured wrapping also splits unbroken names, codepoint escapes and large
  // exact amounts. It does not rely on character-count approximations.
  const wrap = (text: string, width: number, size: number): string[] => {
    pdf.setFont(FONT, "normal");
    pdf.setFontSize(size);
    const lines: string[] = [];
    let current = "";
    const fits = (value: string) => pdf.getTextWidth(value) <= width - 0.2;
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (fits(candidate)) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current);
        current = "";
      }
      for (const char of Array.from(word)) {
        if (current && !fits(current + char)) {
          lines.push(current);
          current = "";
        }
        if (!fits(char))
          throw new RangeError(
            "A report glyph exceeds the available column width"
          );
        current += char;
      }
    }
    if (current) lines.push(current);
    return lines.length ? lines : [""];
  };
  const paragraph = (text: string, size = 9, color = NAVY, indent = 0) => {
    const lineHeight = size * 0.352778 * 1.5;
    for (const line of wrap(text, WIDTH - indent, size)) {
      ensure(lineHeight);
      textAt(line, LEFT + indent, y, size, color);
      y += lineHeight;
    }
    y += 2;
  };
  const heading = (title: string) => {
    tableHeader = undefined;
    section = "";
    ensure(18);
    section = title;
    band(title);
  };
  const startTable = (headers: string[], widths: number[]) => {
    const draw = () => {
      pdf.setFillColor(MINT);
      pdf.rect(LEFT, y - 4, WIDTH, 8, "F");
      let x = LEFT;
      headers.forEach((header, index) => {
        textAt(header, x + 1, y + 0.5, 7.3);
        x += widths[index];
      });
      y += 10;
    };
    ensure(18);
    tableHeader = draw;
    draw();
    return (cells: string[], size = 8, continuation = "") => {
      const lines = cells.map((cell, index) =>
        wrap(cell, widths[index] - 2, size)
      );
      const count = Math.max(...lines.map(cell => cell.length));
      const lineHeight = size * 0.352778 * 1.6;
      const rowHeight = count * lineHeight + 3;
      if (rowHeight <= 200 && y + rowHeight > BOTTOM) nextPage();
      for (let index = 0; index < count; index++) {
        if (y + lineHeight > BOTTOM) {
          nextPage();
          if (continuation) {
            textAt(continuation, LEFT + 1, y, 7, MUTED);
            y += 5;
          }
        }
        let x = LEFT;
        lines.forEach((cell, column) => {
          if (cell[index]) textAt(cell[index], x + 1, y, size);
          x += widths[column];
        });
        y += lineHeight;
      }
      pdf.setDrawColor("#D8E4EA");
      pdf.setLineWidth(0.2);
      pdf.line(LEFT, y - 1, LEFT + WIDTH, y - 1);
      y += 3;
    };
  };

  paragraph(
    `Generated: ${generatedUtc.replace("T", " ").replace("Z", " UTC")}`,
    8,
    MUTED
  );
  paragraph("Source: Sample statement", 10);
  paragraph(
    "Illustrative sample data only. Not live account spending, a bank statement or a bank receipt.",
    9
  );
  paragraph(
    "NGN principal only; fees excluded. Credits and approval cases are not spending.",
    8,
    MUTED
  );

  heading("Debit-only spending");
  paragraph(
    `Exact total (NGN): ${ngn(summary.totalMinor)}`,
    summary.totalMinor.length > 30 ? 10 : 16
  );
  paragraph(
    `Sample debits: ${summary.debitCount} | Credits excluded: ${summary.creditCount} | Matching records: ${projected.length}`,
    9
  );
  if (summary.totalMinor === "0") {
    paragraph(
      summary.debitCount === 0
        ? "No sample debit spending in these results. Credits do not count as spending."
        : "No sample debit spending value: all matching debit principals are zero."
    );
  }

  heading("Applied scope");
  paragraph(
    dates.length
      ? `Matching sample dates (inclusive): ${dates[0]} to ${dates[dates.length - 1]}.`
      : "Matching sample dates (inclusive): no matching rows."
  );
  paragraph(
    "Dates above describe the matching rows, not an inferred account-wide reporting period.",
    8,
    MUTED
  );
  paragraph(`Categories in matching rows: ${displayCategories.length}.`, 9);
  displayCategories.forEach((category, index) =>
    paragraph(`${index + 1}. ${category}`, 8.5, NAVY, 2)
  );
  paragraph("Applied constraints:", 9);
  if (!displayConstraints.length)
    paragraph("None - all supplied sample rows.", 8.5, NAVY, 2);
  displayConstraints.forEach((constraint, index) =>
    paragraph(
      `${index + 1}. ${constraint || "(empty constraint)"}`,
      8.5,
      NAVY,
      2
    )
  );

  heading("Category proportions and exact totals");
  paragraph(
    "Shares use the filtered debit total. Each basis-point share is floored, not renormalised; shares may total less than 100%.",
    8,
    MUTED
  );
  if (!groups.length) paragraph("No debit categories in these results.");
  else {
    const categoryRow = startTable(
      ["Category", "Debits", "Principal (NGN)", "Share"],
      [80, 18, 53, 27]
    );
    for (const [index, group] of Array.from(groups.entries())) {
      categoryRow(
        [
          `${index + 1}. ${group.label}`,
          String(group.count),
          group.amount,
          `${(group.basisPoints / 100).toFixed(2)}%`,
        ],
        8,
        `Category ${index + 1} (continued)`
      );
      ensure(7);
      pdf.setFillColor("#E8F0F3");
      pdf.rect(LEFT + 1, y - 1, WIDTH - 2, 2.5, "F");
      if (group.basisPoints > 0) {
        pdf.setFillColor(GREEN);
        pdf.rect(
          LEFT + 1,
          y - 1,
          ((WIDTH - 2) * group.basisPoints) / 10000,
          2.5,
          "F"
        );
      }
      y += 6;
    }
    tableHeader = undefined;
  }

  heading("Matching sample transaction details");
  paragraph(
    "All matching rows are included in supplied order, including credits. Review is the sample review flag, not a fraud finding.",
    8,
    MUTED
  );
  if (!displayRows.length) paragraph("No matching sample transactions.");
  else {
    const transactionRow = startTable(
      [
        "Date",
        "Name / record",
        "Category",
        "Direction",
        "Principal (NGN)",
        "Review?",
      ],
      [25, 47, 32, 17, 39, 18]
    );
    displayRows.forEach((row, index) =>
      transactionRow(
        [
          row.date,
          `${index + 1}. ${row.name}`,
          row.category,
          row.direction,
          row.amount,
          row.review,
        ],
        7.6,
        `Record ${index + 1} (continued)`
      )
    );
    tableHeader = undefined;
  }

  if (escapedGlyphs) {
    heading("Text compatibility note");
    paragraph(
      "Unsupported glyphs are shown as literal [U+XXXX] Unicode codepoint escapes (four or more hexadecimal digits). They have not been silently omitted. Text is NFC-normalised; control and bidi-formatting characters are removed.",
      8
    );
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setDrawColor("#D8E4EA");
    pdf.line(LEFT, 280, LEFT + WIDTH, 280);
    textAt(
      "Privacy: sample fields only; no account identifiers or approval proofs.",
      LEFT,
      285,
      7,
      MUTED
    );
    textAt(
      "Illustrative only - not live spending or a bank receipt.",
      LEFT,
      290,
      7,
      MUTED
    );
    textAt(`Page ${page} of ${pages}`, 166, 290, 7, MUTED);
  }

  const output = pdf.output("arraybuffer");
  // jsPDF 4.2.1 adds a harmless initial-view OpenAction unconditionally. Remove
  // only that library-generated catalog line with same-length ASCII whitespace;
  // xref offsets and stream lengths remain unchanged. No user text is parsed.
  const bytes = new Uint8Array(output);
  const marker = "/OpenAction [3 0 R /FitH null]";
  const markerBytes = Array.from(marker, char => char.charCodeAt(0));
  for (let offset = 0; offset <= bytes.length - markerBytes.length; offset++) {
    if (bytes[offset] !== markerBytes[0]) continue;
    if (markerBytes.every((value, index) => bytes[offset + index] === value)) {
      bytes.fill(32, offset, offset + markerBytes.length);
    }
  }
  return output;
}
