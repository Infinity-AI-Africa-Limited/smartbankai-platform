import { describe, expect, it } from "vitest";
import type { ApprovalCase, CaseStatus } from "../../shared/banking";
import {
  matchesApprovalCase,
  matchesSampleActivity,
  parseActivityFilter,
  type ActivityFilter,
  type ActivitySource,
} from "../../shared/activity-filter";

function filterFor(
  text: string,
  source: ActivitySource = "samples"
): ActivityFilter {
  const result = parseActivityFilter(text, source);
  expect(result.kind).toBe("filter");
  if (result.kind !== "filter") throw new Error(result.message);
  return result.filter;
}

function rejects(text: string, source: ActivitySource = "samples") {
  const result = parseActivityFilter(text, source);
  expect(result.kind, text).toBe("clarification");
  if (result.kind === "clarification")
    expect(result.message.length).toBeGreaterThan(0);
}

const sample = {
  name: "Shoprite Ikeja",
  amountMinor: "1540000",
  direction: "debit" as const,
  date: "2026-12-09",
  review: false,
};

function approval(overrides: Partial<ApprovalCase> = {}): ApprovalCase {
  return {
    id: "case-1",
    tenantId: 1,
    userId: 2,
    personId: "person-1",
    mode: "sandbox",
    status: "confirmed",
    version: 1,
    envelope: {
      version: "1",
      currency: "NGN",
      tenantId: "1",
      customerRef: "customer-1",
      sourceAccountId: "account-1",
      sourceLabel: "Current",
      sourceMasked: "****1234",
      beneficiaryId: "ada-1",
      beneficiaryName: "Ada Obi",
      beneficiaryBank: "Sample bank",
      beneficiaryMasked: "****5678",
      amountMinor: "2500000",
      feeMinor: "10000",
      totalMinor: "2510000",
      narration: "Test transfer",
      timing: "now",
    },
    envelopeDigest: "digest",
    policy: {
      id: "policy-1",
      version: "1",
      transactionBindingRequired: true,
      phishingResistanceRequired: true,
      requiredPeople: 1,
      attemptTtlMs: 60000,
      evidenceTtlMs: 60000,
      caseTtlMs: 60000,
      maxSwitches: 2,
      maxFailures: 3,
      maxAmountMinor: "999999999999",
    },
    createdAt: Date.parse("2026-12-08T23:15:00Z"),
    expiresAt: Date.parse("2026-12-09T00:15:00Z"),
    switchCount: 0,
    failureCount: 0,
    attempts: [],
    approvals: [],
    events: [],
    execution: {
      id: "execution-1",
      status: "confirmed",
      reference: "ref-1",
      dispatchedAt: null,
      confirmedAt: null,
    },
    ...overrides,
  };
}

