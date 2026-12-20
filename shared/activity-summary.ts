import type { ApprovalCase, ExperienceMode } from "./banking";

/**
 * What an exported approval case may claim about bank money. Exhaustive over
 * ExperienceMode: adding a live mode fails to compile here rather than
 * exporting a record that says no money moved when it did.
 */
function moneyMovedLabel(mode: ExperienceMode): string {
  switch (mode) {
    // Neither mode connects a bank: sandbox runs the simulator, disconnected runs nothing.
    case "sandbox":
    case "disconnected":
      return "No - disconnected preview";
    default: {
      const unhandled: never = mode;
      throw new Error(`Unhandled experience mode: ${String(unhandled)}`);
    }
  }
}

export type SampleActivity = {
  id: string;
  name: string;
  category: string;
  date: string;
  direction: "debit" | "credit";
  amountMinor: string;
  review: boolean;
};

export type SampleSpendingSummary = {
  totalMinor: string;
  debitCount: number;
  creditCount: number;
  groups: Array<{
    label: string;
    amountMinor: string;
    count: number;
    basisPoints: number;
  }>;
};

const HUNDRED = BigInt(100);
const BASIS_POINTS = BigInt(10000);

/** Bounded stored/aggregate values; no signed, decimal or coerced input. */
function minorValue(minor: string): bigint {
  if (
    typeof minor !== "string" ||
    minor.length === 0 ||
    minor.length > 100 ||
    /[^0-9]/.test(minor)
  ) {
    throw new RangeError(
      "NGN minor units must be a non-negative digit string of at most 100 digits"
    );
  }
  return BigInt(minor);
}

/** Plain decimal NGN principal, with exactly two fractional digits. */
export function decimalNgn(minor: string): string {
  const value = minorValue(minor);
  return `${value / HUNDRED}.${(value % HUNDRED).toString().padStart(2, "0")}`;
}

/** Display NGN without converting money through floating point. */
export function displayNgn(minor: string): string {
  const [whole, fraction] = decimalNgn(minor).split(".");
  return `₦${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction}`;
}

// Spreadsheet importers may ignore whitespace, controls and invisible prefixes.
// Preserve the original text, placing an apostrophe BEFORE any such prefix.
const LEADING_PREFIX =
  /^[\s\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f]*/;
const PREFIX_CONTROL =
  /[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/;

function csvCell(value: string): string {
  const prefix = LEADING_PREFIX.exec(value)![0];
  const dangerous =
    PREFIX_CONTROL.test(prefix) || /^[=+\-@]/.test(value.slice(prefix.length));
  const safe = dangerous ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csv(
  header: readonly string[],
  records: readonly (readonly string[])[]
): string {
  return (
    "\ufeff" +
    [header, ...records]
      .map(record => record.map(csvCell).join(","))
      .join("\r\n") +
    "\r\n"
  );
}

/** Explicit column allowlist: sample IDs and additional properties never leave here. */
export function sampleActivityCsv(rows: readonly SampleActivity[]): string {
  return csv(
    [
      "source",
      "date",
      "description",
      "category",
      "direction",
      "currency",
      "principal_ngn",
      "marked_for_review",
    ],
    rows.map(row => [
      "Sample transaction",
      row.date,
      row.name,
      row.category,
      row.direction,
      "NGN",
      decimalNgn(row.amountMinor),
      row.review ? "Yes" : "No",
    ])
  );
}

/** Proposal export, not a bank receipt: never inspect proofs, execution or audit evidence. */
export function approvalCasesCsv(rows: readonly ApprovalCase[]): string {
  return csv(
    [
      "source",
      "case_id",
      "created_at_utc",
      "beneficiary",
      "status",
      "currency",
      "proposed_principal_ngn",
      "bank_money_moved",
    ],
    rows.map(row => [
      row.mode === "disconnected"
        ? "Disconnected approval case"
        : "Simulated approval case",
      row.id,
      new Date(row.createdAt).toISOString(),
      row.envelope.beneficiaryName,
      row.status,
      "NGN",
      decimalNgn(row.envelope.amountMinor),
      moneyMovedLabel(row.mode),
    ])
  );
}

/** Debit principal only. Each share is floored, so shares need not sum to 10,000. */
export function summarizeSampleSpending(
  rows: readonly SampleActivity[]
): SampleSpendingSummary {
  let total = BigInt(0);
  let debitCount = 0;
  let creditCount = 0;
  const categories = new Map<string, { amount: bigint; count: number }>();
  for (const row of rows) {
    const amount = minorValue(row.amountMinor);
    if (row.direction === "credit") {
      creditCount++;
      continue;
    }
    debitCount++;
    total += amount;
    const group = categories.get(row.category) ?? {
      amount: BigInt(0),
      count: 0,
    };
    categories.set(row.category, {
      amount: group.amount + amount,
      count: group.count + 1,
    });
  }
  const groups = Array.from(categories).sort(([labelA, a], [labelB, b]) =>
    a.amount !== b.amount
      ? a.amount > b.amount
        ? -1
        : 1
      : labelA < labelB
        ? -1
        : labelA > labelB
          ? 1
          : 0
  );
  return {
    totalMinor: total.toString(),
    debitCount,
    creditCount,
    groups: groups.map(([label, { amount, count }]) => ({
      label,
      amountMinor: amount.toString(),
      count,
      // This conversion is safe: the BigInt ratio is always in [0, 10,000].
      basisPoints:
        total === BigInt(0) ? 0 : Number((amount * BASIS_POINTS) / total),
    })),
  };
}
