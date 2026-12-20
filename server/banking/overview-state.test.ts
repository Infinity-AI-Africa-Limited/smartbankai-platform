import { describe, expect, it } from "vitest";
import {
  formatOverviewMoney,
  formatOverviewNumber,
  matchesOverviewRoute,
  overviewReadCounts,
  overviewReadState,
  type OverviewRead,
} from "../../client/src/lib/overview-state";

const loaded: OverviewRead = {
  data: { count: 0 },
  isPending: false,
  isFetching: false,
  isError: false,
  fetchStatus: "idle",
  dataUpdatedAt: Date.UTC(2026, 11, 20, 4, 0),
};

const dash = "\u2014";
const naira = "\u20a6";

function adminOverviewActive(location: string) {
  return (
    matchesOverviewRoute(location, "/", true) ||
    matchesOverviewRoute(location, "/dashboard", true)
  );
}

describe("overview navigation boundaries", () => {
  it("matches a route and its descendants, not similarly prefixed names", () => {
    expect(matchesOverviewRoute("/tenants", "/tenants")).toBe(true);
    expect(matchesOverviewRoute("/tenants/4", "/tenants")).toBe(true);
    expect(matchesOverviewRoute("/tenants-other", "/tenants")).toBe(false);
    expect(matchesOverviewRoute("/tenant/agents-other", "/tenant/agents")).toBe(
      false
    );
  });

  it("keeps the agent control-center index exact", () => {
    expect(matchesOverviewRoute("/agents", "/agents", true)).toBe(true);
    expect(matchesOverviewRoute("/agents/fraud", "/agents", true)).toBe(false);
    expect(matchesOverviewRoute("/agents/fraud", "/agents/fraud")).toBe(true);
  });

  it("ignores URL query/hash and trailing slash for route identity", () => {
    expect(
      matchesOverviewRoute("/agents/?tab=status#top", "/agents", true)
    ).toBe(true);
    expect(matchesOverviewRoute("/agents", "/agents/", true)).toBe(true);
  });

  it("matches string routes case-insensitively like Wouter", () => {
    expect(matchesOverviewRoute("/AGENTS/Fraud/", "/agents/fraud", true)).toBe(
      true
    );
    expect(matchesOverviewRoute("/tenants/4", "/TENANTS")).toBe(true);
    expect(matchesOverviewRoute("/TENANTS-other", "/tenants")).toBe(false);
  });

  it.each([
    "/",
    "/?tab=status#top",
    "/dashboard",
    "/dashboard/",
    "/DASHBOARD/?tab=status#top",
  ])("activates admin overview for its exact route or root (%s)", location => {
    expect(adminOverviewActive(location)).toBe(true);
  });

  it.each(["/dashboard/detail", "/dashboard-other", "/tenants", "/agents"])(
    "does not activate admin overview for other paths (%s)",
    location => {
      expect(adminOverviewActive(location)).toBe(false);
    }
  );
});

describe("overview numeric and returned-currency presentation", () => {
  it("preserves numeric and string zero rather than substituting a sample", () => {
    expect(formatOverviewNumber(0)).toBe("0");
    expect(formatOverviewNumber("0")).toBe("0");
    expect(formatOverviewMoney(0, "NGN")).toContain("0.00");
    expect(formatOverviewMoney("0", "NGN")).toContain(naira);
  });

  it.each([
    undefined,
    null,
    "",
    "  ",
    "invalid",
    Number.NaN,
    Infinity,
    {},
    false,
  ])(
    "renders an unknown value as an em dash when units are known (%s)",
    value => {
      expect(formatOverviewNumber(value)).toBe(dash);
      expect(formatOverviewMoney(value, "NGN")).toBe(dash);
    }
  );

  it("uses explicit Nigerian count and currency formatters", () => {
    expect(formatOverviewNumber(12345)).toBe(
      new Intl.NumberFormat("en-NG").format(12345)
    );
    expect(formatOverviewMoney("12345.50", "NGN")).toBe(
      new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "NGN",
        notation: "standard",
        maximumFractionDigits: 2,
      }).format(12345.5)
    );
  });

  it.each(["USD", "EUR", "GBP", "NGN"])(
    "honors returned currency %s",
    currency => {
      expect(formatOverviewMoney("12345.50", currency)).toBe(
        new Intl.NumberFormat("en-NG", {
          style: "currency",
          currency,
          notation: "standard",
          maximumFractionDigits: 2,
        }).format(12345.5)
      );
      if (currency !== "NGN")
        expect(formatOverviewMoney(12345.5, currency)).not.toContain(naira);
    }
  );

  it("normalizes valid returned codes and preserves compact formatting", () => {
    expect(formatOverviewMoney(12345.5, " usd ", true)).toBe(
      new Intl.NumberFormat("en-NG", {
        style: "currency",
        currency: "USD",
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(12345.5)
    );
  });

  it.each([
    undefined,
    null,
    "",
    "  ",
    "invalid",
    "US",
    "US1",
    "ZZZ",
    "XXX",
    "XTS",
    {},
    false,
  ])(
    "labels absent or invalid currency explicitly without inventing NGN (%s)",
    currency => {
      const result = formatOverviewMoney("12345.50", currency);
      expect(result).toBe(`${formatOverviewNumber(12345.5)} (units unknown)`);
      expect(result).not.toContain(naira);
      expect(result).not.toContain("NGN");
      expect(formatOverviewMoney(0, currency, true)).toBe("0 (units unknown)");
    }
  );

  it("does not default omitted currency to NGN, even for an unknown amount", () => {
    expect(formatOverviewMoney(100)).toBe("100 (units unknown)");
    expect(formatOverviewMoney(undefined, null)).toBe(
      `${dash} (units unknown)`
    );
  });
});