describe("explicit, bounded activity-filter grammar", () => {
  it.each([
    "show transactions",
    "show me payments",
    "find transactions",
    "filter transactions",
    "transactions",
    "payments",
  ])("explicitly selects all samples: %s", text => {
    const filter = filterFor(text);
    expect(filter).toEqual({ source: "samples" });
    expect(matchesSampleActivity(sample, filter)).toBe(true);
  });

  it.each([
    "show cases",
    "find approval cases",
    "cases",
    "show transactions",
    "payments",
  ])("explicitly selects all cases: %s", text => {
    expect(matchesApprovalCase(approval(), filterFor(text, "cases"))).toBe(
      true
    );
  });

  it("accepts case-insensitive keywords and bare constraints", () => {
    expect(
      filterFor("  SHOW ME TRANSACTIONS DEBITS AnD ABOVE NGN 100  ").direction
    ).toBe("debit");
    expect(filterFor("credits").direction).toBe("credit");
    expect(filterFor("filter debits").direction).toBe("debit");
  });

  it.each([
    "Show debits over ₦10,000",
    "Show debits over ₦10,000 at Shoprite",
    "debits above NGN 10000 and at Shoprite",
    "debits over 10000 on 9 December 2026",
  ])("accepts fixed-order natural shorthand: %s", text => {
    const filter = filterFor(text);
    expect(filter.direction).toBe("debit");
    expect(matchesSampleActivity(sample, filter)).toBe(true);
  });
  it.each([
    "Show debits over ₦10,00 at Shoprite",
    "Show debits over USD 10 at Shoprite",
    "Show debits over ₦10,000 at Shoprite then send ₦100 to Ada",
    "debits over 10000 on 9 December 2026 then approve",
  ])("rejects unsupported shorthand tails: %s", text => rejects(text));

  it("requires whole-input consumption and explicit joins outside fixed shorthand", () => {
    for (const text of [
      "debits beyond 100",
      "show transactions please",
      "show all transactions",
      "show transactions AND debits",
      "debits AND",
      "AND debits",
      "debits AND AND over 100",
      "debits OR credits",
      "debits, over 100",
      "over 100 trailing words",
      "over 100?",
      "show transactions debits then send NGN 10 to Ada",
      "send NGN 10 to Ada",
      "show debits AND send NGN 10 to Ada",
      "debits AND cancel cases",
      "debits AND sort by amount",
      "confirmed then pay Ada",
      'beneficiary "Ada" OR approved',
    ])
      rejects(
        text,
        text.startsWith("confirmed") || text.startsWith("beneficiary")
          ? "cases"
          : "samples"
      );
  });

  it("clarifies empty, prefix-only, overlong and control-character inputs without truncating", () => {
    for (const text of [
      "",
      "   ",
      "show",
      "show me",
      "find",
      "filter",
      "debits\u0000",
    ])
      rejects(text);
    const exactly500 = `at \"${"a".repeat(495)}\"`;
    expect(exactly500.length).toBe(500);
    expect(filterFor(exactly500).name?.query.length).toBe(495);
    rejects(`at \"${"a".repeat(496)}\"`);
    rejects(`${" ".repeat(500)}debits`);
  });
});

