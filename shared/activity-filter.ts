import type { ApprovalCase, CaseStatus } from "./banking";

export type ActivitySource = "samples" | "cases";

/** Amounts are NGN principal minor units, never floating-point values or totals. */
export type ActivityFilter = {
  source: ActivitySource;
  direction?: "debit" | "credit";
  amount?: {
    minMinor?: string;
    minInclusive?: boolean;
    maxMinor?: string;
    maxInclusive?: boolean;
  };
  /** Inclusive civil-date bounds; cases use createdAt in Africa/Lagos. */
  date?: { from: string; to: string };
  name?: { field: "merchant" | "beneficiary"; query: string };
  review?: boolean;
  status?: CaseStatus;
};

type ParseResult =
  | { kind: "filter"; filter: ActivityFilter; summary: string[] }
  | { kind: "clarification"; message: string };

type SampleRow = {
  name: string;
  amountMinor: string;
  direction: "debit" | "credit";
  date: string;
  review: boolean;
};

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const STATUS_ALIASES: Readonly<Record<string, CaseStatus>> = {
  review: "review",
  "ready for review": "review",
  awaiting_approval: "awaiting_approval",
  "awaiting approval": "awaiting_approval",
  approved: "approved",
  outcome_unknown: "outcome_unknown",
  "outcome unknown": "outcome_unknown",
  confirmed: "confirmed",
  cancelled: "cancelled",
  expired: "expired",
};
const STATUS_LABELS: Record<CaseStatus, string> = {
  review: "ready for review",
  awaiting_approval: "awaiting approval",
  approved: "approved",
  outcome_unknown: "outcome unknown",
  confirmed: "confirmed",
  cancelled: "cancelled",
  expired: "expired",
};

// Unquoted names must not conceal another constraint or an instruction.
// Quote literal names containing these words, AND/OR, or quotation marks.
const RESERVED_NAME_WORDS =
  /\b(?:and|or|then|but|also|show|find|filter|send|sending|transfer|transfers|pay|payment|payments|approve|authorise|authorize|cancel|stop|delete|remove|mark|unmark|update|change|execute|schedule|export|sort|count|please|buy|withdraw|deposit|block|unblock|freeze|unfreeze|refund|reverse|resend|submit|create|edit|enable|disable|do|not|debit|debits|credit|credits|amount|over|above|more|under|below|less|exactly|equal|between|from|to|on|at|merchant|beneficiary|transaction|transactions|case|cases|approval|status|review|marked|unmarked|confirmed|approved|cancelled|expired|awaiting|awaiting_approval|outcome|outcome_unknown|ready|success|successful|pending|fraud|today|tomorrow|yesterday|last|next|ago|week|month|year|ngn|usd|eur|gbp)\b/i;

const clarify = (message: string): ParseResult => ({
  kind: "clarification",
  message,
});

/** Only explicit AND joins clauses. Range clauses consume their own first AND. */
function splitClauses(text: string): string[] | null {
  const parts: string[] = [];
  let quote = "";
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      if (char === quote) quote = "";
      continue;
    }
    // An apostrophe within an unquoted word is not a quotation delimiter.
    if ((char === '"' || char === "'") && (i === 0 || /\s/.test(text[i - 1]))) {
      quote = char;
      continue;
    }
    if (
      i > 0 &&
      /\s/.test(text[i - 1]) &&
      /^and(?=\s|$)/i.test(text.slice(i))
    ) {
      parts.push(text.slice(start, i).trim());
      start = i + 3;
      i += 2;
    }
  }
  if (quote) return null;
  parts.push(text.slice(start).trim());
  if (parts.some(part => !part)) return null;
  const clauses: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (/^(?:amount\s+between|between)\b/i.test(parts[i])) {
      if (i + 1 === parts.length) return null;
      clauses.push(`${parts[i]} and ${parts[++i]}`);
    } else {
      clauses.push(parts[i]);
    }
  }
  return clauses;
}