describe("independent overview read states", () => {
  it("distinguishes initial loading from a failed read with no data", () => {
    expect(
      overviewReadState({
        ...loaded,
        data: undefined,
        isPending: true,
        isFetching: true,
      }).message
    ).toBe("Loading data\u2026");
    expect(
      overviewReadState({ ...loaded, data: undefined, isError: true })
    ).toEqual({
      message: "Could not load data.",
      retry: true,
    });
  });

  it("retains and labels cached data on refresh and refresh failure", () => {
    expect(overviewReadState({ ...loaded, isFetching: true })).toEqual({
      message: "Refreshing; showing last loaded data.",
      retry: false,
    });
    expect(overviewReadState({ ...loaded, isError: true })).toEqual({
      message: "Refresh failed. Last loaded data may be stale.",
      retry: true,
    });
    expect(loaded.data).toEqual({ count: 0 });
  });

  it.each([undefined, { count: 0 }])(
    "prioritizes an active retry over a previous error (data: %s)",
    data => {
      expect(
        overviewReadState({
          ...loaded,
          data,
          isError: true,
          isFetching: true,
          fetchStatus: "fetching",
        })
      ).toEqual({
        message:
          data === undefined
            ? "Loading data\u2026"
            : "Refreshing; showing last loaded data.",
        retry: false,
      });
    }
  );

  it.each([undefined, { count: 0 }])(
    "prioritizes paused over fetching and previous error (data: %s)",
    data => {
      expect(
        overviewReadState({
          ...loaded,
          data,
          isError: true,
          isFetching: true,
          fetchStatus: "paused",
        })
      ).toEqual({
        message:
          data === undefined
            ? "Read paused. Connect, then retry."
            : "Read paused. Last loaded data may be stale.",
        retry: true,
      });
    }
  );

  it("reports a terminal failure after the retry settles", () => {
    const retry: OverviewRead = {
      ...loaded,
      isError: true,
      isFetching: true,
      fetchStatus: "fetching",
    };
    expect(overviewReadState(retry).retry).toBe(false);
    expect(
      overviewReadState({ ...retry, isFetching: false, fetchStatus: "idle" })
    ).toEqual({
      message: "Refresh failed. Last loaded data may be stale.",
      retry: true,
    });
  });

  it("does not call empty or missing data loading forever", () => {
    expect(overviewReadState({ ...loaded, data: [] }, true)).toMatchObject({
      retry: true,
    });
    expect(overviewReadState({ ...loaded, data: [] }, true).message).toContain(
      "No records returned."
    );
    expect(overviewReadState({ ...loaded, data: undefined })).toEqual({
      message: "No data returned.",
      retry: true,
    });
  });

  it("labels paused reads without an endless loading state", () => {
    expect(
      overviewReadState({ ...loaded, fetchStatus: "paused" }).message
    ).toContain("may be stale");
    expect(
      overviewReadState({
        ...loaded,
        data: undefined,
        isPending: true,
        fetchStatus: "paused",
      })
    ).toEqual({
      message: "Read paused. Connect, then retry.",
      retry: true,
    });
  });

  it("never promotes a successful query into verified production health", () => {
    const result = overviewReadState(loaded);
    expect(result.message).toContain("Last loaded");
    expect(result.message).toContain("WAT");
    expect(result.message).toContain("Freshness unverified.");
    expect(result.message).not.toMatch(/live|operational|healthy/i);
  });

  it("keeps successful siblings independent of failures", () => {
    const failed = overviewReadState({ ...loaded, isError: true });
    const sibling = overviewReadState(loaded);
    expect(failed.retry).toBe(true);
    expect(sibling.retry).toBe(false);
    expect(sibling.message).not.toContain("failed");
  });
});