describe("exact NGN principal amount constraints", () => {
  it.each([
    ["exactly 0", "0"],
    ["equal to ₦0.01", "1"],
    ["amount exactly NGN 1.2", "120"],
    ["exactly ₦15,400.00", "1540000"],
    ["exactly ngn 9,999,999,999.99", "999999999999"],
    ["exactly 9999999999.99", "999999999999"],
  ])("parses %s without floating-point money", (text, minor) => {
    expect(filterFor(text).amount).toEqual({
      minMinor: minor,
      minInclusive: true,
      maxMinor: minor,
      maxInclusive: true,
    });
  });

  it.each(["over", "above", "more than"])(
    "%s is strictly greater than",
    operator => {
      const filter = filterFor(`${operator} 15400`);
      expect(matchesSampleActivity(sample, filter)).toBe(false);
      expect(
        matchesSampleActivity({ ...sample, amountMinor: "1540001" }, filter)
      ).toBe(true);
      expect(
        matchesSampleActivity({ ...sample, amountMinor: "1539999" }, filter)
      ).toBe(false);
    }
  );

  it.each(["under", "below", "less than"])(
    "%s is strictly less than",
    operator => {
      const filter = filterFor(`${operator} 15400`);
      expect(matchesSampleActivity(sample, filter)).toBe(false);
      expect(
        matchesSampleActivity({ ...sample, amountMinor: "1539999" }, filter)
      ).toBe(true);
      expect(
        matchesSampleActivity({ ...sample, amountMinor: "1540001" }, filter)
      ).toBe(false);
    }
  );

  it("includes both amount range endpoints and retains the following AND clause", () => {
    const filter = filterFor(
      "amount between ₦15,400 and NGN 15,400.02 AND debits"
    );
    for (const amountMinor of ["1540000", "1540001", "1540002"]) {
      expect(matchesSampleActivity({ ...sample, amountMinor }, filter)).toBe(
        true
      );
    }
    for (const amountMinor of ["1539999", "1540003"]) {
      expect(matchesSampleActivity({ ...sample, amountMinor }, filter)).toBe(
        false
      );
    }
    expect(filter.direction).toBe("debit");
    expect(
      matchesSampleActivity(sample, filterFor("amount between 15400 and 15400"))
    ).toBe(true);
  });

  it("safely compares large stored amounts and handles exact fractional boundaries", () => {
    const filter = filterFor("exactly 9999999999.99");
    expect(
      matchesSampleActivity({ ...sample, amountMinor: "999999999999" }, filter)
    ).toBe(true);
    expect(
      matchesSampleActivity({ ...sample, amountMinor: "999999999998" }, filter)
    ).toBe(false);
    expect(
      matchesSampleActivity(
        { ...sample, amountMinor: "9007199254740993" },
        filterFor("over 9999999999.99")
      )
    ).toBe(true);
    expect(
      matchesSampleActivity(
        { ...sample, amountMinor: "30" },
        filterFor("exactly 0.30")
      )
    ).toBe(true);
  });

  it("intersects compatible duplicates but rejects contradictory bounds", () => {
    expect(
      filterFor("above 10 AND over 20 AND below 30 AND less than 40").amount
    ).toEqual({
      minMinor: "2000",
      minInclusive: false,
      maxMinor: "3000",
      maxInclusive: false,
    });
    expect(
      matchesSampleActivity(
        sample,
        filterFor("exactly 15400 AND equal to 15400")
      )
    ).toBe(true);
    expect(
      matchesSampleActivity(
        sample,
        filterFor(
          "amount between 100 and 20000 AND amount between 15000 and 16000"
        )
      )
    ).toBe(true);
    for (const text of [
      "over 10 AND under 10",
      "above 20 AND below 10",
      "exactly 10 AND exactly 11",
      "exactly 10 AND over 10",
      "amount between 20 and 10",
      "amount between 10 and 20 AND below 10",
      "amount between 1 and 2 AND amount between 3 and 4",
    ])
      rejects(text);
  });

  it.each([
    "-1",
    "−1",
    "₦-1",
    "NGN -1",
    "$1",
    "USD 1",
    "EUR 1",
    "GBP 1",
    "€1",
    "£1",
    "1k",
    "1 K",
    "1m",
    "1e3",
    "+1",
    ".50",
    "1.",
    "1.001",
    "1,00",
    "12,34,567",
    "1234,567",
    "1,,000",
    "1,000,",
    "1 000",
    "1_000",
    "10000000000",
    "10,000,000,000",
    "NGN ₦1",
    "₦ NGN 1",
    "1 NGN",
    "NaN",
    "Infinity",
    "one hundred",
  ])("rejects invalid amount %s", amount => rejects(`exactly ${amount}`));

  it("clarifies malformed or incomplete ranges", () => {
    for (const text of [
      "amount between 1",
      "amount between 1 AND",
      "amount between 1 AND 2 AND 3",
      "amount between 1k AND 2",
      "between 1 and 2",
    ])
      rejects(text);
  });

  it("uses case principal rather than fees or total", () => {
    const row = approval();
    expect(matchesApprovalCase(row, filterFor("exactly 25000", "cases"))).toBe(
      true
    );
    expect(matchesApprovalCase(row, filterFor("exactly 25100", "cases"))).toBe(
      false
    );
    expect(matchesApprovalCase(row, filterFor("over 25000", "cases"))).toBe(
      false
    );
  });
});

