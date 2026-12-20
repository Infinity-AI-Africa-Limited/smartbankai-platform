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

function finiteNumber(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  if (typeof value === "string" && !value.trim()) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function formatOverviewNumber(value: unknown) {
  const number = finiteNumber(value);
  return number === undefined
    ? "—"
    : new Intl.NumberFormat("en-NG").format(number);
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
  const number = finiteNumber(value);
  return number === undefined
    ? "—"
    : new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: code,
        notation: compact ? "compact" : "standard",
        maximumFractionDigits: compact ? 1 : 2,
      }).format(number);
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
