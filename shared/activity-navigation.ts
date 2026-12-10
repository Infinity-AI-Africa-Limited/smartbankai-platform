import type { SampleActivity } from "./activity-summary";
import { statusLabels, type ApprovalCase } from "./banking";

export type ActivitySort =
  | "original"
  | "date-desc"
  | "date-asc"
  | "amount-desc"
  | "amount-asc";

// Fail honestly rather than truncating a query, a row set or a sort key.
const MAX_KEYWORD_LENGTH = 100;
const MAX_SEARCH_TEXT_LENGTH = 1000;
const MAX_ROWS = 1000;
const MAX_MINOR_DIGITS = 100;
const MAX_TIMESTAMP = 8640000000000000;

function literalKeyword(keyword: string): string {
  if (typeof keyword !== "string" || keyword.length > MAX_KEYWORD_LENGTH) {
    throw new RangeError(
      "Activity keyword must be a string of at most 100 characters"
    );
  }
  return keyword.normalize("NFC").trim();
}

function folded(text: string): string {
  return text.normalize("NFC").toLowerCase().normalize("NFC");
}

function searchable(text: string): string {
  if (typeof text !== "string" || text.length > MAX_SEARCH_TEXT_LENGTH) {
    throw new RangeError(
      "Activity search fields must be strings of at most 1000 characters"
    );
  }
  return folded(text);
}

/** Literal data only; callers AND this with their other applied filters. */
export function matchesSampleKeyword(
  row: SampleActivity,
  keyword: string
): boolean {
  const query = folded(literalKeyword(keyword));
  if (!query) return true;
  return (
    searchable(row.name).includes(query) ||
    searchable(row.category).includes(query)
  );
}

/** Only the beneficiary name and the existing customer-visible status label. */
export function matchesCaseKeyword(
  row: ApprovalCase,
  keyword: string
): boolean {
  const query = folded(literalKeyword(keyword));
  if (!query) return true;
  return (
    searchable(row.envelope.beneficiaryName).includes(query) ||
    searchable(statusLabels[row.status]).includes(query)
  );
}

function minorValue(minor: string): bigint {
  if (
    typeof minor !== "string" ||
    minor.length === 0 ||
    minor.length > MAX_MINOR_DIGITS ||
    /[^0-9]/.test(minor)
  ) {
    throw new RangeError(
      "NGN minor units must be a non-negative digit string of at most 100 digits"
    );
  }
  return BigInt(minor);
}

/** Gregorian civil date validation, without Date parsing or timezone rollover. */
function sampleDate(date: string): string {
  if (typeof date !== "string" || date.length !== 10) {
    throw new RangeError("Sample date must be a valid YYYY-MM-DD civil date");
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    throw new RangeError("Sample date must be a valid YYYY-MM-DD civil date");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) {
    throw new RangeError("Sample date must be a valid YYYY-MM-DD civil date");
  }
  return date;
}

/** Sort the creation instant, not expiry, event, approval or execution dates. */
function caseDate(createdAt: number): number {
  if (
    typeof createdAt !== "number" ||
    !Number.isFinite(createdAt) ||
    Math.abs(createdAt) > MAX_TIMESTAMP
  ) {
    throw new RangeError(
      "Case createdAt must be a finite numeric timestamp in the Date range"
    );
  }
  return createdAt;
}

function sortLabel(sort: ActivitySort): string {
  switch (sort) {
    case "original":
      return "Sort: Original order";
    case "date-desc":
      return "Sort: Date — newest first";
    case "date-asc":
      return "Sort: Date — oldest first";
    case "amount-desc":
      return "Sort: Amount — highest first (principal; fees excluded)";
    case "amount-asc":
      return "Sort: Amount — lowest first (principal; fees excluded)";
    default:
      throw new RangeError("Choose a supported Activity sort order");
  }
}

function stableSort<T, K extends string | number | bigint>(
  rows: readonly T[],
  sort: ActivitySort,
  key: (row: T) => K
): T[] {
  sortLabel(sort);
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) {
    throw new RangeError("Activity sorting accepts at most 1000 rows");
  }
  if (sort === "original") return rows.slice();
  const descending = sort === "date-desc" || sort === "amount-desc";
  // Decorate references, never enumerate, clone or mutate the source rows.
  return rows
    .map((row, index) => ({ row, index, key: key(row) }))
    .sort((a, b) => {
      const order = a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
      return order === 0 ? a.index - b.index : descending ? -order : order;
    })
    .map(entry => entry.row);
}

export function sortSampleActivity(
  rows: readonly SampleActivity[],
  sort: ActivitySort
): SampleActivity[] {
  return stableSort(rows, sort, row =>
    sort === "date-desc" || sort === "date-asc"
      ? sampleDate(row.date)
      : minorValue(row.amountMinor)
  );
}

export function sortApprovalCases(
  rows: readonly ApprovalCase[],
  sort: ActivitySort
): ApprovalCase[] {
  return stableSort(rows, sort, row =>
    sort === "date-desc" || sort === "date-asc"
      ? caseDate(row.createdAt)
      : minorValue(row.envelope.amountMinor)
  );
}

/** Plain text for the applied snapshot; never parse instructions or render HTML. */
export function activityNavigationSummary(
  keyword: string,
  sort: ActivitySort
): string[] {
  const literal = literalKeyword(keyword);
  const summary: string[] = [];
  if (literal) {
    summary.push(
      `Keyword contains ${JSON.stringify(literal)} (case-insensitive NFC literal substring)`
    );
  }
  summary.push(sortLabel(sort));
  return summary;
}