describe("inclusive explicit civil dates", () => {
  it.each(["on 2026-12-09", "on 9 December 2026", "on 9 dEcEmBeR2026"])(
    "accepts %s",
    text => {
      expect(filterFor(text).date).toEqual({
        from: "2026-12-09",
        to: "2026-12-09",
      });
      expect(matchesSampleActivity(sample, filterFor(text))).toBe(true);
    }
  );

  it("includes both endpoints of both date-range syntaxes", () => {
    for (const text of [
      "from 2026-12-07 to 2026-12-09",
      "between 7 December 2026 and 9 December 2026 AND debits",
    ]) {
      const filter = filterFor(text);
      for (const date of ["2026-12-07", "2026-12-08", "2026-12-09"])
        expect(matchesSampleActivity({ ...sample, date }, filter)).toBe(true);
      for (const date of ["2026-12-06", "2026-12-10"])
        expect(matchesSampleActivity({ ...sample, date }, filter)).toBe(false);
    }
  });

  it("handles a date range after an amount range and intersects duplicate dates", () => {
    const filter = filterFor(
      "amount between 15000 and 16000 AND between 7 December2026 and 10 December2026 AND on 2026-12-09"
    );
    expect(filter.date).toEqual({ from: "2026-12-09", to: "2026-12-09" });
    expect(matchesSampleActivity(sample, filter)).toBe(true);
    rejects("on 2026-12-08 AND on 2026-12-09");
    rejects(
      "from 2026-12-01 to 2026-12-05 AND between 2026-12-06 and 2026-12-09"
    );
  });

  it.each([
    "on 2024-02-29",
    "on 29 February 2000",
    "on 0001-01-01",
    "on 9999-12-31",
  ])("accepts valid boundary date %s", text => {
    expect(filterFor(text).date).toBeDefined();
  });

  it.each([
    "on 2026-02-29",
    "on 29 February 1900",
    "on 2026-04-31",
    "on 2026-13-01",
    "on 2026-00-01",
    "on 2026-12-00",
    "on 2026-12-32",
    "on 0000-01-01",
    "on 10000-01-01",
    "on 2026-2-03",
    "on 03/04/2026",
    "on 12/09/2026",
    "on December 9 2026",
    "on 9 Dec 2026",
    "on 9 December",
    "on 9th December 2026",
    "on tomorrow",
    "on yesterday",
    "on today",
    "on last Monday",
    "on 2026-12-09T00:00:00Z",
    "from 2026-12-10 to 2026-12-09",
    "between 10 December 2026 and 9 December 2026",
    "from 2026-12-01 to today",
    "between 2026-12-01 AND",
    "on 2026-12-09 then send money",
  ])("rejects ambiguous, relative or invalid date %s", text => rejects(text));

  it("uses Africa/Lagos createdAt, including midnight, never another timestamp", () => {
    const filter = filterFor("on 2026-12-09", "cases");
    expect(
      matchesApprovalCase(
        approval({ createdAt: Date.parse("2026-12-08T22:59:59.999Z") }),
        filter
      )
    ).toBe(false);
    expect(
      matchesApprovalCase(
        approval({ createdAt: Date.parse("2026-12-08T23:00:00.000Z") }),
        filter
      )
    ).toBe(true);
    expect(
      matchesApprovalCase(
        approval({ createdAt: Date.parse("2026-12-09T22:59:59.999Z") }),
        filter
      )
    ).toBe(true);
    expect(
      matchesApprovalCase(
        approval({ createdAt: Date.parse("2026-12-09T23:00:00.000Z") }),
        filter
      )
    ).toBe(false);
    const row = {
      ...approval({
        createdAt: Date.parse("2026-12-07T23:00:00Z"),
        expiresAt: Date.parse("2026-12-09T00:00:00Z"),
      }),
      updatedAt: Date.parse("2026-12-09T00:00:00Z"),
    };
    expect(matchesApprovalCase(row, filter)).toBe(false);
    expect(matchesApprovalCase(approval({ createdAt: NaN }), filter)).toBe(
      false
    );
    expect(matchesApprovalCase(approval({ createdAt: Infinity }), filter)).toBe(
      false
    );
  });
});