function parseMinor(text: string): string | null {
  const match =
    /^(?:(?:₦|NGN)\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/i.exec(
      text.trim()
    );
  if (!match) return null;
  const whole = match[1].split(",").join("");
  if (whole.length > 10) return null;
  return (
    BigInt(whole) * BigInt(100) +
    BigInt((match[2] ?? "").padEnd(2, "0"))
  ).toString();
}

function civilDate(year: number, month: number, day: number): string | null {
  if (![year, month, day].every(Number.isInteger)) return null;
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1)
    return null;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > days[month - 1]) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseDate(text: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (iso) return civilDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  // Full English months only; also accepts the explicit form "7 December2026".
  const english = /^(\d{1,2})\s+([a-z]+)\s*(\d{4})$/i.exec(text.trim());
  if (!english) return null;
  const month = MONTHS.indexOf(english[2].toLowerCase()) + 1;
  return civilDate(Number(english[3]), month, Number(english[1]));
}

function mergeAmount(
  filter: ActivityFilter,
  added: NonNullable<ActivityFilter["amount"]>
): boolean {
  const amount = { ...filter.amount };
  for (const bound of ["min", "max"] as const) {
    const key = bound === "min" ? "minMinor" : "maxMinor";
    const inclusiveKey = bound === "min" ? "minInclusive" : "maxInclusive";
    const value = added[key];
    if (value === undefined) continue;
    const old = amount[key];
    const tighter =
      old === undefined ||
      (bound === "min"
        ? BigInt(value) > BigInt(old)
        : BigInt(value) < BigInt(old));
    if (tighter) {
      amount[key] = value;
      amount[inclusiveKey] = added[inclusiveKey] === true;
    } else if (value === old) {
      amount[inclusiveKey] =
        amount[inclusiveKey] === true && added[inclusiveKey] === true;
    }
  }
  if (amount.minMinor !== undefined && amount.maxMinor !== undefined) {
    const min = BigInt(amount.minMinor);
    const max = BigInt(amount.maxMinor);
    if (
      min > max ||
      (min === max && !(amount.minInclusive && amount.maxInclusive))
    )
      return false;
  }
  filter.amount = amount;
  return true;
}

function money(minor: string): string {
  const value = BigInt(minor);
  const whole = (value / BigInt(100))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `NGN ${whole}.${(value % BigInt(100)).toString().padStart(2, "0")}`;
}

function summarize(filter: ActivityFilter): string[] {
  const summary = [
    filter.source === "samples"
      ? "Sample transactions"
      : "Approval cases (outgoing transfers)",
  ];
  if (filter.direction) summary.push(`Direction: ${filter.direction}`);
  const amount = filter.amount;
  if (amount) {
    const {
      minMinor: min,
      maxMinor: max,
      minInclusive: minIn,
      maxInclusive: maxIn,
    } = amount;
    if (min !== undefined && max !== undefined && min === max) {
      summary.push(
        `Principal amount exactly ${money(min)} (inclusive; fees excluded)`
      );
    } else if (min !== undefined && max !== undefined && minIn && maxIn) {
      summary.push(
        `Principal amount from ${money(min)} to ${money(max)} (both inclusive; fees excluded)`
      );
    } else {
      const bounds: string[] = [];
      if (min !== undefined)
        bounds.push(
          `${minIn ? "at least" : "above"} ${money(min)} (${minIn ? "inclusive" : "exclusive"})`
        );
      if (max !== undefined)
        bounds.push(
          `${maxIn ? "at most" : "below"} ${money(max)} (${maxIn ? "inclusive" : "exclusive"})`
        );
      summary.push(`Principal amount ${bounds.join(" and ")} (fees excluded)`);
    }
  }
  if (filter.date) {
    const { from, to } = filter.date;
    const label =
      filter.source === "cases"
        ? "Created date (Africa/Lagos)"
        : "Statement date";
    summary.push(
      from === to
        ? `${label} on ${from} (inclusive)`
        : `${label} from ${from} to ${to} (both inclusive)`
    );
  }
  if (filter.name)
    summary.push(
      `${filter.name.field === "merchant" ? "Merchant" : "Beneficiary"} contains ${JSON.stringify(filter.name.query)} (case-insensitive literal substring)`
    );
  if (filter.review !== undefined)
    summary.push(
      filter.review
        ? "Sample review flag: marked for review (not a fraud finding)"
        : "Sample review flag: unmarked"
    );
  if (filter.status)
    summary.push(
      `Case status: ${filter.status} (${STATUS_LABELS[filter.status]})`
    );
  if (summary.length === 1)
    summary[0] = `All ${summary[0][0].toLowerCase()}${summary[0].slice(1)} (no additional constraints)`;
  return summary;
}