describe("overview aggregate read counts", () => {
  it("separates terminal failures from active retries and paused reads", () => {
    expect(
      overviewReadCounts([
        { ...loaded, isError: true },
        { ...loaded, isError: true, isFetching: true, fetchStatus: "fetching" },
        { ...loaded, isError: true, fetchStatus: "paused" },
      ])
    ).toEqual({ failed: 1, fetching: 1, paused: 1 });
  });

  it("uses paused precedence for counts even when other flags overlap", () => {
    expect(
      overviewReadCounts([
        { ...loaded, isError: true, isFetching: true, fetchStatus: "paused" },
        { ...loaded, data: undefined, isPending: true, isFetching: true },
        loaded,
      ])
    ).toEqual({ failed: 0, fetching: 1, paused: 1 });
  });

  it("counts a failure only once its retry settles, then clears it on success", () => {
    const retry: OverviewRead = { ...loaded, isError: true, isFetching: true };
    expect(overviewReadCounts([retry])).toEqual({
      failed: 0,
      fetching: 1,
      paused: 0,
    });
    expect(overviewReadCounts([{ ...retry, isFetching: false }])).toEqual({
      failed: 1,
      fetching: 0,
      paused: 0,
    });
    expect(overviewReadCounts([loaded])).toEqual({
      failed: 0,
      fetching: 0,
      paused: 0,
    });
    expect(overviewReadCounts([])).toEqual({
      failed: 0,
      fetching: 0,
      paused: 0,
    });
  });
});

describe("exact back-office amounts", () => {
  it("formats DECIMAL text exactly where a float would alter it", () => {
    // A NIP-scale annual total: Number() turns 37 kobo into 40.
    expect(formatOverviewMoney("1072000000000000.37", "NGN")).toBe(
      `${naira}1,072,000,000,000,000.37`
    );
    expect(formatOverviewMoney("9007199254740993.01", "NGN")).toBe(
      `${naira}9,007,199,254,740,993.01`
    );
    expect(formatOverviewMoney(BigInt("9007199254740993"), "USD")).toBe(
      "US$9,007,199,254,740,993.00"
    );
    expect(formatOverviewNumber("12345678901234567891")).toBe(
      "12,345,678,901,234,567,891"
    );
    expect(formatOverviewNumber(BigInt(2) ** BigInt(64))).toBe(
      "18,446,744,073,709,551,616"
    );
  });

  it("keeps an exact amount when its currency is unknown", () => {
    expect(formatOverviewMoney("1072000000000000.37", "ZZZ")).toBe(
      "1,072,000,000,000,000.37 (units unknown)"
    );
  });

  it("rounds half away from zero and drops the sign of a zero result", () => {
    expect(formatOverviewMoney("0.005", "NGN")).toBe(`${naira}0.01`);
    expect(formatOverviewMoney("-0.005", "NGN")).toBe(`-${naira}0.01`);
    expect(formatOverviewMoney("-0.004", "NGN")).toBe(`${naira}0.00`);
    expect(formatOverviewMoney("-0.40", "NGN")).toBe(`-${naira}0.40`);
    expect(formatOverviewMoney("-1234.5", "NGN")).toBe(`-${naira}1,234.50`);
    expect(formatOverviewNumber("2.0005")).toBe("2.001");
    expect(formatOverviewNumber("-2.50")).toBe("-2.5");
  });

  it("matches Intl for every two-decimal amount near the kobo boundaries", () => {
    const intl = new Intl.NumberFormat("en-NG", {
      style: "currency",
      currency: "NGN",
    });
    for (let kobo = -100_500; kobo <= 100_500; kobo += 37) {
      const sign = kobo < 0 ? "-" : "";
      const magnitude = Math.abs(kobo);
      const text = `${sign}${Math.floor(magnitude / 100)}.${String(magnitude % 100).padStart(2, "0")}`;
      expect(formatOverviewMoney(text, "NGN")).toBe(intl.format(kobo / 100));
    }
  });

  it("uses each currency's own minor units", () => {
    expect(formatOverviewMoney("12345.5", "JPY")).toBe("JP¥12,346");
    // Intl separates the code with a no-break space.
    expect(formatOverviewMoney("12.3456", "KWD")).toBe("KWD\u00a012.346");
    expect(formatOverviewMoney(12.3456, "KWD")).toBe("KWD\u00a012.346");
  });

  it.each(["0x10", "1e3", "Infinity", "12.", ".5", "1_000", "₦100", "1,000"])(
    "does not read %s as an amount",
    text => {
      expect(formatOverviewMoney(text, "NGN")).toBe(dash);
      expect(formatOverviewNumber(text)).toBe(dash);
    }
  );

  it("accepts surrounding whitespace and an explicit plus sign", () => {
    expect(formatOverviewMoney(" 12.50 ", "NGN")).toBe(`${naira}12.50`);
    expect(formatOverviewMoney("+12.50", "NGN")).toBe(`${naira}12.50`);
  });

  it("rejects implausibly long text instead of parsing it", () => {
    expect(formatOverviewMoney("9".repeat(81), "NGN")).toBe(dash);
    expect(formatOverviewMoney("9".repeat(65), "NGN")).toContain(naira);
  });
});