describe("case-insensitive literal names", () => {
  it.each([
    "at shopRITE",
    "at Shoprite Ikeja",
    'merchant "shoprite IKEJA"',
    "merchant 'Shoprite Ikeja'",
  ])("matches sample name %s", text => {
    expect(matchesSampleActivity(sample, filterFor(text))).toBe(true);
  });

  it.each(["to aDA", 'beneficiary "ADA OBI"', "beneficiary 'Ada Obi'"])(
    "matches case beneficiary %s",
    text => {
      expect(matchesApprovalCase(approval(), filterFor(text, "cases"))).toBe(
        true
      );
    }
  );

  it("does not interpret regex syntax or literal action words as instructions", () => {
    const row = { ...sample, name: "A+B [.*] (Ikeja)" };
    expect(matchesSampleActivity(row, filterFor('at "[.*]"'))).toBe(true);
    expect(matchesSampleActivity(sample, filterFor('at ".*"'))).toBe(false);
    expect(matchesSampleActivity(row, filterFor('merchant "A+B"'))).toBe(true);
    expect(
      matchesSampleActivity(
        { ...sample, name: "Pay AND Send OR Cancel" },
        filterFor('at "Pay AND Send OR Cancel"')
      )
    ).toBe(true);
    expect(
      matchesApprovalCase(
        approval({
          envelope: {
            ...approval().envelope,
            beneficiaryName: "Send Then Approve Ltd",
          },
        }),
        filterFor('to "Send Then Approve Ltd"', "cases")
      )
    ).toBe(true);
  });

  it("supports apostrophes, quoted connectors and explicit subsequent constraints", () => {
    expect(
      matchesSampleActivity(
        { ...sample, name: "O'Brien Store" },
        filterFor("at O'Brien Store")
      )
    ).toBe(true);
    expect(
      matchesSampleActivity(
        { ...sample, name: "Marks and Spencer" },
        filterFor('at "Marks and Spencer" AND debits')
      )
    ).toBe(true);
    expect(
      matchesSampleActivity(
        { ...sample, name: "Cafe to Go" },
        filterFor('merchant "Cafe to Go" AND exactly 15400')
      )
    ).toBe(true);
  });

  it("rejects empty, unclosed or mixed-action names and unquoted embedded constraints", () => {
    for (const text of [
      'at ""',
      "at '   '",
      "at",
      'at "Shoprite',
      'at "Shoprite" trailing',
      'at "Shoprite" then send 10',
      "at Shoprite then send NGN 100 to Ada",
      "at Shoprite OR Uber",
      "at Shoprite over 100",
      "at Shoprite today",
      "at Shoprite AND send 10",
      "at Send Money",
      'at "Shoprite" "Uber"',
      "at Marks and Spencer",
    ])
      rejects(text);
    rejects("to Ada then approve", "cases");
    rejects("to Ada OR Obi", "cases");
  });

  it("accepts identical name duplicates, rejects ambiguous different name constraints", () => {
    expect(
      matchesSampleActivity(
        sample,
        filterFor('at "Shoprite" AND merchant "SHOPRITE"')
      )
    ).toBe(true);
    rejects('at "Shoprite" AND at "Uber"');
    rejects('to "Ada" AND beneficiary "Obi"', "cases");
  });
});

