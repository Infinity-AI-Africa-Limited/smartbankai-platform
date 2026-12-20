export function matchesOverviewRoute(
  location: string,
  href: string,
  exact = false
) {
  // Wouter's default string-route parser is case-insensitive.
  const normalize = (value: string) =>
    value.split(/[?#]/, 1)[0].replace(/\/$/, "").toLowerCase() || "/";
  const path = normalize(location);
  const target = normalize(href);
  return path === target || (!exact && path.startsWith(`${target}/`));
}

// Amounts arrive as MySQL DECIMAL text, which can carry more digits than a
// double keeps: Number("1072000000000000.37") is 1072000000000000.4. Text and
// bigints are therefore formatted from exact digits, never through a float.
// Only plain decimal text is an amount; hex, exponent and other forms Number()
// accepts ("0x10" was shown as 16.00) render as unknown.
const DECIMAL_TEXT = /^([+-]?)(\d+)(?:\.(\d+))?$/;
// DECIMAL holds at most 65 digits, so longer text is not an amount.
const MAX_DECIMAL_TEXT = 80;

type ExactDecimal = {
  negative: boolean;
  digits: bigint;
  scale: number;
  text: string;
};
type Amount =
  | { kind: "exact"; value: ExactDecimal }
  | { kind: "number"; value: number };

function readAmount(value: unknown): Amount | undefined {
  if (typeof value === "number")
    return Number.isFinite(value) ? { kind: "number", value } : undefined;
  if (typeof value === "bigint")
    return {
      kind: "exact",
      value: {
        negative: value < BigInt(0),
        digits: value < BigInt(0) ? -value : value,
        scale: 0,
        text: value.toString(),
      },
    };
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text.length > MAX_DECIMAL_TEXT) return undefined;
  const match = DECIMAL_TEXT.exec(text);
  if (!match) return undefined;
  const [, sign, whole, fraction = ""] = match;
  return {
    kind: "exact",
    value: {
      negative: sign === "-",
      digits: BigInt(whole + fraction),
      scale: fraction.length,
      text,
    },
  };
}

// Formatter construction is costly; the cache is bounded by currency x digits.
const fixedFormatters = new Map<string, Intl.NumberFormat>();
function fixedFormatter(options: Intl.NumberFormatOptions, places: number) {
  const key = `${options.currency ?? ""}:${places}`;
  let formatter = fixedFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-NG", {
      ...options,
      minimumFractionDigits: places,
      maximumFractionDigits: places,
    });
    fixedFormatters.set(key, formatter);
  }
  return formatter;
}

// The build targets ES5, which has no bigint exponentiation.
const powerOfTen = (places: number) => BigInt(`1${"0".repeat(places)}`);

/**
 * Formats an exact decimal at most `maxPlaces` and at least `minPlaces`
 * fraction digits, rounding half away from zero as Intl does. Intl renders the
 * whole part exactly as a bigint and the exact fraction digits replace the
 * zeros it renders, so locale grouping, symbol placement and sign are kept.
 */
function formatExact(
  options: Intl.NumberFormatOptions,
  amount: ExactDecimal,
  maxPlaces: number,
  minPlaces: number
) {
  let units = amount.digits;
  if (amount.scale > maxPlaces) {
    const divisor = powerOfTen(amount.scale - maxPlaces);
    const roundUp = (units % divisor) * BigInt(2) >= divisor;
    units = units / divisor + (roundUp ? BigInt(1) : BigInt(0));
  } else {
    units *= powerOfTen(maxPlaces - amount.scale);
  }
  const scale = powerOfTen(maxPlaces);
  const whole = units / scale;
  let fraction = maxPlaces
    ? (units % scale).toString().padStart(maxPlaces, "0")
    : "";
  while (fraction.length > minPlaces && fraction.endsWith("0"))
    fraction = fraction.slice(0, -1);
  // An amount that rounds to zero carries no sign.
  const negative = amount.negative && units !== BigInt(0);
  return fixedFormatter(options, fraction.length)
    .formatToParts(negative ? (whole === BigInt(0) ? -0 : -whole) : whole)
    .map(part => (part.type === "fraction" ? fraction : part.value))
    .join("");
}

export function formatOverviewNumber(value: unknown) {
  const amount = readAmount(value);
  if (!amount) return "—";
  return amount.kind === "number"
    ? new Intl.NumberFormat("en-NG").format(amount.value)
    : formatExact({}, amount.value, 3, 0);
}

const supportedCurrencies = new Set(
  Intl.supportedValuesOf("currency").filter(
    code => code !== "XXX" && code !== "XTS"
  )
);

export function formatOverviewMoney(
  value: unknown,
  currency?: unknown,
  compact = false
) {
  const code =
    typeof currency === "string" ? currency.trim().toUpperCase() : "";
  // Intl.NumberFormat accepts invented three-letter codes, so validate membership too.
  if (!supportedCurrencies.has(code))
    return `${formatOverviewNumber(value)} (units unknown)`;
  const amount = readAmount(value);
  if (!amount) return "—";
  const options = { style: "currency", currency: code } as const;
  if (compact)
    // Compact notation (₦1.2M) keeps about two significant digits, far coarser
    // than a double, so it is the one place an amount may pass through a float.
    return new Intl.NumberFormat("en-NG", {
      ...options,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(
      amount.kind === "number" ? amount.value : Number(amount.value.text)
    );
  // Show the currency's own minor units: kobo and cents 2, yen 0, fils 3.
  const places =
    new Intl.NumberFormat("en-NG", options).resolvedOptions()
      .maximumFractionDigits ?? 2;
  return amount.kind === "number"
    ? new Intl.NumberFormat("en-NG", {
        ...options,
        minimumFractionDigits: places,
        maximumFractionDigits: places,
      }).format(amount.value)
    : formatExact(options, amount.value, places, places);
}

export type OverviewRead = {
  data: unknown;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  fetchStatus?: string;
  dataUpdatedAt: number;
};

export function overviewReadCounts(queries: readonly OverviewRead[]) {
  return {
    paused: queries.filter(query => query.fetchStatus === "paused").length,
    fetching: queries.filter(
      query => query.fetchStatus !== "paused" && query.isFetching
    ).length,
    failed: queries.filter(
      query =>
        query.fetchStatus !== "paused" && !query.isFetching && query.isError
    ).length,
  };
}

export function overviewReadState(query: OverviewRead, empty = false) {
  const cached = query.data !== undefined && query.data !== null;
  if (query.fetchStatus === "paused")
    return {
      message: cached
        ? "Read paused. Last loaded data may be stale."
        : "Read paused. Connect, then retry.",
      retry: true,
    };
  if (query.isFetching)
    return {
      message: cached
        ? "Refreshing; showing last loaded data."
        : "Loading data…",
      retry: false,
    };
  if (query.isError)
    return {
      message: cached
        ? "Refresh failed. Last loaded data may be stale."
        : "Could not load data.",
      retry: true,
    };
  if (query.isPending) return { message: "Waiting for data.", retry: true };
  if (!cached) return { message: "No data returned.", retry: true };
  const time =
    Number.isFinite(query.dataUpdatedAt) && query.dataUpdatedAt > 0
      ? new Date(query.dataUpdatedAt).toLocaleString("en-NG", {
          timeZone: "Africa/Lagos",
        })
      : undefined;
  return {
    message: `${empty ? "No records returned. " : ""}${time ? `Last loaded ${time} WAT. ` : ""}Freshness unverified.`,
    retry: empty,
  };
}