/**
 * Read-only, bounded grammar: [show [me] | find | filter] [transactions |
 * payments | cases | approval cases] clause [AND clause ...]. Bare source nouns
 * explicitly select all. Only amount/date BETWEEN uses an internal AND.
 * Use at/merchant for samples and to/beneficiary for cases; sample "to" is
 * deliberately unsupported. Names are literal substrings, never regular expressions.
 */
export function parseActivityFilter(
  text: string,
  source: ActivitySource
): ParseResult {
  if (typeof text !== "string" || text.length > 500)
    return clarify("Use a filter of at most 500 characters.");
  if (source !== "samples" && source !== "cases")
    return clarify("Choose sample transactions or approval cases.");
  let remaining = text.trim();
  if (!remaining)
    return clarify(
      "State a transaction or approval-case filter, or explicitly show all transactions/cases."
    );
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(remaining))
    return clarify("Use plain text for the filter.");
  const action = /^(?:show\s+me|show|find|filter)(?=\s|$)/i.exec(remaining);
  if (action) remaining = remaining.slice(action[0].length).trim();
  const noun =
    /^(?:approval\s+cases|transactions|payments|cases)(?=\s|$)/i.exec(
      remaining
    );
  if (noun) {
    if (/cases$/i.test(noun[0]) && source !== "cases")
      return clarify("Case filters require the approval-cases source.");
    remaining = remaining.slice(noun[0].length).trim();
  }
  const filter: ActivityFilter = { source };
  if (!remaining)
    return noun
      ? { kind: "filter", filter, summary: summarize(filter) }
      : clarify("Specify a constraint or explicitly name transactions/cases.");
  const joinedClauses = splitClauses(remaining);
  if (!joinedClauses)
    return clarify(
      "Join complete constraints with AND, complete each range, and close quoted names."
    );
  // Fixed-order shorthand, never a generic ignore-the-rest parser.
  // "debits over ₦10,000 at Shoprite" is direction + amount + literal name.
  const clauses: string[] = [];
  for (let clause of joinedClauses) {
    const directionPrefix = /^(debits|credits)\s+(.+)$/i.exec(clause);
    if (directionPrefix) {
      clauses.push(directionPrefix[1]);
      clause = directionPrefix[2];
    }
    const amountPrefix =
      /^((?:amount\s+)?(?:over|above|more\s+than|under|below|less\s+than|exactly|equal\s+to)\s+(?:(?:₦|NGN)\s*)?[\d,]+(?:\.\d{1,2})?)\s+((?:at|merchant|to|beneficiary|on|from)\s+.+)$/i.exec(
        clause
      );
    if (amountPrefix) clauses.push(amountPrefix[1], amountPrefix[2]);
    else clauses.push(clause);
  }

  for (const clause of clauses) {
    if (/^(?:debits|credits)$/i.test(clause)) {
      const direction = clause.toLowerCase() === "debits" ? "debit" : "credit";
      if (source === "cases" && direction === "credit")
        return clarify(
          "Approval cases are outgoing transfers; credits apply only to samples."
        );
      if (filter.direction && filter.direction !== direction)
        return clarify("Choose either debits or credits, not both.");
      filter.direction = direction;
      continue;
    }

    const comparison =
      /^(?:amount\s+)?(over|above|more\s+than|under|below|less\s+than|exactly|equal\s+to)\s+(.+)$/i.exec(
        clause
      );
    const amountRange = /^amount\s+between\s+(.+?)\s+and\s+(.+)$/i.exec(clause);
    if (comparison || amountRange) {
      let added: NonNullable<ActivityFilter["amount"]>;
      if (amountRange) {
        const min = parseMinor(amountRange[1]);
        const max = parseMinor(amountRange[2]);
        if (min === null || max === null || BigInt(min) > BigInt(max))
          return clarify(
            "Use an ordered inclusive NGN amount range with at most 10 whole digits and two decimal places."
          );
        added = {
          minMinor: min,
          minInclusive: true,
          maxMinor: max,
          maxInclusive: true,
        };
      } else {
        const match = comparison!;
        const value = parseMinor(match[2]);
        if (value === null)
          return clarify(
            "Use a non-negative NGN amount with valid grouping, at most 10 whole digits and two decimal places; no foreign currency or k/m suffixes."
          );
        const operator = match[1].toLowerCase().split(/\s+/).join(" ");
        added = /^(?:over|above|more than)$/.test(operator)
          ? { minMinor: value, minInclusive: false }
          : /^(?:under|below|less than)$/.test(operator)
            ? { maxMinor: value, maxInclusive: false }
            : {
                minMinor: value,
                minInclusive: true,
                maxMinor: value,
                maxInclusive: true,
              };
      }
      if (!mergeAmount(filter, added))
        return clarify("The amount constraints contradict each other.");
      continue;
    }

    const onDate = /^on\s+(.+)$/i.exec(clause);
    const dateRange =
      /^(?:from\s+(.+?)\s+to\s+(.+)|between\s+(.+?)\s+and\s+(.+))$/i.exec(
        clause
      );
    if (onDate || dateRange) {
      const from = parseDate(
        onDate ? onDate[1] : (dateRange![1] ?? dateRange![3])
      );
      const to = parseDate(
        onDate ? onDate[1] : (dateRange![2] ?? dateRange![4])
      );
      if (!from || !to || from > to)
        return clarify(
          "Use valid ordered dates: YYYY-MM-DD or a day, full English month and four-digit year. Dates are inclusive; relative or ambiguous dates are unsupported."
        );
      const merged = {
        from: filter.date && filter.date.from > from ? filter.date.from : from,
        to: filter.date && filter.date.to < to ? filter.date.to : to,
      };
      if (merged.from > merged.to)
        return clarify("The date constraints contradict each other.");
      filter.date = merged;
      continue;
    }

    const name = /^(at|to|merchant|beneficiary)\s+(.+)$/i.exec(clause);
    if (name) {
      const field = /^(?:at|merchant)$/i.test(name[1])
        ? "merchant"
        : "beneficiary";
      if (
        (source === "cases" && field === "merchant") ||
        (source === "samples" && field === "beneficiary")
      ) {
        return clarify(
          source === "samples"
            ? "Use at or merchant for sample names; to/beneficiary is reserved for approval cases."
            : "Use to or beneficiary for approval cases; merchant filters apply only to samples."
        );
      }
      const raw = name[2].trim();
      const quoted = raw[0] === '"' || raw[0] === "'";
      let query = raw;
      if (quoted) {
        if (
          raw.length < 2 ||
          raw.at(-1) !== raw[0] ||
          raw.slice(1, -1).includes(raw[0])
        )
          return clarify(
            "Use one complete quoted literal name, followed only by AND constraints."
          );
        query = raw.slice(1, -1).trim();
      } else if (/["\n\r]/.test(raw) || RESERVED_NAME_WORDS.test(raw)) {
        return clarify(
          "Quote literal names containing action/filter words; use AND for separate constraints. Mixed actions and OR are unsupported."
        );
      }
      if (!query)
        return clarify(
          "Specify a non-empty literal merchant or beneficiary name."
        );
      if (
        filter.name &&
        (filter.name.field !== field ||
          filter.name.query.toLowerCase() !== query.toLowerCase())
      )
        return clarify("Use one merchant or beneficiary name constraint.");
      filter.name ??= { field, query };
      continue;
    }

    if (/^(?:marked\s+for\s+review|unmarked)$/i.test(clause)) {
      if (source !== "samples")
        return clarify(
          "The marked/unmarked review flag applies only to sample transactions."
        );
      const review = /^marked/i.test(clause);
      if (filter.review !== undefined && filter.review !== review)
        return clarify("Choose marked for review or unmarked, not both.");
      filter.review = review;
      continue;
    }

    const statusText = clause.toLowerCase().split(/\s+/).join(" ");
    const statusKey = statusText.startsWith("status ")
      ? statusText.slice(7)
      : statusText;
    const status = Object.prototype.hasOwnProperty.call(
      STATUS_ALIASES,
      statusKey
    )
      ? STATUS_ALIASES[statusKey]
      : undefined;
    if (status) {
      if (source !== "cases")
        return clarify(
          "Case statuses apply only to approval cases. Samples support marked for review or unmarked, not payment outcomes or fraud labels."
        );
      if (filter.status && filter.status !== status)
        return clarify("Choose one approval-case status.");
      filter.status = status;
      continue;
    }
    return clarify(
      "Unsupported or ambiguous filter text. Use only explicit AND constraints for direction, NGN principal amount, explicit dates, literal names, or source-specific status. No actions or OR alternatives are performed."
    );
  }
  return { kind: "filter", filter, summary: summarize(filter) };
}