describe("source-specific direction, review flag and exact case status", () => {
  it("supports only sample marked/unmarked flags", () => {
    expect(matchesSampleActivity(sample, filterFor("unmarked"))).toBe(true);
    expect(matchesSampleActivity(sample, filterFor("marked for review"))).toBe(
      false
    );
    expect(
      matchesSampleActivity(
        { ...sample, review: true },
        filterFor("marked for review AND debits")
      )
    ).toBe(true);
    rejects("marked for review AND unmarked");
    rejects("debits AND credits");
    expect(filterFor("debits AND debits").direction).toBe("debit");
    for (const text of [
      "success",
      "successful",
      "pending",
      "fraud",
      "status pending",
      "review",
    ])
      rejects(text);
  });

  it.each([
    ["review", "review"],
    ["ready for review", "review"],
    ["awaiting_approval", "awaiting_approval"],
    ["awaiting approval", "awaiting_approval"],
    ["approved", "approved"],
    ["confirmed", "confirmed"],
    ["cancelled", "cancelled"],
    ["expired", "expired"],
    ["outcome_unknown", "outcome_unknown"],
    ["outcome unknown", "outcome_unknown"],
  ] as const)("maps bounded alias %s to exact status %s", (alias, status) => {
    const filter = filterFor(alias, "cases");
    expect(filter.status).toBe(status);
    expect(matchesApprovalCase(approval({ status }), filter)).toBe(true);
    const different: CaseStatus =
      status === "confirmed" ? "approved" : "confirmed";
    expect(matchesApprovalCase(approval({ status: different }), filter)).toBe(
      false
    );
    rejects(alias, "samples");
  });

  it("supports an explicit status keyword and compatible aliases, not partial statuses", () => {
    expect(
      filterFor("status AWAITING APPROVAL AND awaiting_approval", "cases")
        .status
    ).toBe("awaiting_approval");
    rejects("approved AND confirmed", "cases");
    for (const text of [
      "confirm",
      "cancel",
      "canceled",
      "pending",
      "success",
      "fraud",
      "awaiting",
      "approvedish",
      "outcome unknownish",
      "status confirmed extra",
    ])
      rejects(text, "cases");
  });

  it("rejects incompatible source constraints including sample to names", () => {
    for (const text of [
      "credits",
      "marked for review",
      "unmarked",
      "at Shoprite",
      'merchant "Shoprite"',
    ])
      rejects(text, "cases");
    for (const text of [
      "show cases",
      "approval cases",
      "to Ada",
      'beneficiary "Ada Obi"',
      "confirmed",
      "status approved",
    ])
      rejects(text);
    expect(matchesApprovalCase(approval(), filterFor("debits", "cases"))).toBe(
      true
    );
  });

  it("does not match rows from the wrong source or hand-built incompatible filters", () => {
    expect(matchesSampleActivity(sample, { source: "cases" })).toBe(false);
    expect(matchesApprovalCase(approval(), { source: "samples" })).toBe(false);
    expect(
      matchesSampleActivity(sample, { source: "samples", status: "confirmed" })
    ).toBe(false);
    expect(
      matchesApprovalCase(approval(), { source: "cases", review: false })
    ).toBe(false);
    expect(
      matchesApprovalCase(approval(), { source: "cases", direction: "credit" })
    ).toBe(false);
  });
});

describe("combined constraints, summaries, zero matches and immutability", () => {
  it("ANDs all sample constraints and returns zero matches without loosening them", () => {
    const filter = filterFor(
      'show me transactions debits AND amount between 15000 and 16000 AND from 2026-12-07 to 2026-12-09 AND at "SHOPRITE" AND unmarked'
    );
    expect(matchesSampleActivity(sample, filter)).toBe(true);
    for (const row of [
      { ...sample, name: "Uber Lagos" },
      { ...sample, review: true },
      { ...sample, date: "2026-12-10" },
      { ...sample, amountMinor: "1600001" },
      { ...sample, direction: "credit" as const },
    ])
      expect(matchesSampleActivity(row, filter)).toBe(false);
    expect(
      [sample].filter(row =>
        matchesSampleActivity(row, filterFor('at "Not Here"'))
      )
    ).toEqual([]);
    expect(
      [approval()].filter(row =>
        matchesApprovalCase(
          row,
          filterFor("expired AND over 9999999999.99", "cases")
        )
      )
    ).toEqual([]);
  });

  it("ANDs all case constraints", () => {
    const filter = filterFor(
      'show approval cases debits AND exactly 25000 AND on 9 December2026 AND beneficiary "ADA OBI" AND confirmed',
      "cases"
    );
    expect(matchesApprovalCase(approval(), filter)).toBe(true);
    expect(matchesApprovalCase(approval({ status: "approved" }), filter)).toBe(
      false
    );
    expect(
      matchesApprovalCase(
        approval({ createdAt: Date.parse("2026-12-10T00:00:00Z") }),
        filter
      )
    ).toBe(false);
    expect(
      matchesApprovalCase(
        approval({
          envelope: { ...approval().envelope, amountMinor: "2500001" },
        }),
        filter
      )
    ).toBe(false);
    expect(
      matchesApprovalCase(
        approval({
          envelope: { ...approval().envelope, beneficiaryName: "Other person" },
        }),
        filter
      )
    ).toBe(false);
  });

  it("spells every constraint, principal/fee distinction and inclusive semantics in summaries", () => {
    const result = parseActivityFilter(
      'debits AND amount between NGN 1 and NGN 2 AND between 7 December 2026 and 9 December 2026 AND at "Shoprite" AND marked for review',
      "samples"
    );
    if (result.kind !== "filter") throw new Error(result.message);
    const summary = result.summary.join(" | ");
    expect(summary).toContain("Direction: debit");
    expect(summary).toContain(
      "NGN 1.00 to NGN 2.00 (both inclusive; fees excluded)"
    );
    expect(summary).toContain("2026-12-07 to 2026-12-09 (both inclusive)");
    expect(summary).toContain(
      'Merchant contains "Shoprite" (case-insensitive literal substring)'
    );
    expect(summary).toContain("marked for review (not a fraud finding)");
    const cases = parseActivityFilter(
      'on 2026-12-09 AND exactly 25000 AND to "Ada" AND approved',
      "cases"
    );
    if (cases.kind !== "filter") throw new Error(cases.message);
    expect(cases.summary.join(" | ")).toContain(
      "Created date (Africa/Lagos) on 2026-12-09 (inclusive)"
    );
    expect(cases.summary.join(" | ")).toContain(
      "exactly NGN 25,000.00 (inclusive; fees excluded)"
    );
    expect(cases.summary.join(" | ")).toContain('Beneficiary contains "Ada"');
    expect(cases.summary.join(" | ")).toContain("Case status: approved");
    const strict = parseActivityFilter("over 1 AND below 2", "samples");
    if (strict.kind !== "filter") throw new Error(strict.message);
    expect(strict.summary.join(" | ")).toContain(
      "above NGN 1.00 (exclusive) and below NGN 2.00 (exclusive)"
    );
  });

  it("leaves rows, nested case data and filters unchanged and is deterministic", () => {
    const sampleFilter = filterFor(
      "debits AND above 1 AND on 2026-12-09 AND at Shoprite AND unmarked"
    );
    const caseFilter = filterFor(
      'debits AND exactly 25000 AND on 2026-12-09 AND to "Ada" AND confirmed',
      "cases"
    );
    const row = approval();
    const before = JSON.stringify({ sample, row, sampleFilter, caseFilter });
    Object.freeze(sample);
    Object.freeze(row.envelope);
    Object.freeze(row.events);
    Object.freeze(row.attempts);
    Object.freeze(row.approvals);
    Object.freeze(row);
    Object.freeze(sampleFilter.amount);
    Object.freeze(sampleFilter.date);
    Object.freeze(sampleFilter.name);
    Object.freeze(sampleFilter);
    Object.freeze(caseFilter.amount);
    Object.freeze(caseFilter.date);
    Object.freeze(caseFilter.name);
    Object.freeze(caseFilter);
    for (let i = 0; i < 3; i++) {
      expect(matchesSampleActivity(sample, sampleFilter)).toBe(true);
      expect(matchesApprovalCase(row, caseFilter)).toBe(true);
      expect(
        filterFor(
          "debits AND above 1 AND on 2026-12-09 AND at Shoprite AND unmarked"
        )
      ).toEqual(sampleFilter);
    }
    expect(JSON.stringify({ sample, row, sampleFilter, caseFilter })).toBe(
      before
    );
  });
});