function matchesAmount(minor: string, filter: ActivityFilter): boolean {
  if (!filter.amount) return true;
  if (!/^\d+$/.test(minor)) return false;
  const value = BigInt(minor);
  const {
    minMinor: min,
    maxMinor: max,
    minInclusive: minIn,
    maxInclusive: maxIn,
  } = filter.amount;
  if (
    min !== undefined &&
    (value < BigInt(min) || (value === BigInt(min) && !minIn))
  )
    return false;
  if (
    max !== undefined &&
    (value > BigInt(max) || (value === BigInt(max) && !maxIn))
  )
    return false;
  return true;
}

function matchesDate(date: string, filter: ActivityFilter): boolean {
  return (
    !filter.date ||
    (parseDate(date) === date &&
      date >= filter.date.from &&
      date <= filter.date.to)
  );
}

export function matchesSampleActivity(
  row: SampleRow,
  filter: ActivityFilter
): boolean {
  if (
    filter.source !== "samples" ||
    filter.status !== undefined ||
    filter.name?.field === "beneficiary"
  )
    return false;
  return (
    (!filter.direction || row.direction === filter.direction) &&
    matchesAmount(row.amountMinor, filter) &&
    matchesDate(row.date, filter) &&
    (!filter.name ||
      row.name.toLowerCase().includes(filter.name.query.toLowerCase())) &&
    (filter.review === undefined || row.review === filter.review)
  );
}

const lagosDateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Lagos",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function createdDateInLagos(timestamp: number): string | null {
  if (!Number.isFinite(timestamp)) return null;
  const instant = new Date(timestamp);
  if (!Number.isFinite(instant.getTime())) return null;
  const parts = lagosDateFormatter.formatToParts(instant);
  const part = (type: string) =>
    Number(parts.find(value => value.type === type)?.value);
  return civilDate(part("year"), part("month"), part("day"));
}

export function matchesApprovalCase(
  row: ApprovalCase,
  filter: ActivityFilter
): boolean {
  if (
    filter.source !== "cases" ||
    filter.direction === "credit" ||
    filter.review !== undefined ||
    filter.name?.field === "merchant"
  )
    return false;
  if (filter.date) {
    const date = createdDateInLagos(row.createdAt);
    if (!date || !matchesDate(date, filter)) return false;
  }
  return (
    matchesAmount(row.envelope.amountMinor, filter) &&
    (!filter.name ||
      row.envelope.beneficiaryName
        .toLowerCase()
        .includes(filter.name.query.toLowerCase())) &&
    (!filter.status || row.status === filter.status)
  );
}
